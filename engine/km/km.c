/* Brimcast – lõi điều khiển engine. GPL-3.0-or-later. */
#include "km.h"
#include "km_input.h"
#include <gst/video/video.h>
#include <plist/plist.h>
#include <stdarg.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#ifdef _WIN32
#include <winsock2.h>
#include <windows.h>
#else
#include <unistd.h>
#endif

typedef struct {
    GstElement *pipeline, *crop, *scale, *size, *sink;
    int vw, vh;              /* cỡ khung nhìn đang dùng */
    int nw, nh; gint64 nsince;   /* cỡ mới, chờ ổn định rồi mới đổi */
    bool stretched, fills, fresh;   /* fresh: vừa đổi cỡ khung, chưa xét tình huống */
    GstPad *pad;
    gulong probe;
    char codec[8];
    GstVideoInfo info;
    bool have_info;
    km_bars_t bars;
    km_rect_t applied;
    gint64 last_scan_us;
    gint64 full_since_ms;    /* hết viền từ lúc nào, -1: đang có viền */
} km_pipe_t;

#define MAX_PIPES 4
static GMutex lock;                      /* bảo vệ mọi biến bên dưới */
static km_pipe_t pipes[MAX_PIPES];
static bool enabled, active, started, demo_loop = true;
/* mã của lần chạy, ghép sau "@KM" ở mỗi sự kiện; rỗng thì tiền tố là "@KM " */
static char km_tok[33];
/* mỗi tình huống nhớ một kiểu hình riêng */
static km_mode_t modes[KM_SCENES];
static km_scene_t scene = KM_GAME;
static gint view_dirty = 1;
static char active_codec[8];
static char *demo_file;
static GMutex out_lock;

/* đếm cho mỗi giây */
static gint decoded;                     /* khung ra khỏi bộ giải mã trong giây này */
static guint64 rx_frames, rx_bytes, last_rendered, last_dropped;
static gint64 begin_us; static guint64 all_rx; static int blank_told;    /* từ lúc iPhone bắt đầu gửi tới khung đầu lên màn */
static gint64 late_min_us = G_MAXINT64, late_sum_us; static int late_n;

static const char *mode_name(km_mode_t m) {
    return m == KM_FIT ? "fit" : m == KM_FILL ? "fill" : m == KM_STRETCH ? "stretch" : "auto";
}

static const char *const scene_name[KM_SCENES] = { "video", "game", "portrait" };

/* ---------- xuất JSON ---------- */
void km_json_escape(const char *in, char *out, size_t n) {
    size_t o = 0;
    for (; in && *in && o + 7 < n; in++) {
        unsigned char c = (unsigned char) *in;
        if (c == '"' || c == '\\') { out[o++] = '\\'; out[o++] = (char) c; }
        else if (c < 0x20) o += (size_t) snprintf(out + o, n - o, "\\u%04x", c);
        else out[o++] = (char) c;
    }
    out[o] = 0;
}
void km_emit(const char *fmt, ...) {
    if (!enabled) return;
    va_list ap; va_start(ap, fmt);
    char *s = g_strdup_vprintf(fmt, ap);
    va_end(ap);
    /* ghi một lần cho cả dòng, và tự xuống dòng trước: log của UxPlay từ luồng khác có thể đang ghi dở */
    char *l = g_strdup_printf("\n@KM%s %s\n", km_tok, s);
    size_t n = strlen(l);
    g_mutex_lock(&out_lock);
    fflush(stdout);
#ifdef _WIN32
    DWORD w; WriteFile(GetStdHandle(STD_OUTPUT_HANDLE), l, (DWORD) n, &w, NULL);
#else
    if (write(1, l, n) < 0) { /* app đã đóng */ }
#endif
    g_mutex_unlock(&out_lock);
    g_free(l); g_free(s);
}
/* số thực luôn dùng dấu chấm, kể cả khi máy đặt vùng Việt Nam */
static const char *num(char *buf, double v) { return g_ascii_formatd(buf, 32, "%.1f", v); }

/* ---------- cấu hình ---------- */
void km_enable(void) { enabled = true; }
bool km_enabled(void) { return enabled; }

static bool parse_mode(const char *v, km_mode_t *m) {
    if (!strcmp(v, "auto")) *m = KM_AUTO; else if (!strcmp(v, "fit")) *m = KM_FIT;
    else if (!strcmp(v, "fill")) *m = KM_FILL; else if (!strcmp(v, "stretch")) *m = KM_STRETCH;
    else return false;
    return true;
}
/* áp dụng kiểu hình của tình huống hiện tại và báo cho app; gọi khi không giữ lock */
static void mode_changed(void) {
    g_mutex_lock(&lock);
    km_scene_t sc = scene; km_mode_t m = modes[sc];
    GstElement *hls = NULL;
    for (int i = 0; i < MAX_PIPES && !hls; i++) if (pipes[i].sink && !strcmp(pipes[i].codec, "hls")) hls = gst_object_ref(pipes[i].sink);
    km_mode_t hm = modes[KM_VIDEO];
    g_mutex_unlock(&lock);
    if (hls) { g_object_set(hls, "force-aspect-ratio", (gboolean) (hm != KM_STRETCH), NULL); gst_object_unref(hls); }
    km_view_changed();
    km_emit("{\"ev\":\"mode\",\"scene\":\"%s\",\"mode\":\"%s\"}", scene_name[sc], mode_name(m));
}
/* sc = KM_SCENES: đặt cho mọi tình huống */
static bool set_mode(km_scene_t sc, const char *v) {
    km_mode_t m;
    if (!parse_mode(v, &m)) return false;
    g_mutex_lock(&lock);
    for (int i = 0; i < KM_SCENES; i++) if (sc == KM_SCENES || sc == (km_scene_t) i) modes[i] = m;
    bool now = sc == KM_SCENES || sc == scene;
    g_mutex_unlock(&lock);
    if (now) mode_changed();
    return true;
}
/* phím M: chỉ đổi cho tình huống đang xem */
void km_cycle_mode(void) {
    static const km_mode_t next[] = { KM_FIT, KM_FILL, KM_STRETCH, KM_AUTO };   /* auto→fit→fill→stretch→auto */
    g_mutex_lock(&lock); modes[scene] = next[modes[scene]]; g_mutex_unlock(&lock);
    mode_changed();
}
bool km_set_option(const char *k, const char *v) {
    if (!strcmp(k, "mode")) return set_mode(KM_SCENES, v);
    for (int i = 0; i < KM_SCENES; i++)
        if (!strncmp(k, "mode-", 5) && !strcmp(k + 5, scene_name[i])) return set_mode((km_scene_t) i, v);
    if (!strcmp(k, "token")) { g_strlcpy(km_tok, v, sizeof km_tok); return true; }
    if (!strcmp(k, "demo")) { g_free(demo_file); demo_file = g_strdup(v); return true; }
    if (!strcmp(k, "demo-once")) { demo_loop = false; return true; }
    km_window_command(k, v);
    return true;
}
void km_view_changed(void) { g_atomic_int_set(&view_dirty, 1); }
bool km_point(int px, int py, int *x, int *y, int *w, int *h) {
    int vw, vh; km_window_size(&vw, &vh);
    km_rect_t c = {0, 0, 0, 0}; bool st = false; *w = *h = 0;
    g_mutex_lock(&lock);
    for (int i = 0; i < MAX_PIPES && active && !*w; i++) {
        km_pipe_t *p = &pipes[i];
        if (!p->pipeline || !p->have_info || strcmp(p->codec, active_codec)) continue;
        *w = p->info.width; *h = p->info.height; c = p->applied; st = p->fills;
    }
    g_mutex_unlock(&lock);
    return *w && km_point_to_frame(vw, vh, *w, *h, c, st, px, py, x, y);
}

/* ---------- pipeline ----------
 * km_crop cắt, km_scale co về đúng cỡ khung nhìn (km_size) rồi mới tới sink. Nhờ vậy đổi vùng cắt
 * không làm cỡ hình ở sink đổi theo, tức là không phải dựng lại swapchain giữa chừng. */
#ifdef _WIN32
#define SIZE_CAPS "video/x-raw(memory:D3D11Memory),format=(string)BGRA,width=%d,height=%d,pixel-aspect-ratio=1/1"
const char *km_pipeline_tail(void) {
    return "videoconvert ! video/x-raw,format=(string){NV12,I420} ! videocrop name=km_crop ! "
           "d3d11upload ! d3d11convert name=km_scale add-borders=true ! capsfilter name=km_size ! ";
}
#else
#define SIZE_CAPS "video/x-raw,width=%d,height=%d,pixel-aspect-ratio=1/1"
const char *km_pipeline_tail(void) {
    return "videoconvert ! video/x-raw,format=(string){NV12,I420} ! videocrop name=km_crop ! "
           "videoscale name=km_scale add-borders=true ! capsfilter name=km_size ! videoconvert ! ";
}
#endif
static void set_size(km_pipe_t *p, int w, int h) {
    char buf[192]; g_snprintf(buf, sizeof buf, SIZE_CAPS, w & ~1, h & ~1);
    GstCaps *c = gst_caps_from_string(buf);
    g_object_set(p->size, "caps", c, NULL);
    gst_caps_unref(c);
    p->vw = w; p->vh = h;
}

/* gọi khi đang giữ lock; trả về true nếu cần đặt lại videocrop */
static bool recompute(km_pipe_t *p, km_rect_t *out, bool *stretch) {
    int w = GST_VIDEO_INFO_WIDTH(&p->info), h = GST_VIDEO_INFO_HEIGHT(&p->info);
    km_rect_t c = km_crop_for(modes[scene], scene, w, h, p->bars.bars, (double) p->vw / p->vh, stretch);
    if (!memcmp(&c, &p->applied, sizeof c)) return false;
    p->applied = c; *out = c;
    return true;
}

/* tên bộ giải mã đang dùng, để biết máy có giải mã bằng card đồ hoạ không */
static void decoder_name(GstElement *pipeline, char *out, gsize n) {
    GstIterator *it = gst_bin_iterate_recurse(GST_BIN(pipeline));
    GValue v = G_VALUE_INIT; g_strlcpy(out, "", n);
    while (!*out && gst_iterator_next(it, &v) == GST_ITERATOR_OK) {
        GstElementFactory *f = gst_element_get_factory(g_value_get_object(&v));
        if (f && gst_element_factory_list_is_type(f, GST_ELEMENT_FACTORY_TYPE_DECODER | GST_ELEMENT_FACTORY_TYPE_MEDIA_VIDEO)
              && strcmp(GST_OBJECT_NAME(f), "decodebin")) g_strlcpy(out, GST_OBJECT_NAME(f), n);
        g_value_reset(&v);
    }
    g_value_unset(&v); gst_iterator_free(it);
}

static GstPadProbeReturn on_frame(GstPad *pad, GstPadProbeInfo *pi, gpointer data) {
    km_pipe_t *p = data;
    (void) pad;
    if (GST_PAD_PROBE_INFO_TYPE(pi) & GST_PAD_PROBE_TYPE_EVENT_DOWNSTREAM) {
        GstEvent *e = GST_PAD_PROBE_INFO_EVENT(pi);
        if (GST_EVENT_TYPE(e) == GST_EVENT_CAPS) {
            GstCaps *caps; gst_event_parse_caps(e, &caps);
            GstVideoInfo vi;
            if (gst_video_info_from_caps(&vi, caps)) {
                g_mutex_lock(&lock);
                bool changed = !p->have_info || vi.width != p->info.width || vi.height != p->info.height;
                p->info = vi; p->have_info = true;
                if (changed) { km_bars_reset(&p->bars, vi.width, vi.height); p->fresh = true; p->full_since_ms = -1; }
                /* bỏ vùng cắt cũ trước khi khung cỡ mới đi qua */
                if (changed) memset(&p->applied, 0, sizeof p->applied);
                g_mutex_unlock(&lock);
                if (changed) {
                    g_object_set(p->crop, "left", 0, "right", 0, "top", 0, "bottom", 0, NULL);
                    km_view_changed();
                    char dec[64]; decoder_name(p->pipeline, dec, sizeof dec);
                    km_emit("{\"ev\":\"video\",\"w\":%d,\"h\":%d,\"codec\":\"%s\",\"decoder\":\"%s\"}", vi.width, vi.height, p->codec, dec);
                }
            }
        }
        return GST_PAD_PROBE_OK;
    }
    g_atomic_int_inc(&decoded);
    if (!p->have_info) return GST_PAD_PROBE_OK;

    gint64 now = g_get_monotonic_time();
    bool dirty = g_atomic_int_compare_and_exchange(&view_dirty, 1, 0);
    if (now - p->last_scan_us >= 100000) {
        p->last_scan_us = now;
        GstVideoFrame f;
        if (gst_video_frame_map(&f, &p->info, GST_PAD_PROBE_INFO_BUFFER(pi), GST_MAP_READ)) {
            g_mutex_lock(&lock);
            if (km_bars_update(&p->bars, GST_VIDEO_FRAME_PLANE_DATA(&f, 0),
                               GST_VIDEO_FRAME_PLANE_STRIDE(&f, 0), now / 1000)) dirty = true;
            g_mutex_unlock(&lock);
            gst_video_frame_unmap(&f);
        }
    }
    g_mutex_lock(&lock);
    bool turned = false;
    if (!strcmp(p->codec, active_codec)) {
        km_scene_t sc = km_scene_for(&p->bars, scene, p->fresh, now / 1000, &p->full_since_ms);
        p->fresh = false; turned = sc != scene; scene = sc;
    }
    g_mutex_unlock(&lock);
    if (turned) { mode_changed(); dirty = true; }
    int vw, vh; km_window_size(&vw, &vh);
    if (vw != p->vw || vh != p->vh) {
        if (vw != p->nw || vh != p->nh) { p->nw = vw; p->nh = vh; p->nsince = now; }
        else if (now - p->nsince > 250000) { set_size(p, vw, vh); dirty = true; }     /* hết kéo cửa sổ */
    }
    if (dirty) {
        km_rect_t c;
        g_mutex_lock(&lock);
        bool stretch, set = recompute(p, &c, &stretch);
        p->fills = stretch;
        g_mutex_unlock(&lock);
        if (stretch != p->stretched) { p->stretched = stretch; g_object_set(p->scale, "add-borders", (gboolean) !stretch, NULL); }
        if (set) {
            g_object_set(p->crop, "left", c.l, "right", c.r, "top", c.t, "bottom", c.b, NULL);
            km_emit("{\"ev\":\"crop\",\"l\":%d,\"t\":%d,\"r\":%d,\"b\":%d}", c.l, c.t, c.r, c.b);
        }
    }
    return GST_PAD_PROBE_OK;
}

/* Máy giải mã không kịp thì sink báo ngược lên "đang trễ X", bộ giải mã bỏ mọi khung trong 2X tới. X cứ lớn dần
 * nên cuối cùng không còn khung nào ra: hình đứng hẳn, đổi kiểu hình cũng không ăn. Trễ ít thì để bỏ bớt cho kịp;
 * trễ nhiều thì chặn lời báo, khung nào giải mã xong vẫn đi tiếp và sink hiện ít nhất mỗi giây một khung. */
#define MAX_LATE (100 * GST_MSECOND)
static GstPadProbeReturn on_qos(GstPad *pad, GstPadProbeInfo *pi, gpointer d) {
    (void) pad; (void) d;
    GstEvent *e = GST_PAD_PROBE_INFO_EVENT(pi);
    if (GST_EVENT_TYPE(e) != GST_EVENT_QOS) return GST_PAD_PROBE_OK;
    GstClockTimeDiff diff;
    gst_event_parse_qos(e, NULL, NULL, &diff, NULL);
    return diff > (GstClockTimeDiff) MAX_LATE ? GST_PAD_PROBE_DROP : GST_PAD_PROBE_OK;
}

static GstElement *find_sink(GstElement *pipeline) {
    GstIterator *it = gst_bin_iterate_sinks(GST_BIN(pipeline));
    GValue v = G_VALUE_INIT; GstElement *r = NULL;
    if (gst_iterator_next(it, &v) == GST_ITERATOR_OK) { r = GST_ELEMENT(g_value_dup_object(&v)); g_value_unset(&v); }
    gst_iterator_free(it);
    return r;
}

/* Bộ giải mã H.265 bằng CPU của FFmpeg chia việc theo hàng khối (WPP) thì thỉnh thoảng các luồng chờ nhau mãi mãi,
 * hình đứng hẳn. Cho nó chia theo khung: không dính lỗi, đổi lại trễ thêm vài khung. Máy có card đồ hoạ không dùng tới. */
static void on_element(GstBin *bin, GstBin *sub, GstElement *e, gpointer d) {
    (void) bin; (void) sub; (void) d;
    GstElementFactory *f = gst_element_get_factory(e);
    if (!f || strcmp(GST_OBJECT_NAME(f), "avdec_h265")) return;
    gst_util_set_object_arg(G_OBJECT(e), "thread-type", "frame");
    g_object_set(e, "max-threads", (int) CLAMP(g_get_num_processors(), 1, 4), NULL);
}

void km_attach(GstElement *pipeline, const char *codec) {
    if (!enabled || !pipeline) return;
    km_pipe_t *p = NULL;
    g_mutex_lock(&lock);
    for (int i = 0; i < MAX_PIPES && !p; i++) if (!pipes[i].pipeline) p = &pipes[i];
    if (p) { memset(p, 0, sizeof *p); p->pipeline = pipeline; g_strlcpy(p->codec, codec, sizeof p->codec); }
    g_mutex_unlock(&lock);
    if (!p) return;
    if (!strcmp(codec, "hls")) {
        g_object_get(pipeline, "video-sink", &p->sink, NULL);
        g_mutex_lock(&lock); bool keep = modes[KM_VIDEO] != KM_STRETCH; g_mutex_unlock(&lock);
        if (p->sink) g_object_set(p->sink, "force-aspect-ratio", (gboolean) keep, NULL);
        return;
    }
    g_signal_connect(pipeline, "deep-element-added", G_CALLBACK(on_element), NULL);
    p->sink = find_sink(pipeline);
    GstPad *sp = p->sink ? gst_element_get_static_pad(p->sink, "sink") : NULL;
    if (sp) { gst_pad_add_probe(sp, GST_PAD_PROBE_TYPE_EVENT_UPSTREAM, on_qos, NULL, NULL); gst_object_unref(sp); }   /* mất theo sink */
    p->crop = gst_bin_get_by_name(GST_BIN(pipeline), "km_crop");
    p->scale = gst_bin_get_by_name(GST_BIN(pipeline), "km_scale");
    p->size = gst_bin_get_by_name(GST_BIN(pipeline), "km_size");
    if (p->crop && p->scale && p->size) {
        int w, h; km_window_size(&w, &h); set_size(p, w, h);
        p->pad = gst_element_get_static_pad(p->crop, "sink");
        p->probe = gst_pad_add_probe(p->pad, GST_PAD_PROBE_TYPE_BUFFER | GST_PAD_PROBE_TYPE_EVENT_DOWNSTREAM, on_frame, p, NULL);
    }
}
/* gọi sau khi pipeline đã về NULL nên không còn khung nào chạy qua probe */
void km_detach(GstElement *pipeline) {
    if (!enabled) return;
    for (int i = 0; i < MAX_PIPES; i++) {
        km_pipe_t *p = &pipes[i];
        if (p->pipeline != pipeline) continue;
        if (p->pad) { gst_pad_remove_probe(p->pad, p->probe); gst_object_unref(p->pad); }
        g_mutex_lock(&lock);
        GstElement *crop = p->crop, *sink = p->sink, *scale = p->scale, *size = p->size;
        memset(p, 0, sizeof *p);
        g_mutex_unlock(&lock);
        if (crop) gst_object_unref(crop);
        if (scale) gst_object_unref(scale);
        if (size) gst_object_unref(size);
        if (sink) gst_object_unref(sink);
    }
}

/* chuyển giữa phản chiếu và phát thẳng mất chừng nửa giây: giữ cửa sổ đen thay vì để lộ màn hình nền */
static gint connections, hide_turn;
static gboolean hide_later(gpointer turn) {
    if (g_atomic_int_get(&hide_turn) == GPOINTER_TO_INT(turn)) km_window_show(false);
    return G_SOURCE_REMOVE;
}

void km_stream_begin(const char *codec, int w, int h) {
    if (!enabled) return;
    g_mutex_lock(&lock);
    bool was = active; active = true;
    g_strlcpy(active_codec, codec, sizeof active_codec);
    bool hls_scene = !strcmp(codec, "hls") && scene != KM_VIDEO;     /* phát thẳng luôn là video */
    if (hls_scene) scene = KM_VIDEO;
    if (strcmp(codec, "hls")) for (int i = 0; i < MAX_PIPES; i++) pipes[i].fresh = true;
    if (!was) { begin_us = g_get_monotonic_time(); all_rx = 0; blank_told = 0; rx_frames = rx_bytes = last_rendered = last_dropped = 0; late_min_us = G_MAXINT64; late_sum_us = 0; late_n = 0; }
    g_mutex_unlock(&lock);
    g_atomic_int_inc(&hide_turn);
    km_view_changed();
    if (hls_scene) mode_changed();
    if (!was) { km_emit("{\"ev\":\"stream\",\"on\":true,\"codec\":\"%s\",\"w\":%d,\"h\":%d}", codec, w, h); km_window_show(true); }
}
void km_stream_end(void) {
    if (!enabled) return;
    g_mutex_lock(&lock); bool was = active; active = false; g_mutex_unlock(&lock);
    if (was) { 
        km_emit("{\"ev\":\"stream\",\"on\":false}");
        int turn = g_atomic_int_add(&hide_turn, 1) + 1;
        g_timeout_add(g_atomic_int_get(&connections) > 0 ? 2500 : 200, hide_later, GINT_TO_POINTER(turn));
    }
}
void km_frame_received(int bytes, uint64_t ntp_ns) {
    if (!enabled) return;
    gint64 late = g_get_real_time() - (gint64) (ntp_ns / 1000);
    g_mutex_lock(&lock);
    rx_frames++; all_rx++; rx_bytes += (guint64) bytes;
    if (ntp_ns) { if (late < late_min_us) late_min_us = late; late_sum_us += late; late_n++; }
    g_mutex_unlock(&lock);
}

/* trạng thái từng khâu, vd "decodebin:PLAYING sink:PAUSED>PLAYING" */
static void pipe_states(GstElement *pl, char *out, gsize n) {
    GstIterator *it = gst_bin_iterate_recurse(GST_BIN(pl));
    GValue v = G_VALUE_INIT;
    while (gst_iterator_next(it, &v) == GST_ITERATOR_OK) {
        GstElement *e = GST_ELEMENT(g_value_get_object(&v));
        GstElementFactory *f = gst_element_get_factory(e);
        GstState s = GST_STATE(e), p = GST_STATE_PENDING(e);
        g_strlcat(out, *out ? " " : "", n); g_strlcat(out, f ? GST_OBJECT_NAME(f) : "?", n); g_strlcat(out, ":", n);
        g_strlcat(out, gst_element_state_get_name(s), n);
        if (p != GST_STATE_VOID_PENDING) { g_strlcat(out, ">", n); g_strlcat(out, gst_element_state_get_name(p), n); }
        g_value_reset(&v);
    }
    g_value_unset(&v); gst_iterator_free(it);
}

static gboolean on_second(gpointer d) {
    (void) d;
    static gint64 prev; gint64 now = g_get_monotonic_time();
    double dt = prev ? (now - prev) / 1e6 : 1.0; prev = now;
    if (dt <= 0) dt = 1;
    g_mutex_lock(&lock);
    if (!active) { g_mutex_unlock(&lock); return G_SOURCE_CONTINUE; }
    km_pipe_t *p = NULL;
    for (int i = 0; i < MAX_PIPES; i++) if (pipes[i].pipeline && !strcmp(pipes[i].codec, active_codec)) p = &pipes[i];
    GstElement *sink = p && p->sink ? gst_object_ref(p->sink) : NULL, *pl = p && strcmp(p->codec, "hls") ? gst_object_ref(p->pipeline) : NULL;
    double since = (now - begin_us) / 1e6; guint64 rx_all = all_rx; int told = blank_told;
    guint64 f = rx_frames, b = rx_bytes; rx_frames = rx_bytes = 0;
    double late = late_n ? (late_sum_us / late_n - late_min_us) / 1000.0 : 0; late_sum_us = 0; late_n = 0;
    if (late_min_us != G_MAXINT64) late_min_us += 100;      /* đồng hồ hai máy trôi dần, đừng tính nhầm thành trễ */
    km_rect_t c = {0, 0, 0, 0}; int w = 0, h = 0;
    if (p) { c = p->applied; if (p->have_info) { w = p->info.width; h = p->info.height; } }
    const char *mn = mode_name(modes[scene]), *sn = scene_name[scene]; bool fills = p && p->fills;
    g_mutex_unlock(&lock);

    /* hàng chờ trước bộ giải mã: dài dần là máy giải mã không kịp */
    char states[256] = "";
    if (pl && told < 2 && since >= 4) pipe_states(pl, states, sizeof states);
    guint64 waiting = 0; GstElement *src = pl ? gst_bin_get_by_name(GST_BIN(pl), "video_source") : NULL;
    if (src) { g_object_get(src, "current-level-buffers", &waiting, NULL); gst_object_unref(src); }
    const bool mirror = pl != NULL;
    if (pl) gst_object_unref(pl);
    int dec = g_atomic_int_and((guint *) &decoded, 0);
    guint64 rendered = 0, dropped = 0;
    if (sink) {
        GstStructure *st = NULL;
        if (g_object_class_find_property(G_OBJECT_GET_CLASS(sink), "stats")) g_object_get(sink, "stats", &st, NULL);
        if (st) { gst_structure_get_uint64(st, "rendered", &rendered); gst_structure_get_uint64(st, "dropped", &dropped); gst_structure_free(st); }
        if (!w) {                       /* HLS: lấy cỡ hình từ sink */
            GstPad *sp = gst_element_get_static_pad(sink, "sink");
            GstCaps *caps = sp ? gst_pad_get_current_caps(sp) : NULL;
            if (caps) { gst_structure_get_int(gst_caps_get_structure(caps, 0), "width", &w); gst_structure_get_int(gst_caps_get_structure(caps, 0), "height", &h); gst_caps_unref(caps); }
            if (sp) gst_object_unref(sp);
        }
        gst_object_unref(sink);
    }
    /* nối được mà không có hình: báo cho app, kèm chỗ đang kẹt để lần sau đọc nhật ký là biết */
    if (sink && mirror && told < 2) {
        int next = told;
        if (rendered) { next = 2; km_emit("{\"ev\":\"picture\",\"after\":%s}", num((char[32]){0}, since)); }
        else if (!told && since >= 4) {
            next = 1;
            km_emit("{\"ev\":\"blank\",\"rx\":%" G_GUINT64_FORMAT ",\"decoded\":%d,\"waiting\":%" G_GUINT64_FORMAT ",\"dropped\":%" G_GUINT64_FORMAT ",\"states\":\"%s\"}", rx_all, dec, waiting, dropped, states);
        }
        g_mutex_lock(&lock); if (active) blank_told = next; g_mutex_unlock(&lock);
    }
    guint64 dr = rendered >= last_rendered ? rendered - last_rendered : rendered;
    guint64 dd = dropped >= last_dropped ? dropped - last_dropped : dropped;
    last_rendered = rendered; last_dropped = dropped;
    /* bộ giải mã cũng tự bỏ khung khi không kịp mà sink không đếm; lệch 1-2 khung là do ranh giới giây */
    if (f > dr + 2 && f - dr > dd) dd = f - dr;
    char a[32], s[32], m[32], l[32];
    km_emit("{\"ev\":\"stats\",\"rx\":%s,\"shown\":%s,\"dropped\":%" G_GUINT64_FORMAT ",\"mbps\":%s,\"late\":%s,"
            "\"decoded\":%d,\"waiting\":%" G_GUINT64_FORMAT ",\"w\":%d,\"h\":%d,\"codec\":\"%s\",\"scene\":\"%s\",\"mode\":\"%s\",\"crop\":[%d,%d,%d,%d],\"stretch\":%s}",
            num(a, f / dt), num(s, dr / dt), dd, num(m, b * 8 / dt / 1e6), num(l, late), dec, waiting, w, h, active_codec, sn, mn, c.l, c.t, c.r, c.b, fills ? "true" : "false");
    return G_SOURCE_CONTINUE;
}

/* ---------- sự kiện kết nối ---------- */
void km_client(const char *name, const char *model) {
    char n[256], m[128]; km_json_escape(name, n, sizeof n); km_json_escape(model, m, sizeof m);
    km_emit("{\"ev\":\"client\",\"name\":\"%s\",\"model\":\"%s\"}", n, m);
}
void km_audio_only(void) { km_emit("{\"ev\":\"audio\"}"); }
void km_pin(const char *pin) {
    char p[32]; km_json_escape(pin, p, sizeof p);
    km_emit("{\"ev\":\"pin\",\"code\":\"%s\"}", p);
}
/* iPhone rớt mạng thì không có lệnh kết thúc: hết kết nối một lúc mà hình vẫn treo thì tự dọn */
static gboolean orphan_check(gpointer d) {
    (void) d;
    g_mutex_lock(&lock); bool stuck = active && !demo_file; g_mutex_unlock(&lock);
    if (stuck && g_atomic_int_get(&connections) == 0) { km_error("lost", ""); km_request_reset(); }
    return G_SOURCE_REMOVE;
}
void km_connections(int n) {
    g_atomic_int_set(&connections, n);
    km_emit("{\"ev\":\"connections\",\"n\":%d}", n);
    if (enabled && n == 0) g_timeout_add(2000, orphan_check, NULL);
}
void km_error(const char *code, const char *detail) {
    char d[512]; km_json_escape(detail, d, sizeof d);
    km_emit("{\"ev\":\"error\",\"code\":\"%s\",\"detail\":\"%s\"}", code, d);
}
static gpointer demo_thread(gpointer d);
static GThread *demo_run;
static gint demo_stop;
/* chạy từ main loop, tức là khi renderer đã sẵn sàng hẳn */
static gboolean start_demo(gpointer d) { (void) d; if (!demo_run) demo_run = g_thread_new("km-demo", demo_thread, NULL); return G_SOURCE_REMOVE; }
void km_ready(int port) {
    km_emit("{\"ev\":\"ready\",\"port\":%d}", port);
    if (demo_file) g_timeout_add(200, start_demo, NULL);
}

/* báo cáo mỗi giây từ iPhone: chỉ chuyển các trường là số */
void km_client_report(void *node) {
    if (!enabled || !node || plist_get_node_type((plist_t) node) != PLIST_DICT) return;
    GString *s = g_string_new("{\"ev\":\"report\",\"data\":{");
    plist_dict_iter it = NULL; plist_dict_new_iter((plist_t) node, &it);
    bool first = true;
    for (;;) {
        char *k = NULL; plist_t v = NULL;
        plist_dict_next_item((plist_t) node, it, &k, &v);
        if (!v) { free(k); break; }
        char buf[G_ASCII_DTOSTR_BUF_SIZE] = "", key[96];
        plist_type t = plist_get_node_type(v);
        if (t == PLIST_UINT) { uint64_t u; plist_get_uint_val(v, &u); g_snprintf(buf, sizeof buf, "%" G_GINT64_FORMAT, (gint64) u); }
        else if (t == PLIST_REAL) { double d; plist_get_real_val(v, &d); if (d == d && d < 1e300 && d > -1e300) g_ascii_formatd(buf, sizeof buf, "%.3f", d); }
        if (*buf) { km_json_escape(k, key, sizeof key); g_string_append_printf(s, "%s\"%s\":%s", first ? "" : ",", key, buf); first = false; }
        free(k);
    }
    free(it);
    g_string_append(s, "}}");
    km_emit("%s", s->str);
    g_string_free(s, TRUE);
}

/* ---------- lệnh từ app ---------- */
/* Dọn dẹp thường xong trong một giây. Máy quá tải hoặc driver kẹt thì tắt ngang, để app đóng
 * và bộ cập nhật không phải đợi; Windows tự trả lại chế độ màn khi tiến trình mất. */
static gpointer quit_limit(gpointer d) {
    (void) d;
    g_usleep(2000000);
    km_emit("{\"ev\":\"error\",\"code\":\"slow-quit\",\"detail\":\"\"}");
#ifdef _WIN32
    TerminateProcess(GetCurrentProcess(), 0);
#else
    _exit(0);
#endif
    return NULL;
}
static void quit_now(void) {
    static gint once;
    if (g_atomic_int_compare_and_exchange(&once, 0, 1)) g_thread_unref(g_thread_new("km-quit", quit_limit, NULL));
    km_request_quit();
}
static void run_line(char *line) {
    g_strstrip(line);
    if (!*line) return;
    char *arg = strchr(line, ' ');
    if (arg) *arg++ = 0; else arg = "";
    if (!strcmp(line, "quit")) quit_now();
    else if (!km_set_option(line, arg)) km_error("bad-command", line);
}
#ifdef _WIN32
/* Trên Windows, khi một luồng đang chờ đọc ống stdin thì mọi thao tác khác trên cùng handle đó
 * (vd DLL driver đồ hoạ vừa nạp, gọi GetFileType) sẽ treo theo. Nên giữ ống này cho riêng mình
 * và đưa NUL cho phần còn lại của tiến trình. */
static HANDLE cmd_pipe;
static void take_stdin(void) {
    HANDLE in = GetStdHandle(STD_INPUT_HANDLE), self = GetCurrentProcess();
    if (!DuplicateHandle(self, in, self, &cmd_pipe, 0, FALSE, DUPLICATE_SAME_ACCESS)) cmd_pipe = NULL;
    HANDLE nul = CreateFileW(L"NUL", GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE, NULL, OPEN_EXISTING, 0, NULL);
    if (nul != INVALID_HANDLE_VALUE) { SetHandleInformation(nul, HANDLE_FLAG_INHERIT, HANDLE_FLAG_INHERIT); SetStdHandle(STD_INPUT_HANDLE, nul); }
}
static bool read_some(char *buf, size_t n, size_t *got) {
    DWORD r = 0;
    if (!cmd_pipe || !ReadFile(cmd_pipe, buf, (DWORD) n, &r, NULL) || !r) return false;
    *got = r; return true;
}
#else
static void take_stdin(void) {}
static bool read_some(char *buf, size_t n, size_t *got) { ssize_t r = read(0, buf, n); if (r <= 0) return false; *got = (size_t) r; return true; }
#endif
static gpointer stdin_thread(gpointer d) {
    (void) d;
    char line[512]; size_t n = 0, got;
    while (read_some(line + n, sizeof line - 1 - n, &got)) {
        n += got; line[n] = 0;
        char *p = line, *e;
        while ((e = strchr(p, '\n'))) { *e = 0; run_line(p); p = e + 1; }
        n = strlen(p); memmove(line, p, n + 1);
        if (n >= sizeof line - 1) n = 0;         /* dòng quá dài: bỏ */
    }
    quit_now();                          /* app đã đóng */
    return NULL;
}

/* ---------- phát thử, không cần iPhone ----------
 * File .kmv: "KMV1" | u8 h265 | u8 fps | u16 rộng | u16 cao, rồi lặp [u32 dài][một khung Annex-B]; số little-endian */
#include "../renderers/video_renderer.h"
static gpointer demo_thread(gpointer d) {
    gchar *buf = NULL; gsize len = 0; GError *err = NULL;
    (void) d;
    if (!g_file_get_contents(demo_file, &buf, &len, &err)) { km_error("demo", err->message); g_error_free(err); return NULL; }
    const guint8 *b = (const guint8 *) buf;
    if (len < 10 || memcmp(b, "KMV1", 4)) { km_error("demo", "bad file"); g_free(buf); return NULL; }
    bool h265 = b[4]; int fps = b[5] ? b[5] : 60; int w = b[6] | b[7] << 8, h = b[8] | b[9] << 8;
    video_geometry_t g; memset(&g, 0, sizeof g);
    g.width = g.width_source = w; g.height = g.height_source = h;
    if (video_renderer_choose_codec_and_size(false, h265, &g) < 0) { km_error("demo", "codec"); g_free(buf); return NULL; }
    gint64 t0 = g_get_monotonic_time(), r0 = g_get_real_time(); guint64 n = 0;
    do {
        for (gsize o = 10; o + 4 <= len && !g_atomic_int_get(&demo_stop);) {
            guint32 sz = b[o] | b[o + 1] << 8 | b[o + 2] << 16 | (guint32) b[o + 3] << 24; o += 4;
            if (!sz || o + sz > len) break;
            gint64 due = (gint64) (n * 1000000 / fps), wait = t0 + due - g_get_monotonic_time();
            if (wait > 0) g_usleep((gulong) wait);
            int isz = (int) sz, nal = 1; uint64_t ntp = (uint64_t) (r0 + due) * 1000;
            video_renderer_render_buffer((unsigned char *) (b + o), &isz, &nal, &ntp);
            o += sz; n++;
        }
    } while (demo_loop && !g_atomic_int_get(&demo_stop));
    km_emit("{\"ev\":\"demo-done\",\"frames\":%" G_GUINT64_FORMAT "}", n);
    g_free(buf);
    return NULL;
}

void km_start(void) {
    if (!enabled || started) return;
    started = true;
    uintptr_t h = km_window_create();
    if (h) video_renderer_set_window_handle(h);
    g_timeout_add(1000, on_second, NULL);
    take_stdin();
    g_thread_unref(g_thread_new("km-stdin", stdin_thread, NULL));
}
void km_shutdown(void) {
    if (!started) return;
    /* luồng phát thử dùng chung renderer sắp bị huỷ */
    if (demo_run) { g_atomic_int_set(&demo_stop, 1); g_thread_join(demo_run); demo_run = NULL; }
    km_window_destroy();
}
