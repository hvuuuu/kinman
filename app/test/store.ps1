# Gói Microsoft Store: ký thử, cài, chạy như người dùng, kiểm tra dữ liệu và tường lửa, gỡ.
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path "$PSScriptRoot/../..").Path
$out = "$root/test-out/store"; New-Item -ItemType Directory -Force $out | Out-Null
$pkg = Get-ChildItem "$root/app/dist-store/*.appx" | Select-Object -First 1
$kit = Get-ChildItem "${env:ProgramFiles(x86)}\Windows Kits\10\bin\10.*\x64\signtool.exe" | Sort-Object FullName | Select-Object -Last 1
Write-Host "Goi: $($pkg.Name) $([math]::Round($pkg.Length/1MB)) MB"

# bản nộp lên Store không ký; bản sao này ký bằng chứng chỉ thử chỉ để cài trên máy test
$signed = "$env:TEMP\signed.appx"; Copy-Item $pkg.FullName $signed -Force
$cn = node -p "require('$($root -replace '\\','/')/app/electron-builder.store.cjs').appx.publisher"
$cert = New-SelfSignedCertificate -Type Custom -Subject $cn -KeyUsage DigitalSignature -CertStoreLocation Cert:\CurrentUser\My -TextExtension @('2.5.29.37={text}1.3.6.1.5.5.7.3.3', '2.5.29.19={text}')
Export-Certificate -Cert $cert -FilePath "$env:TEMP\t.cer" | Out-Null
Import-Certificate -FilePath "$env:TEMP\t.cer" -CertStoreLocation Cert:\LocalMachine\TrustedPeople | Out-Null
Import-Certificate -FilePath "$env:TEMP\t.cer" -CertStoreLocation Cert:\LocalMachine\Root | Out-Null
& $kit.FullName sign /fd SHA256 /sha1 $cert.Thumbprint $signed; if ($LASTEXITCODE) { throw 'khong ky duoc' }

# người đang dùng bản GitHub: cài đặt phải theo sang
New-Item -ItemType Directory -Force "$env:APPDATA\Brimcast-test" | Out-Null
Set-Content "$env:APPDATA\Brimcast-test\settings.json" '{"hud":true}'

Import-Module Appx -UseWindowsPowerShell -WarningAction SilentlyContinue
Add-AppxPackage -Path $signed
$p = Get-AppxPackage *Brimcast*; if (!$p) { throw 'khong cai duoc' }
Write-Host "Da cai: $($p.PackageFullName)"
$want = (Get-Content "$root/app/package.json" -Raw | ConvertFrom-Json).version -split '\.'
if ($p.Version -ne "$([int]$want[0] + 1).$($want[1]).$($want[2]).0") { throw "sai phien ban goi: $($p.Version)" }

Add-Type @'
using System; using System.Runtime.InteropServices;
[ComImport, Guid("2e941141-7f97-4756-ba1d-9decde894a3d"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAAM { [PreserveSig] int ActivateApplication([MarshalAs(UnmanagedType.LPWStr)] string id, [MarshalAs(UnmanagedType.LPWStr)] string args, int opt, out uint pid); }
[ComImport, Guid("45BA127D-10A8-46EA-8AB7-56EA9078943C")] class AAM { }
public static class Launch { public static uint Run(string id, string args) { uint p; int h = ((IAAM)new AAM()).ActivateApplication(id, args, 0, out p); if (h != 0) Marshal.ThrowExceptionForHR(h); return p; } }
'@
$id = [Launch]::Run("$($p.PackageFamilyName)!Brimcast", "--lang=vi --shot=$($out -replace '/','\')")
$end = (Get-Date).AddMinutes(4)
while ((Get-Process -Id $id -ErrorAction SilentlyContinue) -and (Get-Date) -lt $end) {
  if ((Test-Path "$out/fullscreen-now") -and !(Test-Path "$out/screen-done")) {
    python -c "from PIL import ImageGrab; ImageGrab.grab().save(r'$out/screen.png')"
    New-Item "$out/screen-done" | Out-Null
  }
  Start-Sleep -Milliseconds 300
}
$alive = Get-Process -Id $id -ErrorAction SilentlyContinue; if ($alive) { Stop-Process -Id $id -Force }
$data = "$env:LOCALAPPDATA\Packages\$($p.PackageFamilyName)\LocalCache\Roaming\Brimcast-Store-test"
if (Test-Path "$data\brimcast.log") { Copy-Item "$data\brimcast.log" $out; Get-Content "$out/brimcast.log" -Encoding utf8 -Tail 60 | Write-Host }
if ($alive) { throw 'app khong tu dong xong' }
$r = Get-Content "$out/result.json" -Raw | ConvertFrom-Json
$r | ConvertTo-Json -Depth 6 | Write-Host
if (!$r.waiting -or !$r.streaming -or !$r.waitingAgain) { throw 'luong chinh khong chay het' }
if ($r.store -ne $true -or $r.updateButton -ne $false) { throw 'ban Store con nut kiem tra cap nhat' }
if (!(Test-Path "$data\settings.json") -or (Test-Path "$env:APPDATA\Brimcast-Store-test")) { throw 'du lieu khong nam trong goi' }
if ((Get-Content "$data\settings.json" -Raw) -notmatch '"hud":\s*true') { throw 'khong mang duoc cai dat tu ban GitHub sang' }
if ((Get-Content "$env:APPDATA\Brimcast-test\settings.json" -Raw).Trim() -ne '{"hud":true}') { throw 'ban Store sua cai dat cua ban GitHub' }
if (Get-Process brimcast-engine -ErrorAction SilentlyContinue) { throw 'engine con chay sau khi dong app' }

$fw = Get-NetFirewallApplicationFilter -PolicyStore ActiveStore | Where-Object Program -like '*brimcast-engine.exe' | Get-NetFirewallRule
$fw | Format-Table DisplayName, Direction, Action, Profile, Enabled | Out-String | Write-Host
if (@($fw | Where-Object { $_.Direction -eq 'Inbound' -and $_.Action -eq 'Allow' }).Count -lt 2) { throw 'thieu luat tuong lua' }

# bộ kiểm tra của Microsoft, cũng là thứ Store chạy khi duyệt
$wack = "${env:ProgramFiles(x86)}\Windows Kits\10\App Certification Kit\appcert.exe"
if (Test-Path $wack) {
  & $wack reset | Out-Null
  & $wack test -appxpackagepath $signed -reportoutputpath "$((Resolve-Path $out).Path)\wack.xml" | Select-Object -Last 5 | Write-Host
  if (Test-Path "$out/wack.xml") {
    [xml]$x = Get-Content "$out/wack.xml" -Raw
    Write-Host "WACK: $($x.REPORT.OVERALL_RESULT)"
    foreach ($t in $x.SelectNodes('//TEST')) {
      $res = $t.RESULT.InnerText.Trim()
      if ($res -ne 'PASS') { Write-Host "  [$res] $($t.NAME) (optional=$($t.OPTIONAL))"; $t.SelectNodes('.//MESSAGE') | Select-Object -First 8 | ForEach-Object { Write-Host "     $($_.TEXT)" } }
    }
  } else { Write-Host 'WACK khong tao duoc bao cao' }
} else { Write-Host 'May nay khong co WACK' }

Get-AppxPackage *Brimcast* | Remove-AppxPackage; Start-Sleep 3
if ((Get-AppxPackage *Brimcast*) -or (Test-Path $data)) { throw 'go khong sach' }
Write-Host 'Goi Store: cai, chay, go: dat'
exit 0
