// Nội dung trang, tiếng Anh và tiếng Việt. Chỉ ghi những gì app đang làm được.
const DL = 'https://github.com/hvuuuu/Brimcast/releases/latest'
const download = (label) => `<a class="btn" href="${DL}" data-dl>${label}</a>`

const SPONSORS = 'https://github.com/sponsors/hvuuuu'
const KOFI = 'https://ko-fi.com/brimcast'
// Kênh nào nhận được tiền rồi thì đổi thành true, nút của kênh đó mới hiện. Chưa có kênh nào thì trang tiếng Anh cũng ẩn.
const open = { [SPONSORS]: false, [KOFI]: false }
const anyOpen = Object.values(open).some(Boolean)

export const ui = {
  en: {
    name: 'English', locale: 'en_US', skip: 'Skip to content', nav: 'Main', theme: 'Switch between light and dark', control: 'Control iPhone from PC', source: 'Source code', releases: 'All versions', report: 'Report a problem', privacy: 'Privacy', support: 'Support Brimcast',
    legal: 'Brimcast is free software under the GPL-3.0-or-later license. It is not affiliated with Apple. AirPlay and iPhone are trademarks of Apple Inc.'
  },
  vi: {
    name: 'Tiếng Việt', locale: 'vi_VN', skip: 'Tới nội dung', nav: 'Chính', theme: 'Đổi giao diện sáng, tối', control: 'Điều khiển iPhone từ máy tính', source: 'Mã nguồn', releases: 'Các phiên bản', report: 'Báo lỗi', privacy: 'Quyền riêng tư', support: 'Ủng hộ Brimcast',
    legal: 'Brimcast là phần mềm tự do theo giấy phép GPL-3.0-or-later, không liên quan tới Apple. AirPlay và iPhone là nhãn hiệu của Apple Inc.'
  }
}

/** Cảnh minh hoạ tự vẽ, 16:9, dùng cho cả màn hình lẫn iPhone */
const scene = `<svg viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
<path fill="#4f86e8" d="M0 0h1600v900H0z"/><path fill="#9dc0fa" d="M0 300h1600v600H0z"/><path fill="#ffdcc2" d="M0 480h1600v420H0z"/><circle cx="420" cy="500" r="120" fill="#ffffff"/>
<path fill="#8fa3dc" d="M0 610 210 470l170 110 230-190 250 200 190-120 250 130 300-170v470H0z"/><path fill="#7389c9" d="M610 390l250 200-120-20-60 60-70-90-90 40z"/>
<path fill="#4c64b0" d="M0 700q260-130 560-30t600-20 440-10v260H0z"/><path fill="#25366b" d="M0 800q320-110 700-20t900-60v180H0z"/>
<g id="b"><path fill="#ff7d5c" d="M1130 90a190 190 0 0 1 190 190c0 110-90 170-140 250h-100c-50-80-140-140-140-250A190 190 0 0 1 1130 90z"/><path fill="#ff7d5c" d="M1130 90c-80 0-120 90-120 190 0 110 40 170 70 250h100c30-80 70-140 70-250 0-100-40-190-120-190z"/><path fill="#ffffff" d="M1130 90c-30 0-45 90-45 190 0 110 15 170 25 250h40c10-80 25-140 25-250 0-100-15-190-45-190z"/><path stroke="#17233b" stroke-width="5" d="m1084 530 14 52m78-52-14 52"/><path fill="#17233b" d="M1092 580h76l-8 50h-60z"/></g>
<g transform="translate(365 205) scale(.34)"><path fill="#ffd166" d="M1130 90a190 190 0 0 1 190 190c0 110-90 170-140 250h-100c-50-80-140-140-140-250A190 190 0 0 1 1130 90z"/><path fill="#ffffff" d="M1130 90c-60 0-90 90-90 190 0 110 30 170 50 250h80c20-80 50-140 50-250 0-100-30-190-90-190z"/><path fill="#17233b" d="M1092 575h76l-8 50h-60z"/></g>
<path fill="#fff" opacity=".4" d="M60 842h1480v8H60z"/><path fill="#fff" d="M60 842h560v8H60z"/><circle cx="620" cy="846" r="15" fill="#fff"/></svg>`

const demo = (t) => `<fieldset class="demo"><div class="set" role="img" aria-label="${t.alt}"><div class="screen">${scene}</div><div class="foot"></div><div class="handset">${scene.replace(' id="b"', '')}</div></div>
<div class="pickers"><div class="seg"><label><input type="radio" name="d" id="sent">${t.sent}</label><label><input type="radio" name="d" id="full" checked>${t.full}</label></div><p class="cover"><span class="a">${t.covers(67)}</span><span class="b">${t.covers(100)}</span></p></div></fieldset>`

const kinds = (list) => `<ul class="kinds">${['', '--h:74.4%', '', '--w:25.9%'].map((s, i) => `<li><div class="mini" aria-hidden="true"><i${s ? ` style="${s}"` : ''}></i></div><h3>${list[i][0]}</h3><p>${list[i][1]}</p></li>`).join('')}</ul>`
const pairs = (list) => `<dl class="pairs">${list.map(([a, b]) => `<div><dt>${a}</dt><dd>${b}</dd></div>`).join('')}</dl>`
const facts = (list) => `<div class="facts">${list.map(([a, b]) => `<div><h3>${a}</h3><p>${b}</p></div>`).join('')}</div>`
const steps = (list) => `<ol class="steps">${list.map(([a, b]) => `<li><div><h3>${a}</h3><p>${b}</p></div></li>`).join('')}</ol>`
const faq = (list) => `<div class="faq">${list.map(([a, b]) => `<div><h3>${a}</h3><p>${b}</p></div>`).join('')}</div>`
const band = (cls, body, id = '') => `<section class="band ${cls}"${id ? ` id="${id}"` : ''}><div class="in">${body}</div></section>`
const head = (h, p = '') => `<div class="head"><h2>${h}</h2>${p ? `<p class="lead">${p}</p>` : ''}</div>`
const shot = (lang, alt) => `<div class="shot">${[['lt', 'light'], ['dk', 'dark']].map(([c, v]) => `<img class="${c}" src="/app-${lang}-${v}.webp" width="2080" height="1480" loading="lazy" alt="${alt}">`).join('')}</div>`
const ways = (list) => `<div class="ways">${list.filter((w) => open[w[2]]).map(([a, b, href, label]) => `<div><h2>${a}</h2><p>${b}</p><a class="btn" href="${href}">${label}</a></div>`).join('')}</div>`
const bank = (t) => `<div class="bank"><img src="/vietqr.svg" width="450" height="450" alt="${t.alt}"><div><h2>${t.title}</h2><p>${t.text}</p></div></div>`
const last = (h, label, more) => `<section class="band end last"><div class="in"><h2>${h}</h2><div class="get">${download(label)}${more}</div></div></section>`

const all = [
  {
    key: 'home', lang: 'en', path: '/',
    title: 'Mirror iPhone to PC without black bars, free | Brimcast',
    description: 'Brimcast is a free, open source AirPlay receiver for Windows. It mirrors your iPhone to your PC full screen, removes the black bars, and runs up to 4K at 60 fps.',
    body: `<section class="hero"><div class="in"><div>
<h1>Mirror your iPhone to your PC without black bars</h1>
<p class="lead">Brimcast is a free AirPlay receiver for Windows. It finds the black bars around your video, removes them and fills the monitor, edge to edge.</p>
<div class="get">${download('Download for Windows')}<a href="#install">How to set it up</a></div>
<p class="fine">Open source, no ads, no account. Needs Windows 10 or 11 (<span style="white-space:nowrap">64-bit</span>). Nothing to install on the iPhone.</p>
</div>${demo({ alt: 'The same video on an iPhone and on a monitor. Brimcast enlarges it until the black bars are gone.', sent: 'As the iPhone sends it', full: 'In Brimcast', covers: (n) => `Picture covers ${n}% of the screen` })}</div></section>
${band('', head('Why mirrored video has black bars, and what Brimcast does', 'An iPhone screen is wider than a monitor. A normal 16:9 video gets bars at the sides on the phone, then more at the top and bottom on the monitor. Brimcast looks at the picture while it plays and picks the right fit for what you are watching.') + kinds([
      ['Videos', 'The bars are cropped off and the video fills a 16:9 monitor.'],
      ['Widescreen films', 'They fill the width and keep their shape, so nobody looks squashed.'],
      ['Games and apps', 'Every edge stays visible. The picture is stretched about 22% taller to fill a 16:9 monitor.'],
      ['Holding it upright', 'The whole phone screen is shown at full height.']
    ]) + '<p style="margin-top:36px;max-width:70ch">Prefer something else? Switch between Auto, Fit, Fill and Stretch with <kbd>F3</kbd>. Brimcast remembers your choice for videos, games and upright use separately.</p>')}
${band('grey', `<div class="two"><div><h2>Control the iPhone with your mouse and keyboard</h2><p class="lead" style="margin-top:18px">Click the picture to tap, drag to swipe, and type on your real keyboard. It works over wifi after one setup with a cable, and copy and paste can work both ways. This part is optional and needs iOS 27 or later.</p><a class="btn" href="/control-iphone-from-pc">See how control works</a></div>${pairs([['Click, drag, scroll', 'Tap, swipe, scroll'], ['Type', 'Type in the selected field'], ['Right click', 'Home'], ['Middle click', 'App switcher'], ['Side button', 'Back']])}</div>`)}
${band('', head('One window, and the picture on the screen you choose') + shot('en', 'The Brimcast window on Windows: a preview of the monitor, picture modes, quality presets, screen settings and iPhone control') + facts([
      ['Up to 4K at 60 fps', 'Brimcast asks for 4K and the iPhone decides what to send. The app shows what really arrives.'],
      ['Made for weak wifi too', 'If the PC or the wifi can’t keep up, Auto asks for a lower quality at the next connection.'],
      ['Any monitor you have', 'Pick the screen, its resolution and refresh rate. Your usual setting comes back afterwards.'],
      ['Ask for a PIN', 'On a shared network, a new iPhone can be asked for the code shown on the PC.'],
      ['Stays on your network', 'Picture and sound go straight from the iPhone to the PC. Brimcast doesn’t record or upload them.'],
      ['Updates itself', 'New versions download in the background and keep your settings.']
    ]))}
${band('grey', head('How to mirror your iPhone to Windows') + steps([
      ['Install Brimcast on the PC', `<a href="${DL}">Download the installer</a>, run it and open the app.`],
      ['Use the same wifi', 'Connect the iPhone and the PC to the same network. Turn off VPN on both.'],
      ['Start Screen Mirroring', 'On the iPhone, open Control Center, tap <strong>Screen Mirroring</strong> and choose <strong>Brimcast</strong>.']
    ]) + `<div class="note"><h3>Windows shows a warning the first time</h3><p>The installer isn’t code-signed yet, so SmartScreen stops it. Choose <strong>More info</strong>, then <strong>Run anyway</strong>. Each release comes with SHA-256 checksums, and the <a href="https://github.com/hvuuuu/Brimcast">source code</a> is public.</p></div>`, 'install')}
${band('', head('Questions people ask') + faq([
      ['Is Brimcast really free?', 'Yes. There is no paid version, no watermark and no time limit. The code is on GitHub under the GPL license.'],
      ['Do I need an app on the iPhone?', 'No. Brimcast uses Screen Mirroring, which is already in the iPhone’s Control Center.'],
      ['Does sound play on the PC?', 'Yes, the iPhone sends its sound together with the picture.'],
      ['Why is Netflix black?', 'Netflix and other apps with protected video block mirroring. No setting in Brimcast can change that.'],
      ['How do I watch YouTube full screen?', 'Start Screen Mirroring from Control Center and turn the iPhone sideways. The AirPlay button inside YouTube sends only sound to Brimcast.'],
      ['The iPhone can’t find my PC', 'Check that both are on the same network and VPN is off. Guest wifi often hides devices from each other. If Windows asks about the firewall, choose Allow.'],
      ['Does it work with Android or a Mac?', 'No. Brimcast receives AirPlay from an iPhone and runs on Windows only.'],
      ['Can it go above 60 fps?', 'No. We measured at most 60 fps over AirPlay with an iPhone 16 Pro Max.']
    ]))}
${last('Fill your monitor with your iPhone', 'Download for Windows', '<a href="https://github.com/hvuuuu/Brimcast">View the code on GitHub</a>')}`
  },
  {
    key: 'home', lang: 'vi', path: '/vi',
    title: 'Chiếu màn hình iPhone lên máy tính full màn hình | Brimcast',
    description: 'Brimcast là phần mềm miễn phí, mã nguồn mở để chiếu màn hình iPhone lên máy tính Windows qua wifi: tự bỏ viền đen, phủ kín màn hình, tối đa 4K 60 fps.',
    body: `<section class="hero"><div class="in"><div>
<h1>Chiếu màn hình iPhone lên máy tính, full màn hình</h1>
<p class="lead">Brimcast nhận hình từ iPhone qua wifi, tự tìm viền đen quanh video, bỏ đi rồi phủ kín màn hình Windows.</p>
<div class="get">${download('Tải cho Windows')}<a href="#install">Xem cách cài</a></div>
<p class="fine">Miễn phí, mã nguồn mở, không quảng cáo, không cần tài khoản. Cần Windows 10 hoặc 11 (<span style="white-space:nowrap">64-bit</span>). Không phải cài gì lên iPhone.</p>
</div>${demo({ alt: 'Cùng một video trên iPhone và trên màn hình máy tính. Brimcast phóng hình lên tới khi hết viền đen.', sent: 'Hình iPhone gửi', full: 'Qua Brimcast', covers: (n) => `Hình phủ ${n}% màn hình` })}</div></section>
${band('', head('Vì sao chiếu iPhone lên máy tính hay bị viền đen?', 'Màn iPhone dài hơn màn máy tính. Video 16:9 bình thường bị viền đen hai bên trên điện thoại, sang máy tính lại thêm viền trên và dưới. Brimcast nhìn hình ngay lúc đang phát và chọn kiểu vừa với thứ bạn đang xem.') + kinds([
      ['Video', 'Cắt bỏ viền đen, video phủ kín màn 16:9.'],
      ['Phim màn rộng', 'Phủ hết chiều ngang và giữ đúng tỉ lệ, người trong phim không bị méo.'],
      ['Game và app', 'Hiện đủ mọi mép, không mất nút. Hình kéo cao thêm khoảng 22% để kín màn 16:9.'],
      ['Cầm dọc', 'Hiện trọn màn điện thoại, cao hết màn hình.']
    ]) + '<p style="margin-top:36px;max-width:70ch">Thích kiểu khác thì bấm <kbd>F3</kbd> để đổi giữa Tự động, Vừa khung, Phủ kín và Kéo giãn. Brimcast nhớ riêng lựa chọn cho lúc xem video, chơi game và cầm dọc.</p>')}
${band('grey', `<div class="two"><div><h2>Điều khiển iPhone bằng chuột và bàn phím</h2><p class="lead" style="margin-top:18px">Bấm lên hình là chạm, kéo là vuốt, gõ bằng bàn phím máy tính. Chỉ cắm cáp một lần để thiết lập, sau đó dùng qua wifi, và có thể copy dán qua lại. Phần này không bắt buộc và cần iOS 27 trở lên.</p><a class="btn" href="/vi/dieu-khien-iphone-tu-may-tinh">Xem cách điều khiển</a></div>${pairs([['Bấm, kéo, lăn chuột', 'Chạm, vuốt, cuộn'], ['Gõ phím', 'Gõ vào ô đang chọn'], ['Chuột phải', 'Về Home'], ['Nút giữa', 'Mở đa nhiệm'], ['Nút hông', 'Quay lại']])}</div>`)}
${band('', head('Chỉnh ở một cửa sổ, hình lên màn bạn chọn') + shot('vi', 'Cửa sổ Brimcast trên Windows: hình xem trước, kiểu hình, chất lượng, màn hình và phần điều khiển iPhone') + facts([
      ['Tối đa 4K, 60 fps', 'Brimcast xin mức 4K, còn iPhone quyết định gửi bao nhiêu. App hiện đúng con số nhận được.'],
      ['Wifi yếu vẫn lo được', 'Máy hoặc wifi không theo kịp thì chế độ Tự động xin mức thấp hơn ở lần kết nối sau.'],
      ['Chọn màn hình nào cũng được', 'Chọn màn, độ phân giải và tần số quét. Chiếu xong tự trả về như cũ.'],
      ['Hỏi mã PIN', 'Ở mạng dùng chung, có thể bắt iPhone lạ nhập mã hiện trên máy tính.'],
      ['Chỉ đi trong mạng của bạn', 'Hình và tiếng đi thẳng từ iPhone sang máy tính. Brimcast không ghi lại và không tải lên đâu cả.'],
      ['Tự cập nhật', 'Bản mới tự tải về và giữ nguyên cài đặt của bạn.']
    ]))}
${band('grey', head('Cách chiếu màn hình iPhone lên máy tính Windows') + steps([
      ['Cài Brimcast lên máy tính', `<a href="${DL}">Tải file cài</a>, chạy rồi mở app.`],
      ['Dùng chung một wifi', 'Cho iPhone và máy tính vào cùng một mạng. Tắt VPN ở cả hai bên.'],
      ['Bật Phản chiếu màn hình', 'Trên iPhone, mở Trung tâm điều khiển, bấm <strong>Phản chiếu màn hình</strong> rồi chọn <strong>Brimcast</strong>.']
    ]) + `<div class="note"><h3>Lần đầu Windows sẽ cảnh báo</h3><p>File cài chưa có chữ ký số nên SmartScreen chặn lại. Bấm <strong>More info</strong>, rồi <strong>Run anyway</strong>. Mỗi bản đều kèm mã SHA-256 để đối chiếu, và <a href="https://github.com/hvuuuu/Brimcast">mã nguồn</a> công khai.</p></div>`, 'install')}
${band('', head('Câu hỏi hay gặp') + faq([
      ['Có thật sự miễn phí không?', 'Có. Không có bản trả tiền, không đóng dấu lên hình, không giới hạn thời gian. Mã nguồn nằm trên GitHub theo giấy phép GPL.'],
      ['Có phải cài app lên iPhone không?', 'Không. Brimcast dùng Phản chiếu màn hình có sẵn trong Trung tâm điều khiển.'],
      ['Tiếng có phát ra máy tính không?', 'Có, iPhone gửi tiếng cùng với hình.'],
      ['Sao Netflix ra màn đen?', 'Netflix và các app phim có bản quyền chặn phản chiếu. Không có cài đặt nào trong Brimcast đổi được việc này.'],
      ['Xem YouTube full màn hình thế nào?', 'Bật Phản chiếu màn hình từ Trung tâm điều khiển rồi xoay ngang iPhone. Nút AirPlay trong app YouTube chỉ gửi tiếng sang Brimcast.'],
      ['iPhone không thấy máy tính?', 'Kiểm tra hai máy cùng mạng và đã tắt VPN. Wifi khách thường chặn các máy thấy nhau. Nếu Windows hỏi về tường lửa thì chọn cho phép.'],
      ['Có dùng được với Android hay máy Mac không?', 'Không. Brimcast nhận AirPlay từ iPhone và chỉ chạy trên Windows.'],
      ['Có lên hơn 60 fps được không?', 'Không. Đo thật với iPhone 16 Pro Max thì AirPlay gửi nhiều nhất 60 fps.']
    ]))}
${last('Xem iPhone kín cả màn hình', 'Tải cho Windows', '<a href="https://github.com/hvuuuu/Brimcast">Xem mã nguồn trên GitHub</a>')}`
  },
  {
    key: 'control', lang: 'en', path: '/control-iphone-from-pc',
    title: 'Control iPhone from a Windows PC, free | Brimcast',
    description: 'Control your iPhone from a Windows PC with your mouse and keyboard, over wifi. Free and open source, no Mac and no jailbreak. Needs iOS 27 and one cable setup.',
    body: `<section class="hero"><div class="in two"><div><h1>Control your iPhone from a Windows PC</h1><p class="lead">Brimcast shows the iPhone on your monitor and lets you use it with the mouse and keyboard you already have. No Mac, no jailbreak, no Bluetooth.</p><div class="get">${download('Download for Windows')}<a href="#setup">How to set it up</a></div><p class="fine">Free and open source. Needs iOS 27 or later, Windows 10 or 11, and a cable for the first setup.</p></div>${pairs([['Click, drag, scroll', 'Tap, swipe, scroll'], ['Type', 'Type in the selected field'], ['Right click', 'Home'], ['Middle click', 'App switcher'], ['Side button', 'Back'], ['<kbd>F8</kbd>', 'Give the mouse and keyboard back to Windows, or take them again']])}</div></section>
${band('', head('Set it up once with a cable') + steps([
      ['Get Apple Devices', 'Install <a href="https://support.apple.com/118290">Apple Devices</a> on the PC and open it once.'],
      ['Connect the iPhone', 'Plug it in, unlock it and tap <strong>Trust</strong>.'],
      ['Start the setup', 'In Brimcast, under <strong>Mouse and keyboard control</strong>, choose <strong>Set up with a cable</strong>.'],
      ['Turn on Developer Mode', 'On the iPhone, go to <strong>Settings</strong>, <strong>Privacy &amp; Security</strong>, <strong>Developer Mode</strong>. The iPhone restarts. Confirm, then run the setup again.'],
      ['Unplug and mirror', 'Start Screen Mirroring and choose <strong>Brimcast</strong>. Control connects by itself over wifi.']
    ]), 'setup')}
${band('grey', `<div class="two"><div><h2>Copy on one, paste on the other</h2><p class="lead" style="margin-top:18px">Turn on <strong>Share copy and paste with the iPhone</strong>. Copy on the PC, click the picture and press <kbd>Ctrl</kbd> + <kbd>V</kbd>. What you copy on the iPhone can be pasted in Windows right away.</p></div><div><p class="lead">It works with text and with PNG or JPEG pictures while control is connected. Passwords that a password manager marks as private are not sent.</p></div></div>`)}
${band('', head('What to know before you turn it on') + faq([
      ['Camera and microphone apps won’t run', 'iPhone apps that need the camera or microphone don’t work while control is connected. Turn control off in Brimcast, then open the app again.'],
      ['Developer Mode is a trade-off', 'It lowers the iPhone’s protection slightly. If you stop using control, turn it off in the same place.'],
      ['After the iPhone restarts', 'The first connection can take a few minutes and needs the internet.'],
      ['An iOS update can break it', 'Control relies on Apple’s developer tools. If an update changes them, it stops working until Brimcast is updated. Screen mirroring keeps working.'],
      ['My iPhone is older than iOS 27', 'You can still mirror the screen to your PC. Only control needs iOS 27.'],
      ['Where do my clicks and keys go?', 'Straight to the iPhone over your own network or the cable. Brimcast doesn’t save or log them.']
    ]))}
${last('Use your iPhone without picking it up', 'Download for Windows', '<a href="/">More about Brimcast</a>')}`
  },
  {
    key: 'control', lang: 'vi', path: '/vi/dieu-khien-iphone-tu-may-tinh',
    title: 'Điều khiển iPhone từ máy tính Windows, miễn phí | Brimcast',
    description: 'Điều khiển iPhone từ máy tính Windows bằng chuột và bàn phím, qua wifi. Miễn phí, mã nguồn mở, không cần Mac hay jailbreak. Cần iOS 27 và cắm cáp một lần.',
    body: `<section class="hero"><div class="in two"><div><h1>Điều khiển iPhone từ máy tính Windows</h1><p class="lead">Brimcast đưa iPhone lên màn hình lớn và cho bạn dùng nó bằng chuột và bàn phím đang có. Không cần máy Mac, không jailbreak, không Bluetooth.</p><div class="get">${download('Tải cho Windows')}<a href="#setup">Xem cách thiết lập</a></div><p class="fine">Miễn phí, mã nguồn mở. Cần iOS 27 trở lên, Windows 10 hoặc 11, và một sợi cáp cho lần đầu.</p></div>${pairs([['Bấm, kéo, lăn chuột', 'Chạm, vuốt, cuộn'], ['Gõ phím', 'Gõ vào ô đang chọn'], ['Chuột phải', 'Về Home'], ['Nút giữa', 'Mở đa nhiệm'], ['Nút hông', 'Quay lại'], ['<kbd>F8</kbd>', 'Trả chuột phím về Windows, hoặc lấy lại']])}</div></section>
${band('', head('Thiết lập một lần bằng cáp') + steps([
      ['Cài Apple Devices', 'Cài <a href="https://support.apple.com/118290">Apple Devices</a> lên máy tính rồi mở lên một lần.'],
      ['Cắm iPhone', 'Cắm cáp, mở khoá và bấm <strong>Tin cậy</strong>.'],
      ['Bắt đầu thiết lập', 'Trong Brimcast, mục <strong>Điều khiển bằng chuột và phím</strong>, bấm <strong>Thiết lập bằng cáp</strong>.'],
      ['Bật Chế độ nhà phát triển', 'Trên iPhone, vào <strong>Cài đặt</strong>, <strong>Quyền riêng tư &amp; Bảo mật</strong>, <strong>Chế độ nhà phát triển</strong>. iPhone khởi động lại, xác nhận bật rồi bấm thiết lập thêm lần nữa.'],
      ['Rút cáp và chiếu', 'Bật Phản chiếu màn hình, chọn <strong>Brimcast</strong>. Phần điều khiển tự nối qua wifi.']
    ]), 'setup')}
${band('grey', `<div class="two"><div><h2>Copy bên này, dán bên kia</h2><p class="lead" style="margin-top:18px">Bật <strong>Copy dán chung với iPhone</strong>. Copy trên máy tính, bấm vào hình rồi nhấn <kbd>Ctrl</kbd> + <kbd>V</kbd>. Thứ bạn copy trên iPhone thì dán luôn được trong Windows.</p></div><div><p class="lead">Dùng được với chữ và ảnh PNG, JPEG trong lúc đang điều khiển. Mật khẩu mà trình quản lý mật khẩu đánh dấu riêng tư thì không được gửi.</p></div></div>`)}
${band('', head('Nên biết trước khi bật') + faq([
      ['Gõ tiếng Việt', 'Tắt bộ gõ trên máy tính và chọn bàn phím tiếng Việt trên iPhone.'],
      ['App cần camera hoặc micro không chạy được', 'Lúc đang điều khiển, các app này trên iPhone không dùng được. Tắt phần điều khiển trong Brimcast rồi mở lại app.'],
      ['Chế độ nhà phát triển có cái giá của nó', 'Nó làm iPhone kém an toàn hơn một chút. Không dùng điều khiển nữa thì tắt ở cùng chỗ đó.'],
      ['Sau khi iPhone khởi động lại', 'Lần nối đầu có thể mất vài phút và cần internet.'],
      ['Bản iOS mới có thể làm hỏng', 'Phần này dựa vào công cụ cho lập trình viên của Apple. Apple đổi thì nó ngừng chạy tới khi Brimcast cập nhật. Phần chiếu màn hình không bị ảnh hưởng.'],
      ['iPhone chưa lên iOS 27', 'Vẫn chiếu màn hình lên máy tính được. Chỉ phần điều khiển cần iOS 27.']
    ]))}
${last('Dùng iPhone mà không cần cầm lên', 'Tải cho Windows', '<a href="/vi">Xem thêm về Brimcast</a>')}`
  },
  {
    key: 'support', lang: 'en', path: '/support', hidden: !anyOpen,
    title: 'Support Brimcast | Brimcast',
    description: 'Brimcast is free, with no ads and no paid version. If it is useful to you, you can support it through GitHub Sponsors or Ko-fi.',
    body: `<section class="hero"><div class="in"><div><h1>Support Brimcast</h1><p class="lead">Brimcast is free, with no ads. If it is useful to you, a small donation helps keep it fixed, tested on new iOS versions and improving.</p><p class="fine">Donating is optional and doesn’t unlock anything. Everyone already gets the whole app.</p></div></div></section>
${band('', ways([
      ['GitHub Sponsors', 'Best if you have a GitHub account. Give once or every month.', SPONSORS, 'Sponsor on GitHub'],
      ['Ko-fi', 'No GitHub account needed. Give once, any amount you like.', KOFI, 'Donate on Ko-fi']
    ]))}
${band('grey', head('Other ways to help') + facts([
      ['Tell someone', 'Share Brimcast with a friend who watches iPhone videos on a PC.'],
      ['Report a problem', 'A clear <a href="https://github.com/hvuuuu/Brimcast/issues">bug report</a> is worth a lot.'],
      ['Leave a star', 'A star on <a href="https://github.com/hvuuuu/Brimcast">GitHub</a> helps other people find the app.']
    ]))}`
  },
  {
    key: 'support', lang: 'vi', path: '/vi/ung-ho', noindex: true,
    title: 'Ủng hộ Brimcast | Brimcast',
    description: 'Brimcast miễn phí, không quảng cáo, không có bản trả tiền. Thấy hữu ích thì bạn có thể ủng hộ app.',
    body: `<section class="hero"><div class="in"><div><h1>Ủng hộ Brimcast</h1><p class="lead">Brimcast miễn phí và không có quảng cáo. Nếu app giúp được bạn, một khoản nhỏ sẽ giúp mình sửa lỗi, thử với các bản iOS mới và làm app tốt hơn.</p><p class="fine">Ủng hộ là tuỳ bạn và không mở khoá thêm gì. Ai cũng đang dùng bản đầy đủ rồi.</p></div></div></section>
${band('', bank({ title: 'Chuyển khoản bằng mã VietQR', text: 'Mở app ngân hàng bất kỳ và quét mã, số tiền tuỳ bạn. Đang xem trên điện thoại thì chụp màn hình rồi chọn ảnh đó trong app ngân hàng.', alt: 'Mã VietQR để chuyển khoản ủng hộ Brimcast' }))}
${anyOpen ? band('grey', ways([
      ['Ko-fi', 'Trả bằng PayPal, hợp khi bạn ở nước ngoài.', KOFI, 'Ủng hộ qua Ko-fi'],
      ['GitHub Sponsors', 'Cho ai có tài khoản GitHub. Một lần hoặc hằng tháng.', SPONSORS, 'Ủng hộ qua GitHub']
    ])) : ''}
${band(anyOpen ? '' : 'grey', head('Cách khác để giúp') + facts([
      ['Kể cho bạn bè', 'Chia sẻ Brimcast cho người hay xem video iPhone trên máy tính.'],
      ['Báo lỗi', 'Một <a href="https://github.com/hvuuuu/Brimcast/issues">báo lỗi</a> rõ ràng giúp được rất nhiều.'],
      ['Tặng một sao', 'Sao trên <a href="https://github.com/hvuuuu/Brimcast">GitHub</a> giúp người khác tìm thấy app.']
    ]))}`
  }
]

export const pages = all.filter((p) => !p.hidden)
