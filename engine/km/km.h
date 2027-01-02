/* Brimcast – phần nối giữa UxPlay và app. GPL-3.0-or-later.
 * App điều khiển engine qua stdin (mỗi dòng một lệnh), engine báo lại qua stdout
 * bằng các dòng "@KM {json}". */
#ifndef KM_H
#define KM_H
#include <stdbool.h>
#include <stdint.h>
#include <gst/gst.h>
#include "km_crop.h"
#ifdef __cplusplus
extern "C" {
#endif

/* cấu hình lúc khởi động (gọi khi đọc tham số dòng lệnh) */
void km_enable(void);
bool km_enabled(void);
bool km_set_option(const char *key, const char *value);
int  km_print_monitors(void);           /* in danh sách màn hình rồi thoát */

/* vòng đời */
void km_start(void);                    /* tạo cửa sổ, luồng đọc lệnh; gọi trước video_renderer_init */
void km_shutdown(void);
void km_request_quit(void);             /* do uxplay.cpp cài đặt */
void km_request_reset(void);            /* như trên: bỏ phiên hiện tại, sẵn sàng nhận phiên mới */

/* renderer */
const char *km_pipeline_tail(void);     /* đoạn pipeline thay cho "videoconvert ! videoscale ! " */
void km_attach(GstElement *pipeline, const char *codec);
void km_detach(GstElement *pipeline);
void km_stream_begin(const char *codec, int w, int h);
void km_stream_end(void);
void km_frame_received(int bytes, uint64_t ntp_ns);

/* sự kiện */
void km_client(const char *name, const char *model);
void km_connections(int n);
void km_audio_only(void);                /* iPhone chỉ gửi tiếng, không phản chiếu */
void km_pin(const char *pin);            /* iPhone đang chờ người dùng nhập mã này */
void km_client_report(void *plist_dict);
void km_error(const char *code, const char *detail);
void km_ready(int port);

/* cửa sổ, phần riêng từng hệ điều hành */
uintptr_t km_window_create(void);
void km_window_show(bool show);
void km_window_command(const char *cmd, const char *arg);
void km_window_size(int *w, int *h);    /* cỡ khung nhìn; lúc chưa hiện là cỡ sẽ hiện */
void km_window_destroy(void);

/* cửa sổ gọi ngược lại */
void km_emit(const char *fmt, ...);
void km_json_escape(const char *in, char *out, size_t outlen);
void km_view_changed(void);
void km_cycle_mode(void);
/* chế độ điều khiển iPhone: điểm trên cửa sổ thành điểm trên khung iPhone (0..65535); w, h là cỡ khung.
 * false: điểm ngoài hình, hoặc đang không có hình để bấm (khi đó w là 0) */
bool km_point(int px, int py, int *x, int *y, int *w, int *h);
#ifdef __cplusplus
}
#endif
#endif
