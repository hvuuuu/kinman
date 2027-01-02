# Brimcast privacy policy

_Last updated: 2 January 2027. Tiếng Việt ở bên dưới._

Brimcast is a free, open source Windows app that shows your iPhone screen on your PC. It has no account, no ads and no analytics, and its developer receives no data from it.

**What the app handles, and where it stays**

- **Your screen and sound.** The iPhone sends them to your PC over your own local network. Brimcast plays them live and does not record, save or upload them.
- **Names on your network.** So that the iPhone can find it, Brimcast announces a name on your local network, by default "Brimcast" plus the PC's name. You can change it in the app. The app shows the name of the connected iPhone.
- **Mouse and keyboard.** If you set up iPhone control (GitHub version only), clicks and keys on the picture go straight to your iPhone over the cable or your local network. They are not saved or logged. The iPhone's name, its identifier and the pairing keys are stored on your PC.
- **Copy and paste.** If you turn on sharing with the iPhone (off by default, GitHub version only), what you last copied on the PC goes to your iPhone when you click its picture, and what you copy on the iPhone goes to the PC's clipboard. It travels over the same encrypted local connection as control and is not saved or logged by Brimcast.
- **PIN.** If you turn on the PIN, the name, identifier and public key of each iPhone that entered it are stored on your PC, so it isn't asked again. "Make every iPhone enter a code again" deletes that list.
- **Settings and a log.** Both are files on your PC. The log can contain the iPhone's name, local network addresses and technical details of the connection. It is replaced as it fills up.

**When the app uses the internet**

- **Updates.** The version from GitHub checks GitHub for new releases, under [GitHub's privacy statement](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement). The version from the Microsoft Store does not; the Store updates it.
- **iPhone control.** Setting it up, and connecting after the iPhone restarts, may download Apple's developer tools from GitHub and ask Apple's servers to approve them for your iPhone. That request contains the iPhone's chip and device identifiers.
- **Links you open.** "Source code" and "Report a problem" open GitHub in your browser, and "Get Apple Devices" opens Apple's site. The report page is filled in with the app version and the Windows version, and nothing is sent until you submit it.

**Saving a log.** "Save log" writes a copy to your Downloads folder including the iPhone control log if you used it, with the PC name, iPhone name, device identifiers and network addresses removed. It is only shared if you attach it to a report yourself.

**Deleting your data.** Uninstalling the Microsoft Store version removes its settings and log. For the GitHub version, also delete the folder `%APPDATA%\Brimcast`, and `.pymobiledevice3` in your user folder if you used iPhone control.

**Questions.** Open an issue at https://github.com/hvuuuu/Brimcast/issues. Issues are public, so leave out anything personal.

---

# Chính sách quyền riêng tư của Brimcast

Brimcast là app Windows miễn phí, mã nguồn mở, đưa màn hình iPhone lên máy tính. App không cần tài khoản, không quảng cáo, không thu thập số liệu, và người làm app không nhận được dữ liệu nào.

**App dùng gì và để ở đâu**

- **Hình và tiếng.** iPhone gửi thẳng tới máy tính qua mạng nội bộ của bạn. Brimcast chỉ phát trực tiếp, không ghi lại, không lưu, không tải lên đâu cả.
- **Tên trong mạng.** Để iPhone tìm thấy, Brimcast báo một cái tên trong mạng nội bộ, mặc định là "Brimcast" kèm tên máy tính. Bạn đổi được trong app. App hiện tên iPhone đang kết nối.
- **Chuột và phím.** Nếu bạn thiết lập điều khiển iPhone (chỉ có ở bản GitHub), thao tác chuột và phím trên hình đi thẳng tới iPhone qua cáp hoặc mạng nội bộ, không lưu và không ghi nhật ký. Tên iPhone, mã máy và khoá ghép nối được lưu trên máy bạn.
- **Copy dán.** Nếu bạn bật copy dán chung với iPhone (mặc định tắt, chỉ có ở bản GitHub), thứ bạn vừa copy trên máy tính được gửi sang iPhone khi bạn bấm vào hình, và thứ bạn copy trên iPhone được đưa vào bộ nhớ tạm của máy tính. Dữ liệu đi qua cùng kết nối mã hoá trong mạng nội bộ với phần điều khiển, Brimcast không lưu và không ghi nhật ký.
- **Mã PIN.** Nếu bạn bật mã PIN, tên, mã máy và khoá công khai của từng iPhone đã nhập đúng mã được lưu trên máy bạn để lần sau khỏi hỏi lại. Nút "Bắt mọi iPhone nhập lại mã" xoá danh sách đó.
- **Cài đặt và nhật ký.** Là các file nằm trên máy bạn. Nhật ký có thể chứa tên iPhone, địa chỉ mạng nội bộ và thông số kỹ thuật của kết nối, đầy thì tự ghi đè.

**Khi nào app dùng internet**

- **Cập nhật.** Bản tải từ GitHub hỏi GitHub xem có bản mới không, theo [chính sách của GitHub](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement). Bản từ Microsoft Store thì không, Store tự cập nhật.
- **Điều khiển iPhone.** Lúc thiết lập, và lúc nối lại sau khi iPhone khởi động lại, app có thể tải công cụ cho lập trình viên của Apple từ GitHub và nhờ máy chủ của Apple duyệt cho iPhone của bạn. Yêu cầu đó có mã chip và mã máy của iPhone.
- **Liên kết bạn mở.** "Mã nguồn" và "Báo lỗi" mở GitHub trong trình duyệt, "Tải Apple Devices" mở trang của Apple. Trang báo lỗi điền sẵn phiên bản app và phiên bản Windows, bạn bấm gửi thì mới gửi.

**Lưu nhật ký.** Nút "Lưu nhật ký" ghi một bản vào thư mục Tải xuống, gồm cả nhật ký điều khiển iPhone nếu bạn từng dùng, đã bỏ tên máy, tên iPhone, mã máy và địa chỉ mạng. Chỉ khi bạn tự đính kèm vào báo lỗi thì người khác mới thấy.

**Xoá dữ liệu.** Gỡ bản Microsoft Store là xoá luôn cài đặt và nhật ký. Với bản GitHub, xoá thêm thư mục `%APPDATA%\Brimcast`, và `.pymobiledevice3` trong thư mục người dùng nếu từng dùng điều khiển iPhone.

**Liên hệ.** Mở issue tại https://github.com/hvuuuu/Brimcast/issues. Trang này công khai nên đừng ghi thông tin riêng.
