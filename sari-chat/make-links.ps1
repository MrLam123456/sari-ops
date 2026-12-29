# Sari Chat - tao thu muc chung C:\Sari Chat cho TAI KHOAN NHAN VIEN (Windows Standard User).
# Moi phong dang chay tren may = 1 loi tat; phong "(sua code)" khong tao loi tat rieng.
# Nhan vien dang nhap tai khoan cua minh -> mo C:\Sari Chat -> bam dup file CAI DAT.
param([string]$Dir = (Split-Path -Parent $MyInvocation.MyCommand.Path))
$ErrorActionPreference = 'Stop'
$cfg = Get-Content -Raw -Encoding UTF8 (Join-Path $Dir 'config.json') | ConvertFrom-Json
$edge = @("${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe", "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $edge) { 'khong thay Edge'; exit }
$out = 'C:\Sari Chat'
New-Item -ItemType Directory -Force $out | Out-Null
$ws = New-Object -ComObject WScript.Shell
function Link($name, $q) {
  $l = $ws.CreateShortcut((Join-Path $out "$name.lnk"))
  $l.TargetPath = $edge; $l.Arguments = "--app=http://127.0.0.1:8790/$q --window-size=980,820"; $l.IconLocation = "$edge,0"; $l.Save()
}
$keep = @('Sari Chat.lnk')
Link 'Sari Chat' ''
foreach ($r in $cfg.rooms) {
  if ($r.name -match '\(s.a code\)') { continue }
  $short = ($r.name -split (' ' + [char]0xB7 + ' '))[0] -replace '[^\w .+-]', ''
  $n = "Sari Chat - $short"
  Link $n "?room=$($r.id)"; $keep += "$n.lnk"
}
Get-ChildItem $out -Filter 'Sari Chat*.lnk' | Where-Object { $keep -notcontains $_.Name } | Remove-Item -Force
# Don Zalo cho tai khoan nhan vien (giong tai khoan Admin): moi ngay xoa file cu hon 7 ngay gom anh/video/file da tai ve
# (ZaloData\media) va tin nhan cua cuoc tro chuyen khong co tin moi 7 ngay (Database\...\Core\Message, 1 file/cuoc).
# Khong dung file tai khoan/danh ba/cai dat de Zalo khong bi dang xuat. Chay bang chinh tai khoan nhan vien
# (may theo doi chay quyen Admin khong vao duoc thu muc cua ho).
$don = @'
$ErrorActionPreference = 'SilentlyContinue'
$z = Join-Path $env:APPDATA 'ZaloData'; $log = Join-Path $env:LOCALAPPDATA 'SariDonZalo.log'
if (-not (Test-Path -LiteralPath $z)) { exit }
$old = (Get-Date).AddDays(-7); $n = 0; $sz = 0
$files = @(Get-ChildItem -LiteralPath (Join-Path $z 'media') -Recurse -Force -File) + @(Get-ChildItem -LiteralPath (Join-Path $z 'Database') -Recurse -Force -File | Where-Object { $_.FullName -like '*\Core\Message\*' })
$files | Where-Object { $_ -and $_.LastWriteTime -lt $old } | ForEach-Object { $l = $_.Length; try { Remove-Item -LiteralPath $_.FullName -Force -Confirm:$false -ErrorAction Stop; $n++; $sz += $l } catch {} }
Add-Content -LiteralPath $log -Value ("{0:yyyy-MM-dd HH:mm} xoa {1} file Zalo cu hon 7 ngay ({2:N2} GB)" -f (Get-Date), $n, ($sz / 1GB))
'@
[IO.File]::WriteAllText((Join-Path $out 'don-zalo.ps1'), ($don -replace "`r?`n", "`r`n"), [Text.Encoding]::ASCII)
$cmd = @'
@echo off
powershell -NoProfile -Command "$a=New-ScheduledTaskAction -Execute 'powershell.exe' -Argument '-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File \"C:\Sari Chat\don-zalo.ps1\"'; $t=New-ScheduledTaskTrigger -Daily -At 12:30; $s=New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries; Register-ScheduledTask -TaskName ('Sari Don Zalo - '+$env:USERNAME) -Action $a -Trigger $t -Settings $s -Force | Out-Null" >nul 2>&1
set D=%USERPROFILE%\Desktop
for /f "usebackq tokens=*" %%a in (`powershell -NoProfile -Command "[Environment]::GetFolderPath('Desktop')"`) do set D=%%a
del /q "%D%\Sari Chat*.lnk" >nul 2>&1
copy /y "%~dp0Sari Chat*.lnk" "%D%\" >nul
copy /y "%~dp0Sari Chat.lnk" "%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\" >nul
echo Da cai Sari Chat len man hinh. Lan sau dang nhap Sari Chat tu mo.
echo Da bat tu dong don Zalo: moi ngay xoa anh/video/file va tin nhan cu hon 7 ngay.
start "" "%~dp0Sari Chat.lnk"
pause
'@
[IO.File]::WriteAllText((Join-Path $out 'CAI DAT - bam dup vao day.cmd'), ($cmd -replace "`r?`n", "`r`n"), [Text.Encoding]::ASCII)
"C:\Sari Chat: " + (($keep | ForEach-Object { $_ -replace '\.lnk$', '' }) -join ', ')
