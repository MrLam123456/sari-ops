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
$cmd = @'
@echo off
set D=%USERPROFILE%\Desktop
for /f "usebackq tokens=*" %%a in (`powershell -NoProfile -Command "[Environment]::GetFolderPath('Desktop')"`) do set D=%%a
del /q "%D%\Sari Chat*.lnk" >nul 2>&1
copy /y "%~dp0Sari Chat*.lnk" "%D%\" >nul
copy /y "%~dp0Sari Chat.lnk" "%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\" >nul
echo Da cai Sari Chat len man hinh. Lan sau dang nhap Sari Chat tu mo.
start "" "%~dp0Sari Chat.lnk"
pause
'@
[IO.File]::WriteAllText((Join-Path $out 'CAI DAT - bam dup vao day.cmd'), ($cmd -replace "`r?`n", "`r`n"), [Text.Encoding]::ASCII)
"C:\Sari Chat: " + (($keep | ForEach-Object { $_ -replace '\.lnk$', '' }) -join ', ')
