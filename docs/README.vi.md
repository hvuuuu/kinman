# Brimcast

[English](../README.md)

*Trước bản 0.4.0 app này tên là Kín Màn.*

Chiếu màn iPhone lên màn hình Windows qua wifi, tự bỏ viền đen để video phủ kín màn. Miễn phí, không quảng cáo, không cần đăng nhập, không cài app nào lên iPhone.

## Cài và dùng

1. Tải `Brimcast-Setup-….exe` ở mục [Releases](https://github.com/hvuuuu/Brimcast/releases) rồi cài. File chưa có chữ ký số nên Windows sẽ cảnh báo; bấm **More info**, rồi **Run anyway**.
2. Cho iPhone và máy tính vào cùng một wifi, mở app.
3. Trên iPhone: Trung tâm điều khiển, **Phản chiếu màn hình**, chọn **Brimcast**.

Có bản mới thì app tự tải về từ Releases rồi hiện nút **Cập nhật**; bấm là ghi đè đúng thư mục cũ, giữ nguyên cài đặt. Bản zip không tự cập nhật, chỉ báo.

| Kiểu hình | Làm gì |
|---|---|
| Tự động | Phủ kín màn khi xoay ngang: bỏ viền đen quanh video; game và app thì hiện đủ hình, không cắt mép, kéo cao thêm khoảng 22% trên màn 16:9. Phim màn rộng giữ đúng tỉ lệ |
| Vừa khung | Hiện đủ từng góc màn iPhone, có viền đen |
| Phủ kín | Lấp hết màn, cắt phần thừa ở mép |
| Kéo giãn | Lấp hết màn, hình bị méo |

App nhớ kiểu hình riêng cho ba tình huống: xem video, chơi game (và dùng app), cầm dọc. Đổi lúc đang xem gì thì chỉ áp dụng cho thứ đó.

Phím trên cửa sổ hình: `F1` ẩn hoặc hiện hướng dẫn phím, `F2` số liệu, `F3` đổi kiểu hình, `F8` đổi chuột phím giữa iPhone và Windows (khi đã thiết lập điều khiển), `F11` toàn màn hình. Khi hình giật ở mức Tự động, app mời bấm `F5` để kết nối lại ở mức thấp hơn; lần mở app sau sẽ tự thử lên lại. Không dùng điều khiển thì rê chuột trên hình là hiện **Menu** với các nút này.

## Điều khiển iPhone bằng chuột và phím

Không bắt buộc, thiết lập rồi mới bật. Cần iOS 27 trở lên, và chỉ cắm cáp lần đầu.

1. Cài [Apple Devices](https://support.apple.com/118290) trên máy tính rồi mở lên một lần.
2. Cắm iPhone, mở khoá và bấm **Tin cậy**.
3. Trong Brimcast, cạnh mục **Điều khiển bằng chuột và phím**, bấm **Thiết lập** rồi **Thiết lập bằng cáp**.
4. Lần đầu, bật **Chế độ nhà phát triển** trên iPhone (**Cài đặt**, **Quyền riêng tư & Bảo mật**). iPhone khởi động lại; xác nhận bật rồi bấm thiết lập thêm lần nữa.
5. Rút cáp, phản chiếu màn hình. Phần điều khiển tự nối.

Trên hình: bấm, kéo, lăn chuột và gõ như trên iPhone. Chuột phải về Home, nút giữa mở đa nhiệm, nút hông quay lại. Thanh nhỏ trên hình cho biết chuột phím đang ở đâu, bấm vào thì mở menu.

Bật **Copy dán chung với iPhone** ở cùng mục đó để copy trên máy tính, bấm vào hình rồi dán bên iPhone bằng `Ctrl`+`V`, và copy trên iPhone thì dán luôn được trong Windows. Dùng được với chữ và ảnh PNG, JPEG, chỉ trong lúc đang điều khiển. Mật khẩu mà trình quản lý mật khẩu đánh dấu riêng tư thì không được gửi.

- App cần camera hoặc micro trên iPhone không chạy được lúc đang điều khiển.
- Gõ tiếng Việt thì tắt bộ gõ trên máy tính và chọn bàn phím tiếng Việt trên iPhone.
- Chế độ nhà phát triển làm iPhone kém an toàn hơn một chút. Không dùng điều khiển nữa thì tắt ở cùng chỗ đó.
- iPhone vừa khởi động lại thì lần nối đầu có thể mất vài phút và cần internet.
- Phần này dựa vào công cụ cho lập trình viên của Apple, nên một bản iOS mới có thể làm hỏng cho tới khi Brimcast cập nhật.
- Bản Microsoft Store không có phần này.

**Mã PIN.** Ở mạng dùng chung, bật **Hỏi mã PIN khi kết nối** trong **Tuỳ chọn khác**: iPhone kết nối lần đầu phải nhập mã hiện trên máy tính, những lần sau thì không. Muốn lần nào cũng hỏi thì tích thêm **Hỏi lại mỗi lần kết nối**. Muốn mọi iPhone nhập lại thì bấm **Bắt mọi iPhone nhập lại mã**.

**Báo lỗi** lưu nhật ký vào thư mục Tải xuống, gồm cả phần điều khiển iPhone, đã lọc tên máy, tên iPhone, mã máy và địa chỉ mạng. App không tự gửi gì đi.

## Giới hạn

- Netflix và các app phim có bản quyền ra màn đen, vì app đó chặn phản chiếu.
- Độ phân giải chốt lúc iPhone kết nối, nên muốn đổi thì phải phản chiếu lại.
- 4K là mức app xin; iPhone tự quyết gửi bao nhiêu. Số thực nhận hiện ngay trong app.
- iPhone không thấy máy tính: tắt VPN ở cả hai bên, và tránh wifi khách.

## Tự build

App là Electron + React (`app/`). Phần nhận hình là [UxPlay](https://github.com/FDH2/UxPlay) với một bản vá nhỏ (`engine/uxplay.patch`) và phần cắt viền, chọn màn (`engine/km/`).

```
engine/build.sh                    # trên Linux (hoặc WSL): biên dịch chéo engine, ra dist-engine/
control/build.sh                   # trên Linux, không bắt buộc: gói phần điều khiển iPhone, ra dist-control/
cd app && npm ci && npm run dist   # trên Windows: đóng gói app, ra app/dist/
```

Các gói cần cài ghi ở đầu `engine/build.sh`.

Test: `engine/tests/windows_check.py` chụp màn hình và đo vị trí hình. `engine/tests/fake_iphone.py` đóng vai iPhone, bắt tay và phát hình đúng giao thức AirPlay qua mạng. `engine/tests/pin_check.py` ghép nối bằng mã PIN đúng, sai, và thử vào mà không có mã.

`samples/*.kmv` là luồng hình giả lập iPhone, tạo bằng `engine/tests/make_samples.py`, dùng cho nút **Phát thử** và cho test.

## Giấy phép

GPL-3.0-or-later. Xem [LICENSE](../LICENSE) và [THIRD-PARTY.md](../THIRD-PARTY.md).
