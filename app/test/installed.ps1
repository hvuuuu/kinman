# Cài bằng bộ cài thật, chạy app như người dùng, chụp lại, rồi gỡ.
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path "$PSScriptRoot/../..").Path
$out = "$root/test-out/app"; New-Item -ItemType Directory -Force $out | Out-Null
$setup = Get-ChildItem "$root/app/dist/Brimcast-Setup-*.exe" | Select-Object -First 1
Write-Host "Bo cai: $($setup.Name) $([math]::Round($setup.Length/1MB)) MB"
Start-Process $setup.FullName -ArgumentList '/S' -Wait
$dir = "$env:ProgramFiles\Brimcast"
if (!(Test-Path "$dir\Brimcast.exe")) { throw "khong thay app trong $dir" }
Write-Host "Da cai: $([math]::Round((Get-ChildItem $dir -Recurse | Measure-Object Length -Sum).Sum/1MB)) MB"
$fw = netsh advfirewall firewall show rule name="Brimcast" verbose | Out-String
Write-Host $fw
if ($fw -notmatch 'brimcast-engine.exe' -or $fw -notmatch 'LocalSubnet') { throw 'thieu luat tuong lua' }

# PATH sạch để chắc chắn không mượn thư viện của máy build
$old = $env:PATH; $env:PATH = "$env:SystemRoot\System32;$env:SystemRoot"
$p = Start-Process "$dir\Brimcast.exe" -ArgumentList "--lang=vi", "--shot=$($out -replace '/','\')" -PassThru
$env:PATH = $old
$end = (Get-Date).AddMinutes(4)
while (!$p.HasExited -and (Get-Date) -lt $end) {
  if ((Test-Path "$out/fullscreen-now") -and !(Test-Path "$out/screen-done")) {
    python -c "from PIL import ImageGrab; ImageGrab.grab().save(r'$out/screen.png')"
    New-Item "$out/screen-done" | Out-Null
  }
  Start-Sleep -Milliseconds 300
}
$alive = !$p.HasExited; if ($alive) { Stop-Process $p -Force }
Copy-Item "$env:APPDATA\Brimcast-test\brimcast.log" $out -ErrorAction SilentlyContinue
if ($alive) { throw 'app khong tu dong xong' }
$r = Get-Content "$out/result.json" -Raw | ConvertFrom-Json
$r | ConvertTo-Json -Depth 6 | Write-Host
if (!$r.waiting -or !$r.streaming -or !$r.waitingAgain) { Get-Content "$out/brimcast.log" -Encoding utf8 -Tail 120 | Write-Host }
if (!$r.waiting -or !$r.streaming -or !$r.waitingAgain) { throw 'luong chinh khong chay het' }
Write-Host "thanh tren hinh: $($r.bar | ConvertTo-Json -Compress -Depth 5)"
if (!$r.bar.shown -or !$r.bar.opened -or !$r.bar.stays -or !$r.bar.pressed) { throw 'thanh tren hinh bam khong duoc' }
if (!$r.bar.tip -or !$r.bar.tipDone) { throw 'loi chi dan lan dau tren thanh nho sai' }
if (!$r.bar.before -or !$r.bar.after) { throw 'bam thanh tren hinh lam cua so hinh mat ban phim' }
if (!$r.barPlain -or !$r.barPlain.gone -or !$r.barPlain.shown -or !$r.barPlain.hidden) { throw "thanh Menu khi khong co dieu khien sai: $($r.barPlain | ConvertTo-Json -Compress -Depth 5)" }
if ("$($r.away)" -ne 'False True True True False') { throw "dong cua so luc dang chieu sai: $($r.away)" }
if (!$r.theme[0] -or $r.theme[1]) { throw 'doi sang/toi khong an' }
if ($r.scenes.scene -ne 'game' -or $r.scenes.mode -ne 'fit' -or $r.scenes.saved.video -ne 'auto' -or $r.scenes.saved.game -ne 'fit') { throw 'kieu hinh theo tinh huong sai' }
Write-Host "ma PIN: $($r.pin | ConvertTo-Json -Compress)"
if ($r.pin.shown -ne '0427' -or !$r.pin.onTop -or !$r.pin.args -or !$r.pin.file -or $r.pin.id -notmatch '^[0-9A-F]{2}(:[0-9A-F]{2}){5}$') { throw 'ma PIN sai' }
Write-Host "copy dan: $($r.clip | ConvertTo-Json -Compress)"
if ($r.clip.got -ne 'từ iPhone ✓' -or $r.clip.echo -ne 0 -or $r.clip.text -ne 1 -or $r.clip.image -ne 1 -or $r.clip.side.width -ne 32 -or $r.clip.imageEcho -ne 0 -or !$r.clip.secret -or $r.clip.hidden -ne 0 -or $r.clip.paused -ne 0) { throw 'copy dan chung sai' }
if ($r.audioOnly[0] -ne 'audio-only' -or $r.audioOnly[1]) { throw 'bao chi co tieng sai' }
if ($r.pinEvery -ne 3) { throw "hoi ma PIN moi lan: $($r.pinEvery) dia chi, can 3" }
$rep = Get-Content (Get-ChildItem "$out/Brimcast-log-*.txt" | Select-Object -First 1) -Raw -Encoding utf8
if ($rep -notmatch 'engine' -or $rep -match [regex]::Escape($env:COMPUTERNAME) -or $rep -notmatch 'brimcast thử <' -or $rep -match '001A2B3C') { throw 'nhat ky thieu hoac con lo ten may' }
Start-Sleep 2
if (Get-Process brimcast-engine -ErrorAction SilentlyContinue) { throw 'engine con chay sau khi dong app' }

Start-Process "$dir\Uninstall Brimcast.exe" -ArgumentList '/S' -Wait; Start-Sleep 8
if (Test-Path "$dir\Brimcast.exe") { throw 'go khong sach' }
if ((netsh advfirewall firewall show rule name="Brimcast" | Out-String) -match 'Brimcast') { throw 'con sot luat tuong lua' }
Write-Host 'Cai, chay, go: dat'

# Cập nhật trong app: bản cũ nằm ở thư mục tự chọn, máy chủ giả phát bản vừa build.
$old = Get-ChildItem "$root/app/dist-old/*-Setup-*.exe" | Select-Object -First 1
$new = (Get-Content "$root/app/package.json" -Raw | ConvertFrom-Json).version
$dir = 'C:\Do choi\May chieu'; $exe = "$dir\Brimcast.exe"
Start-Process $old.FullName -ArgumentList '/S', "/D=$dir" -Wait
# cho tới 0.3.0 app tên là Kin Man
$oldExe = @($exe, "$dir\Kin Man.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
if (!$oldExe) { throw "khong cai duoc vao $dir" }
Write-Host "Ban cu: $oldExe $((Get-Item $oldExe).VersionInfo.ProductVersion)"
# bản phát hành phải tìm đúng repo; sau đó trỏ sang GitHub giả để thử trọn đường Releases mà không cần phát hành thật
$yml = Get-Content "$dir\resources\app-update.yml" -Raw
if ($yml -notmatch 'provider: github' -or $yml -notmatch 'owner: hvuuuu' -or $yml -notmatch 'repo: (kinman|Brimcast)') { throw "app-update.yml sai: $yml" }
Set-Content "$dir\resources\app-update.yml" "provider: github`nowner: hvuuuu`nrepo: kinman`nhost: 127.0.0.1:8123`nprotocol: http`nupdaterCacheDirName: kinman-updater"
# cài đặt của người dùng phải còn nguyên sau khi thư mục dữ liệu đổi tên
if ($oldExe -ne $exe) { New-Item -ItemType Directory -Force "$env:APPDATA\KinMan" | Out-Null; Set-Content "$env:APPDATA\KinMan\settings.json" '{"preset":"sharp"}' }
$web = Start-Process python -ArgumentList "`"$root/app/test/fake_github.py`"", "`"$root/app/dist`"", $new, '8123' -PassThru -WindowStyle Hidden
try {
  Start-Process $oldExe -ArgumentList '--lang=vi', "--shot=$($out -replace '/','\')", '--update'
  $end = (Get-Date).AddMinutes(4); $ok = $false
  while (!$ok -and (Get-Date) -lt $end) {
    Start-Sleep 2
    # bản mới đã nằm đúng chỗ, tự mở lại và phần nhận hình đã chạy
    $ok = (Test-Path $exe) -and (Get-Item $exe).VersionInfo.ProductVersion -like "$new*" -and
      (Get-Process 'Brimcast' -ErrorAction SilentlyContinue) -and (Get-Process brimcast-engine -ErrorAction SilentlyContinue)
  }
} finally { Stop-Process $web -Force }
foreach ($f in 'KinMan-test\kinman.log', 'Brimcast-test\brimcast.log') { if (Test-Path "$env:APPDATA\$f") { Copy-Item "$env:APPDATA\$f" "$out/update.log" } }
Get-Content "$out/update.log" -Encoding utf8 | Select-String 'update|Update|bộ cài|cập nhật' | Write-Host
if (!$ok) { throw 'cap nhat trong app khong xong' }
if ((Get-Content "$dir\resources\app-update.yml" -Raw) -notmatch 'repo: Brimcast') { throw 'ban moi chua tro sang repo Brimcast' }
if ($oldExe -ne $exe) {
  if ((Get-Content "$env:APPDATA\Brimcast\settings.json" -Raw) -notmatch '"preset":\s*"sharp"' -or (Test-Path "$env:APPDATA\KinMan")) { throw 'mat cai dat cu' }
  if (Test-Path $oldExe) { throw 'con sot app ten cu' }
  if ((netsh advfirewall firewall show rule name="Kin Man" | Out-String) -match 'Kin Man') { throw 'con sot luat tuong lua ten cu' }
  $links = Get-ChildItem "$env:PUBLIC\Desktop", "$env:ProgramData\Microsoft\Windows\Start Menu\Programs" -Recurse -Filter *.lnk | ForEach-Object BaseName
  if ($links -notcontains 'Brimcast' -or ($links | Where-Object { $_ -like 'K*n M*n' })) { throw "loi tat sai: $links" }
}
if ((netsh advfirewall firewall show rule name="Brimcast" | Out-String) -notmatch 'Brimcast') { throw 'thieu luat tuong lua sau cap nhat' }
if (Test-Path "$env:ProgramFiles\Brimcast\Brimcast.exe") { throw 'cap nhat vao nham thu muc' }
Get-Process 'Brimcast' | Stop-Process -Force; Start-Sleep 3
# ban cu khong co phan dieu khien, nen cap nhat xong phai co du va chay duoc
& "$dir\resources\control\python\python.exe" -I -X utf8 "$dir\resources\control\helper.py" --selftest
if ($LASTEXITCODE) { throw 'thieu phan dieu khien sau cap nhat' }
Write-Host "Cap nhat trong app len ${new}: dat"
exit 0
