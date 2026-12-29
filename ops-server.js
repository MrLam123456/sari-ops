// Sari · Máy theo dõi Phòng Vận hành
// Chỉ ĐỌC trạng thái: tiến trình, Task Scheduler, file log, git. Không bật/tắt/sửa tool nào.
// Chạy: node ops-server.js   → mở http://localhost:8787
"use strict";
const http = require("http"), fs = require("fs"), path = require("path"), { execFile } = require("child_process");
const PORT = +process.env.SARI_OPS_PORT || 8787;
const CFG = path.join(__dirname, "tools.json");
const PAGE = path.join(process.env.USERPROFILE || "C:\\Users\\admin", "SariMarketing3D", "Phong Marketing Sari.html");
const SCAN_MS = 45000; // 15s → 45s: mỗi lần quét mở 2 PowerShell, quét dày làm CPU máy cao

const env = s => String(s || "").replace(/%([A-Z_]+)%/gi, (_, k) => process.env[k] || "");
const loadCfg = () => { try { return JSON.parse(fs.readFileSync(CFG, "utf8").replace(/^﻿/, "")); } catch (e) { return { tools: [], error: String(e.message) }; } };
const GH = fs.existsSync("C:/Program Files/GitHub CLI/gh.exe") ? "C:/Program Files/GitHub CLI/gh.exe" : "gh";
const run = (file, args, timeout = 20000) => new Promise(r => execFile(file, args, { maxBuffer: 64 << 20, windowsHide: true, timeout, encoding: "utf8" }, (e, o) => r(e ? "" : o)));
const ps = cmd => run("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", "[Console]::OutputEncoding=[Text.Encoding]::UTF8;" + cmd]);
const asArr = v => v == null ? [] : Array.isArray(v) ? v : [v];

// Báo cáo thư mục lớn (chỉ đọc) cho /bigdirs
const BIG = { busy: false, at: 0, dirs: [] };
const BIG_PS = `$ErrorActionPreference='SilentlyContinue'
Add-Type -TypeDefinition 'using System; using System.IO; using System.Text; using System.Collections.Generic;
public static class SariDU { public static string Run(int maxDepth) {
  string sep = Path.DirectorySeparatorChar.ToString(); string root = Path.GetPathRoot(Environment.SystemDirectory);
  var sizes = new Dictionary<string,long>(StringComparer.OrdinalIgnoreCase); var big = new List<KeyValuePair<string,long>>(); var st = new Stack<DirectoryInfo>();
  foreach (var d in new DirectoryInfo(root).GetDirectories()) if ((d.Attributes & FileAttributes.ReparsePoint) == 0) st.Push(d);
  foreach (var f in new DirectoryInfo(root).GetFiles()) if (f.Length > (1L << 30)) big.Add(new KeyValuePair<string,long>(f.FullName, f.Length));
  while (st.Count > 0) { var d = st.Pop(); long s = 0;
    try { foreach (var f in d.EnumerateFiles()) { s += f.Length; if (f.Length > (2L << 30)) big.Add(new KeyValuePair<string,long>(f.FullName, f.Length)); } } catch {}
    var parts = d.FullName.TrimEnd(Path.DirectorySeparatorChar).Split(Path.DirectorySeparatorChar);
    for (int k = 2; k <= Math.Min(parts.Length, maxDepth + 1); k++) { string key = String.Join(sep, parts, 0, k); long v; sizes.TryGetValue(key, out v); sizes[key] = v + s; }
    try { foreach (var x in d.EnumerateDirectories()) if ((x.Attributes & FileAttributes.ReparsePoint) == 0) st.Push(x); } catch {} }
  var sb = new StringBuilder("["); bool first = true;
  foreach (var kv in sizes) if (kv.Value > (1L << 30)) { if (!first) sb.Append(","); first = false; sb.Append("{\\"p\\":\\"" + kv.Key.Replace(sep, sep + sep) + "\\",\\"gb\\":" + Math.Round(kv.Value / 1073741824.0, 2).ToString(System.Globalization.CultureInfo.InvariantCulture) + ",\\"d\\":" + (kv.Key.Split(Path.DirectorySeparatorChar).Length - 1) + "}"); }
  foreach (var kv in big) { if (!first) sb.Append(","); first = false; sb.Append("{\\"p\\":\\"" + kv.Key.Replace(sep, sep + sep) + "\\",\\"gb\\":" + Math.Round(kv.Value / 1073741824.0, 2).ToString(System.Globalization.CultureInfo.InvariantCulture) + ",\\"f\\":1}"); }
  return sb.Append("]").ToString(); } }'
[SariDU]::Run(7)`;
function sampleBig() {
  BIG.busy = true;
  run("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", "[Console]::OutputEncoding=[Text.Encoding]::UTF8;" + BIG_PS], 1800000).then(o => {
    try { BIG.dirs = asArr(JSON.parse(o.trim() || "[]")).sort((a, b) => b.gb - a.gb); } catch (e) {}
    BIG.at = Date.now(); BIG.busy = false;
  });
}

let procs = [], tasks = {}, git = {}, gh = {}, lastScan = 0, ghOk = null, peerData = {};
const HOST = () => { const c = loadCfg(); if (c.machine) return c.machine; try { return fs.readFileSync(path.join(__dirname, "machine.txt"), "utf8").replace(/^﻿/, "").trim() || require("os").hostname(); } catch (e) { return require("os").hostname(); } };
const TS = "C:/Program Files/Tailscale/tailscale.exe";
// Cấu hình máy (đọc 1 lần): CPU, số luồng, RAM, tên Windows — để Phòng Vận hành biết tool chạy trên máy nào.
const HW = (() => { const os = require("os"), c = os.cpus() || [];
  const cpu = String((c[0] && c[0].model) || "").replace(/\((R|TM)\)/gi, "").replace(/ CPU /gi, " ").replace(/@.*$/, "").replace(/\s+/g, " ").trim();
  return { cpu, threads: c.length, ramGB: Math.round(os.totalmem() / 2 ** 30), pc: os.hostname() }; })();
// Tải máy hiện tại: % CPU (đo chênh lệch 5 giây) và % RAM đang dùng.
let LOAD = null, prevCpu = null;
function sampleLoad() {
  const os = require("os"); let idle = 0, total = 0;
  for (const x of os.cpus() || []) { for (const k in x.times) total += x.times[k]; idle += x.times.idle; }
  const tm = os.totalmem(), fm = os.freemem();
  if (prevCpu && total > prevCpu.total) LOAD = { cpu: Math.round(100 * (1 - (idle - prevCpu.idle) / (total - prevCpu.total))), ram: Math.round(100 * (1 - fm / tm)), ramUsedGB: +((tm - fm) / 2 ** 30).toFixed(1), disk: DISK, at: new Date().toISOString() };
  prevCpu = { idle, total };
}
// Ổ cứng (10 phút/lần): dung lượng từng ổ đĩa cứng + tình trạng sức khỏe ổ vật lý (SSD/HDD)
let DISK = null;
function sampleDisk() {
  const cmd = "[Console]::OutputEncoding=[Text.Encoding]::UTF8; $v=@(Get-CimInstance Win32_LogicalDisk -Filter 'DriveType=3' | ForEach-Object { [pscustomobject]@{ d=$_.DeviceID; size=[math]::Round($_.Size/1GB); free=[math]::Round($_.FreeSpace/1GB,1) } });" +
    " $p=@(Get-PhysicalDisk -EA SilentlyContinue | ForEach-Object { [pscustomobject]@{ n=$_.FriendlyName; t=[string]$_.MediaType; h=[string]$_.HealthStatus; size=[math]::Round($_.Size/1GB) } });" +
    " ConvertTo-Json -Compress -Depth 3 @{ vol=$v; phys=$p }";
  require("child_process").execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", cmd], { windowsHide: true, encoding: "utf8", timeout: 60000 }, (e, o) => {
    try { const j = JSON.parse(o); DISK = { vol: [].concat(j.vol || []), phys: [].concat(j.phys || []), at: new Date().toISOString() }; } catch (x) {}
  });
}
sampleLoad(); setInterval(sampleLoad, 5000).unref();
sampleDisk(); setInterval(sampleDisk, 10 * 60000).unref();
let FB = null; try { FB = require("./fb-poster"); } catch (e) { if (e.code !== "MODULE_NOT_FOUND") console.error("fb-poster:", e.message); }
function getJson(url, ms = 5000) {
  return new Promise(resolve => {
    const req = http.get(url, { timeout: ms }, res => { let b = ""; res.setEncoding("utf8"); res.on("data", d => b += d); res.on("end", () => { try { resolve(JSON.parse(b)); } catch (e) { resolve(null); } }); });
    req.on("timeout", () => { req.destroy(); resolve(null); }); req.on("error", () => resolve(null));
  });
}

function getJson(url, ms = 5000) {
  return new Promise(resolve => {
    const req = http.get(url, { timeout: ms }, res => { let b = ""; res.setEncoding("utf8"); res.on("data", d => b += d); res.on("end", () => { try { resolve(JSON.parse(b)); } catch (e) { resolve(null); } }); });
    req.on("timeout", () => { req.destroy(); resolve(null); }); req.on("error", () => resolve(null));
  });
}
async function scanPeers(cfg) {
  // Tự tìm các PC trong mạng Tailscale + các peer khai báo tay trong tools.json
  const targets = (cfg.peers || []).map(p => ({ key: p.url, url: p.url.replace(/\/$/, ""), name: p.name }));
  if (fs.existsSync(TS)) {
    const out = await run(TS, ["status", "--json"], 10000);
    try {
      const j = JSON.parse(out);
      for (const p of Object.values(j.Peer || {})) {
        const ip = (p.TailscaleIPs || []).find(x => x.includes("."));
        if (ip && (p.OS || "").toLowerCase().startsWith("windows")) targets.push({ key: ip, url: "http://" + ip + ":8787", name: p.HostName, online: p.Online });
      }
    } catch (e) {}
  }
  for (const t of targets) {
    // Tailscale đôi khi báo offline dù kết nối thẳng vẫn chạy (PC 3, 27/12) -> vẫn thử, chờ ngắn hơn
    const d = await getJson(t.url + "/status?local=1", t.online === false ? 3000 : 5000);
    const prev = peerData[t.key];
    if (d && Array.isArray(d.tools)) peerData[t.key] = { ok: true, name: aliasOf(cfg, d) || d.host || t.name, url: t.url, tools: d.tools, hw: d.hw || null, load: d.load || null, known: true };
    else if (prev && prev.known) peerData[t.key] = { ...prev, ok: false };   // từng kết nối, giờ mất
    else delete peerData[t.key];                                             // PC chưa cài Sari Ops: bỏ qua
  }
}

async function scanProcs() {
  const out = await ps("Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -or $_.Name -match '^Simple' } | Select-Object ProcessId,Name,@{n='CommandLine';e={ if($_.CommandLine){ $_.CommandLine } else { $_.Name + ' (quyen admin)' } }},ExecutablePath,@{n='Start';e={ if($_.CreationDate){ $_.CreationDate.ToString('o') } }} | ConvertTo-Json -Compress");
  try { const a = asArr(JSON.parse(out)); if (a.length) procs = a; } catch (e) { /* giữ lần quét trước */ }
}
async function scanTasks(cfg) {
  const names = [...new Set(cfg.tools.filter(t => t.task).map(t => t.task))];
  if (!names.length) return;
  const items = names.map(n => { const q = n.replace(/'/g, "''"); return `(& { $t=Get-ScheduledTask -TaskName '${q}' -EA SilentlyContinue; $i=$null; if($t){$i=$t|Get-ScheduledTaskInfo -EA SilentlyContinue}; [pscustomobject]@{n='${q}';state=[string]$t.State;last=$(if($i -and $i.LastRunTime){$i.LastRunTime.ToString('o')});result=$(if($i){$i.LastTaskResult})} })`; }).join(",");
  const out = await ps(`@(${items}) | ConvertTo-Json -Compress`);
  try { const m = {}; asArr(JSON.parse(out)).forEach(x => m[x.n] = x); tasks = m; } catch (e) {}
}
async function scanGit(cfg) {
  for (const t of cfg.tools) {
    const p = env(t.path); if (!p || !fs.existsSync(path.join(p, ".git"))) continue;
    const g = git[t.id]; if (g && Date.now() - g.at < 5 * 60000) continue;
    const o = (await run("git", ["-C", p, "log", "-1", "--format=%cI|%h|%s"])).trim();
    if (o) { const [date, hash, ...msg] = o.split("|"); git[t.id] = { at: Date.now(), date, hash, msg: msg.join("|") }; }
  }
}
async function scanGh(cfg) {
  if (ghOk === false) return;
  for (const t of cfg.tools) {
    if (!t.repo) continue;
    const g = gh[t.id]; if (g && Date.now() - g.at < 30 * 60000) continue;
    const o = await run(GH, ["api", "repos/" + t.repo, "--jq", "{pushed:.pushed_at,desc:.description,private:.private,url:.html_url}"]);
    if (!o) { if (ghOk === null) ghOk = false; gh[t.id] = { at: Date.now(), error: true }; continue; }
    ghOk = true;
    try { gh[t.id] = { at: Date.now(), ...JSON.parse(o) }; } catch (e) {}
  }
}
const RAW = "https://raw.githubusercontent.com/MrLam123456/sari-ops/main/profiles/";
let lastProfileSync = 0;
function httpsText(url) {
  return new Promise(resolve => {
    require("https").get(url, { timeout: 10000 }, res => { if (res.statusCode !== 200) { res.resume(); return resolve(null); } let b = ""; res.setEncoding("utf8"); res.on("data", d => b += d); res.on("end", () => resolve(b)); }).on("error", () => resolve(null));
  });
}
async function syncProfile() {
  const pf = path.join(__dirname, "profile.txt");
  if (!fs.existsSync(pf) || Date.now() - lastProfileSync < 10 * 60000) return;
  lastProfileSync = Date.now();
  const name = fs.readFileSync(pf, "utf8").replace(/^\uFEFF/, "").trim(); if (!/^[\w-]+$/.test(name)) return;
  const txt = await httpsText(RAW + name + ".json?t=" + Date.now());
  try { const j = JSON.parse(txt); if (Array.isArray(j.tools) && txt !== fs.readFileSync(CFG, "utf8")) fs.writeFileSync(CFG, txt, "utf8"); } catch (e) {}
}
// ===== Lệnh từ PC 1 qua profile trên GitHub (không mở thêm cổng mạng) =====
// "enforce": { "<TÊN WINDOWS>": { "stop": ["<id tool>"] } }
// -> máy có đúng tên Windows đó tự tắt tool + tắt tự khởi động (giống "Disable" trong Task Manager). Chỉ TẮT, không chạy lệnh tùy ý.
const ENF_LOG = path.join(__dirname, "enforce.log");
const enfLog = m => { try { fs.appendFileSync(ENF_LOG, new Date().toISOString() + " " + m + "\n", "utf8"); } catch (e) {} };
const STARTUP_OFF_PS = String.raw`
$sa='HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved'; $off=[byte[]](3,0,0,0,0,0,0,0,0,0,0,0); $done=@()
function Off($sub,$name){ $k="$sa\$sub"; if(-not(Test-Path $k)){ New-Item $k -Force | Out-Null }; $cur=(Get-ItemProperty $k -EA SilentlyContinue).$name; if(-not $cur -or $cur[0] -ne 3){ New-ItemProperty $k -Name $name -PropertyType Binary -Value $off -Force | Out-Null; $script:done+="$sub/$name" } }
$run=Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run' -EA SilentlyContinue
if($run){ $run.PSObject.Properties | Where-Object { $_.Name -notlike 'PS*' -and ("$($_.Name) $($_.Value)" -match $re) } | ForEach-Object { Off 'Run' $_.Name } }
$sf=[Environment]::GetFolderPath('Startup'); Get-ChildItem $sf -File -EA SilentlyContinue | Where-Object { $_.Name -match $re } | ForEach-Object { Off 'StartupFolder' $_.Name }
$hk=Get-ItemProperty 'HKLM:\Software\Microsoft\Windows\CurrentVersion\Run' -EA SilentlyContinue
if($hk){ $hk.PSObject.Properties | Where-Object { $_.Name -notlike 'PS*' -and ("$($_.Name) $($_.Value)" -match $re) } | ForEach-Object { $done+="HKLM-can-Admin/$($_.Name)" } }
$done -join ';'`;
const STARTUP_ON_PS = String.raw`
$sa='HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved'; $on=[byte[]](2,0,0,0,0,0,0,0,0,0,0,0); $done=@(); $cmd=$null
function On($sub,$name){ $k="$sa\$sub"; $cur=(Get-ItemProperty $k -EA SilentlyContinue).$name; if($cur -and $cur[0] -ne 2){ New-ItemProperty $k -Name $name -PropertyType Binary -Value $on -Force | Out-Null; $script:done+="bat-tu-khoi-dong:$sub/$name" } }
$run=Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run' -EA SilentlyContinue
if($run){ $run.PSObject.Properties | Where-Object { $_.Name -notlike 'PS*' -and ("$($_.Name) $($_.Value)" -match $re) } | ForEach-Object { On 'Run' $_.Name; if(-not $cmd){ $cmd=$_.Value } } }
$sf=[Environment]::GetFolderPath('Startup'); $lnk=Get-ChildItem $sf -File -EA SilentlyContinue | Where-Object { $_.Name -match $re }
$lnk | ForEach-Object { On 'StartupFolder' $_.Name }
$exe=$null
foreach($d in @($dir, "$env:ProgramFiles\$name", ("" + [Environment]::GetEnvironmentVariable('ProgramFiles(x86)') + "\$name"), "$env:LOCALAPPDATA\Programs\$name")){ if($d -and (Test-Path $d)){ $exe=Get-ChildItem $d -Filter *.exe -EA SilentlyContinue | Where-Object { $_.Name -notmatch '(?i)unins|uninstall|update|elevate' } | Sort-Object { -not ($_.BaseName -match $re) } | Select-Object -First 1; if($exe){ break } } }
if($exe){ Start-Process -FilePath $exe.FullName -WorkingDirectory $exe.DirectoryName; $done+="mo:$($exe.FullName)" }
elseif($lnk){ Invoke-Item ($lnk | Select-Object -First 1).FullName; $done+="mo:$(($lnk | Select-Object -First 1).Name)" }
elseif($cmd){ Start-Process cmd.exe -ArgumentList '/c','start','""',$cmd -WindowStyle Hidden; $done+="mo:$cmd" }
else { $done+="KHONG-TIM-THAY-APP" }
$done -join ';'`;
// Tool UiPath ("uipath": {"process": "<tên>"} trong tools.json): mở UiPath Assistant rồi chạy kịch bản.
// Không ghi tên kịch bản -> chạy lại kịch bản chạy gần nhất (đọc processName trong nhật ký Execution của UiPath).
const UIPATH_START_PS = String.raw`
$done=@(); $roots=@('C:\Program Files\UiPathPlatform','C:\Program Files\UiPath','C:\Program Files (x86)\UiPath',"$env:LOCALAPPDATA\Programs\UiPath","$env:LOCALAPPDATA\UiPath")
function Find($n){ foreach($r in $roots){ if(Test-Path $r){ $f=Get-ChildItem $r -Recurse -Filter $n -EA SilentlyContinue | Sort-Object LastWriteTime -Descending | Select-Object -First 1; if($f){ return $f } } }; $null }
$asst=Find 'UiPath.Assistant.exe'; $robot=Find 'UiRobot.exe'
if($asst -and -not (Get-Process -Name 'UiPath.Assistant' -EA SilentlyContinue)){ Start-Process -FilePath $asst.FullName -WorkingDirectory $asst.DirectoryName; $done+="mo-assistant"; Start-Sleep 25 }
if(-not $proc){ $lg=Get-ChildItem "$env:LOCALAPPDATA\UiPath\Logs" -Filter '*_Execution.log' -EA SilentlyContinue | Sort-Object LastWriteTime -Descending | Select-Object -First 5
  foreach($l in $lg){ $m=Select-String -LiteralPath $l.FullName -Pattern '"processName":"([^"]+)"' -EA SilentlyContinue | Select-Object -Last 1; if($m){ $proc=$m.Matches[0].Groups[1].Value; $done+="kich-ban-gan-nhat:$proc"; break } } }
if(Get-Process -Name 'UiPath.Executor' -EA SilentlyContinue){ $done+="robot-dang-chay" }
elseif($proc -and $robot){ Start-Process -FilePath $robot.FullName -ArgumentList 'execute','--process',$proc -WindowStyle Hidden; $done+="chay:$proc" }
elseif(-not $robot){ $done+="KHONG-TIM-THAY-UiRobot.exe" } else { $done+="KHONG-BIET-KICH-BAN" }
$done -join ';'`;
// Dọn rác MỘT LẦN (enforce."<máy>".cleanup = "<mã đợt>"): chỉ các mục cố định dưới đây, không nhận đường dẫn tùy ý.
// Thùng rác, Temp, cache pip/npm/electron, cache Chrome (giữ đăng nhập), CrashDumps. Không đụng Desktop/Downloads/Documents.
const CLEAN_PS = String.raw`
$ErrorActionPreference='SilentlyContinue'; $b=(Get-PSDrive C).Free; $L=$env:LOCALAPPDATA
function Zap($p){ try { Remove-Item -LiteralPath $p -Recurse -Force -Confirm:$false -ErrorAction Stop } catch {} }
Clear-RecycleBin -DriveLetter C -Force -Confirm:$false
$old=(Get-Date).AddDays(-2); Get-ChildItem "$L\Temp" -Force | Where-Object { $_.Name -ne 'claude' -and $_.Name -notlike '_MEI*' -and $_.LastWriteTime -lt $old } | ForEach-Object { Zap $_.FullName }
foreach($d in "$L\pip\cache","$L\npm-cache","$L\electron\Cache","$L\CrashDumps"){ Get-ChildItem $d -Force | ForEach-Object { Zap $_.FullName } }
Get-ChildItem "$L\Google\Chrome\User Data" -Directory -Force | ForEach-Object { foreach($s in 'Cache','Code Cache','GPUCache','DawnGraphiteCache','DawnWebGPUCache'){ $p=Join-Path $_.FullName $s; if(Test-Path $p){ Get-ChildItem $p -Recurse -Force -File | ForEach-Object { Zap $_.FullName } } } }
# VS Code: chỉ xóa thư mục tiện ích KHÔNG còn trong extensions.json (bản cũ sau cập nhật) + cache/nhật ký
foreach($u in Get-ChildItem C:\Users -Directory -Force){ $ex=Join-Path $u.FullName '.vscode\extensions'; $j=Join-Path $ex 'extensions.json'
  if(Test-Path $j){ $keep=@{}; foreach($e in (Get-Content $j -Raw -Encoding UTF8 | ConvertFrom-Json)){ if($e.relativeLocation){ $keep[$e.relativeLocation.ToLower()]=1 } }
    if($keep.Count -gt 0){ Get-ChildItem $ex -Directory -Force | Where-Object { -not $keep.ContainsKey($_.Name.ToLower()) } | ForEach-Object { Zap $_.FullName } } }
  $c=Join-Path $u.FullName 'AppData\Roaming\Code'; foreach($s in 'Cache','CachedData','Code Cache','GPUCache','CachedExtensionVSIXs','DawnGraphiteCache','DawnWebGPUCache','Service Worker\CacheStorage','logs'){ $p=Join-Path $c $s; if(Test-Path $p){ Get-ChildItem $p -Force | Where-Object { $_.LastWriteTime -lt $old } | ForEach-Object { Zap $_.FullName } } } }
# Đường dẫn thêm do chủ máy duyệt (enforce.<máy>.cleanupPaths, tương đối với thư mục người dùng): bỏ qua nếu có tiến trình đang chạy từ đó
$procs=@(Get-CimInstance Win32_Process | ForEach-Object { ([string]$_.ExecutablePath)+' '+([string]$_.CommandLine) })
foreach($rel in $extra){ if(-not $rel -or $rel -match '\.\.|^[\\/]|:'){ continue }; $star=$rel.EndsWith('\*'); $base=Join-Path $env:USERPROFILE ($rel -replace '\\\*$','')
  if(-not (Test-Path -LiteralPath $base)){ "khong thay: $rel"; continue }
  if(@($procs | Where-Object { $_ -like "*$base*" }).Count){ "BO QUA (dang chay): $rel"; continue }
  if($star){ Get-ChildItem -LiteralPath $base -Force | ForEach-Object { Zap $_.FullName } } else { Zap $base }; "da xoa: $rel" }
$a=(Get-PSDrive C).Free; "giai phong {0:N2} GB, con trong {1:N2} GB" -f (($a-$b)/1073741824),($a/1073741824)`;
async function enforceCleanup(tag, extra) {
  if (!/^[\w-]{1,40}$/.test(tag)) return;
  const ex = (Array.isArray(extra) ? extra : []).filter(p => typeof p === "string" && /^[\w .\\-]+(\\\*)?$/.test(p) && !p.includes("..")).slice(0, 20);
  const exPs = "$extra=@(" + ex.map(p => "'" + p.replace(/'/g, "''") + "'").join(",") + ");";
  const mark = path.join(__dirname, "cleanup-" + tag + ".done");
  if (fs.existsSync(mark)) return;
  fs.writeFileSync(mark, new Date().toISOString());
  enfLog(`dọn rác đợt ${tag}: bắt đầu`);
  const o = (await run("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", "[Console]::OutputEncoding=[Text.Encoding]::UTF8;" + exPs + CLEAN_PS], 1800000)).trim();
  enfLog(`dọn rác đợt ${tag}: ${o || "không có kết quả"}`);
  BIG.at = 0; sampleDisk();
}
// Tỉa định kỳ (enforce.<máy>.prune = [{path, days}]): mỗi 24 giờ xóa các mục CON cũ hơn <days> ngày trong thư mục
// (tương đối với thư mục người dùng). Dùng cho thư mục ảnh tạm của tool, vd ảnh tool 3 đã tải lên sari.vn.
// allUsers:true = tỉa cùng đường dẫn trong MỌI tài khoản Windows (vd ảnh/video/file Zalo PC: AppData\Roaming\ZaloData\media
// và tin nhắn Zalo); loại này chỉ xóa file, giữ nguyên thư mục để app không lỗi.
// match = chỉ xóa file có đường dẫn khớp mẫu (-like), vd "*\Core\Message\*" = file tin nhắn từng cuộc trò chuyện của Zalo PC
// (1 file/cuộc trò chuyện; không đụng file tài khoản/danh bạ/cài đặt để Zalo không bị đăng xuất).
const PRUNE_PS = String.raw`
$ErrorActionPreference='SilentlyContinue'; $b=(Get-PSDrive C).Free
foreach($x in $prune){ $rel=$x[0]; $days=[int]$x[1]; $all=[bool]$x[2]; $like=[string]$x[3]; if(-not $like){ $like='*' }; if(-not $rel -or $rel -match '\.\.|^[\\/]|:' -or $days -lt 3){ continue }
  if($all){ $bases=@(Get-CimInstance Win32_UserProfile | Where-Object { -not $_.Special -and $_.LocalPath -like 'C:\Users\*' } | ForEach-Object { ,@((Join-Path $_.LocalPath $rel), ((Split-Path $_.LocalPath -Leaf) + '\' + $rel)) }) } else { $bases=@(,@((Join-Path $env:USERPROFILE $rel), $rel)) }
  foreach($bb in $bases){ $base=$bb[0]; $lbl=$bb[1]
  if(-not (Test-Path -LiteralPath $base)){ "khong thay/khong vao duoc: $lbl"; continue }
  $old=(Get-Date).AddDays(-$days); $n=0; $sz=0
  # Theo TỪNG FILE (thư mục con như ảnh theo mã CĐT dùng mãi, ngày sửa thư mục luôn mới), rồi bỏ thư mục rỗng
  $root=(Get-Item -LiteralPath $base -Force).Target; if(-not $root){ $root=$base } elseif($root -is [array]){ $root=$root[0] }
  Get-ChildItem -LiteralPath $root -Recurse -Force -File | Where-Object { $_.LastWriteTime -lt $old -and $_.FullName -like $like } | ForEach-Object { $l=$_.Length; try { Remove-Item -LiteralPath $_.FullName -Force -Confirm:$false -ErrorAction Stop; $n++; $sz+=$l } catch {} }
  if(-not $all){ Get-ChildItem -LiteralPath $root -Recurse -Force -Directory | Sort-Object { $_.FullName.Length } -Descending | Where-Object { -not (Get-ChildItem -LiteralPath $_.FullName -Force | Select-Object -First 1) } | ForEach-Object { Remove-Item -LiteralPath $_.FullName -Force -Confirm:$false } }
  "{0} : xoa {1} file cu hon {2} ngay ({3:N2} GB)" -f $lbl,$n,$days,($sz/1073741824) } }
$a=(Get-PSDrive C).Free; "giai phong {0:N2} GB, con trong {1:N2} GB" -f (($a-$b)/1073741824),($a/1073741824)`;
// Chuyển MỘT LẦN thư mục sang ổ khác (enforce.<máy>.relocate = [{path, to}]): đổi tên thư mục cũ, tạo junction ở đường
// dẫn cũ trỏ sang ổ mới (tool vẫn dùng đường dẫn cũ), rồi dời ruột sang. Có junction rồi thì bỏ qua.
const RELOCATE_PS = String.raw`
$ErrorActionPreference='SilentlyContinue'
$src=Join-Path $env:USERPROFILE $rel; $it=Get-Item -LiteralPath $src -Force
if($it -and ($it.Attributes -band [IO.FileAttributes]::ReparsePoint)){ "da la junction: $src -> $(($it).Target)"; return }
if(-not (Test-Path -LiteralPath (Split-Path $dst -Qualifier))){ "khong co o $(Split-Path $dst -Qualifier), bo qua"; return }
New-Item -ItemType Directory -Force -Path $dst | Out-Null
if($it){ $tmp=$src+'.dang-chuyen'; try { Rename-Item -LiteralPath $src -NewName (Split-Path $tmp -Leaf) -ErrorAction Stop } catch { "khong doi ten duoc (dang bi khoa?), bo qua: $($_.Exception.Message)"; return } }
try { New-Item -ItemType Junction -Path $src -Target $dst -ErrorAction Stop | Out-Null } catch { if($tmp){ Rename-Item -LiteralPath $tmp -NewName (Split-Path $src -Leaf) }; "tao junction loi, da tra lai: $($_.Exception.Message)"; return }
if($tmp){ robocopy $tmp $dst /E /MOVE /R:1 /W:1 /NFL /NDL /NJH /NJS /NP | Out-Null; $left=@(Get-ChildItem -LiteralPath $tmp -Recurse -Force -File).Count; if($left -eq 0){ Remove-Item -LiteralPath $tmp -Recurse -Force } ; "da chuyen $src -> $dst (con sot $left file)" } else { "da tao junction $src -> $dst" }`;
async function enforceRelocate(list) {
  for (const x of (Array.isArray(list) ? list : []).slice(0, 5)) {
    if (!x || typeof x.path !== "string" || !/^[\w .\\-]+$/.test(x.path) || x.path.includes("..") || typeof x.to !== "string" || !/^[D-Z]:\\[\w .\\-]+$/i.test(x.to) || x.to.includes("..")) continue;
    const mark = path.join(__dirname, "relocate-" + x.path.replace(/[^\w]+/g, "_") + ".done");
    if (fs.existsSync(mark)) continue;
    fs.writeFileSync(mark, new Date().toISOString());
    const ps = "$rel='" + x.path.replace(/'/g, "''") + "'; $dst='" + x.to.replace(/'/g, "''") + "';";
    const o = (await run("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", "[Console]::OutputEncoding=[Text.Encoding]::UTF8;" + ps + RELOCATE_PS], 3600000)).trim();
    enfLog("chuyển thư mục: " + (o || "không có kết quả").replace(/\r?\n/g, " | "));
    BIG.at = 0; sampleDisk();
  }
}
// Mở app MỘT LẦN theo lệnh PC 1 (enforce.<máy>.launch = [{tag, exe, args?}]): exe là đường dẫn .exe tuyệt đối (cho phép * ở tên thư mục).
async function enforceLaunch(list) {
  for (const x of (Array.isArray(list) ? list : []).slice(0, 5)) {
    if (!x || !/^[\w-]{1,40}$/.test(String(x.tag)) || typeof x.exe !== "string" || !/^[A-Z]:\\[\w .\\()*-]+\.exe$/i.test(x.exe) || x.exe.includes("..")) continue;
    const mark = path.join(__dirname, "launch-" + x.tag + ".done");
    if (fs.existsSync(mark)) continue;
    fs.writeFileSync(mark, new Date().toISOString());
    const args = Array.isArray(x.args) ? x.args.filter(a => typeof a === "string" && /^[\w .:=\/-]{1,80}$/.test(a)).slice(0, 8) : [];
    const q = v => "'" + String(v).replace(/'/g, "''") + "'";
    const o = (await run("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", "[Console]::OutputEncoding=[Text.Encoding]::UTF8;$ErrorActionPreference='SilentlyContinue';" +
      "$e=Get-ChildItem -Path " + q(x.exe) + " -File | Select-Object -First 1; if(-not $e){ 'khong thay ' + " + q(x.exe) + "; return };" +
      "$a=@(" + args.map(q).join(",") + "); if($a.Count){ Start-Process -FilePath $e.FullName -WorkingDirectory $e.DirectoryName -ArgumentList $a } else { Start-Process -FilePath $e.FullName -WorkingDirectory $e.DirectoryName }; 'da mo ' + $e.FullName"], 60000)).trim();
    enfLog(`mở app [${x.tag}]: ${o || "không có kết quả"}`);
  }
}
async function enforcePrune(list) {
  const ok = (Array.isArray(list) ? list : []).filter(x => x && typeof x.path === "string" && /^[\w .\\-]+$/.test(x.path) && !x.path.includes("..") && +x.days >= 3).slice(0, 10);
  if (!ok.length) return;
  const mark = path.join(__dirname, "prune.last");
  try { if (Date.now() - fs.statSync(mark).mtimeMs < 24 * 3600000) return; } catch (e) {}
  fs.writeFileSync(mark, new Date().toISOString());
  const ps = "$prune=@();" + ok.map(x => "$prune+=,@('" + x.path.replace(/'/g, "''") + "'," + Math.floor(+x.days) + "," + (x.allUsers === true ? "$true" : "$false") + ",'" + (typeof x.match === "string" && /^[\w .\\*-]{1,80}$/.test(x.match) ? x.match : "*") + "');").join("");
  const o = (await run("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", "[Console]::OutputEncoding=[Text.Encoding]::UTF8;" + ps + PRUNE_PS], 1800000)).trim();
  enfLog("tỉa định kỳ: " + (o || "không có kết quả").replace(/\r?\n/g, " | "));
  BIG.at = 0; sampleDisk();
}
const startedAt = {};
const enforcedAt = {};
// ===== Sari Chat (mini app chat ra lệnh/sửa tool, bảo mật) — lệnh "sariChat": true trong enforce =====
// Tải bản mới nhất từ sari-ops/sari-chat về %USERPROFILE%\SariChat, tạo PIN riêng trên máy (lần đầu),
// tạo biểu tượng Desktop + Startup, bật server (127.0.0.1:8790). Không mở thêm cổng mạng.
const SC_RAW = "https://raw.githubusercontent.com/MrLam123456/sari-ops/main/sari-chat/";
const SC_FILES = ["server.mjs", "make-config.cjs", "Sari Chat.vbs", "package.json", "public/index.html", "make-links.ps1"];
let scAt = 0;
// Kiểm tra Sari Chat cho tài khoản nhân viên: server chạy chưa, C:\Sari Chat, phiên đăng nhập + cửa sổ Edge từng tài khoản, 10 lần đăng nhập Sari Chat gần nhất (chỉ giờ/phòng/tên, không có nội dung)
const SC_CHECK_PS = String.raw`
$l = (netstat -ano | Select-String '127.0.0.1:8790\s+\S+\s+LISTENING') -ne $null
'May chu Sari Chat: ' + $(if ($l) { 'DANG CHAY' } else { 'KHONG CHAY' })
'C:\Sari Chat: ' + $(if (Test-Path 'C:\Sari Chat') { ((Get-ChildItem 'C:\Sari Chat' -Filter *.lnk).BaseName -join ', ') } else { 'CHUA CO' })
$adm = @(Get-LocalGroupMember -SID S-1-5-32-544 | % { ($_.Name -split '\\')[-1] })
$ses = @{}; quser 2>$null | Select-Object -Skip 1 | % { $p = ($_.Trim() -replace '^>','') -split '\s{2,}'; if ($p.Count -ge 4) { $id = ($p | ? { $_ -match '^\d+$' } | Select-Object -First 1); $ses[$p[0].ToLower()] = @($id, ($p | ? { $_ -match '^(Active|Disc)$' } | Select-Object -First 1)) } }
$edge = Get-CimInstance Win32_Process -Filter "Name='msedge.exe'" | Group-Object SessionId -AsHashTable -AsString
foreach ($u in Get-LocalUser | ? Enabled) {
  if ($adm -contains $u.Name) { continue }
  $prof = Test-Path (Join-Path 'C:\Users' $u.Name)
  $s = $ses[$u.Name.ToLower()]
  $e = if ($s -and $edge -and $edge[[string]$s[0]]) { $edge[[string]$s[0]].Count } else { 0 }
  'Nhan vien ' + $u.Name + ': ' + $(if (-not $prof) { 'CHUA DANG NHAP LAN NAO' } elseif (-not $s) { 'da tung dang nhap, hien khong mo phien' } else { 'phien ' + $s[1] + ', Edge ' + $e + ' tien trinh' })
}
$lg = Join-Path $env:USERPROFILE 'SariChat\logs'
'Dang nhap Sari Chat gan day:'
if (Test-Path $lg) { Get-ChildItem $lg -Filter *.jsonl | Sort-Object Name | Select-Object -Last 3 | % { Get-Content $_.FullName -Encoding UTF8 } | ? { $_ -match '"event"' } | Select-Object -Last 10 | % { $o = $_ | ConvertFrom-Json; '  ' + ([datetime]$o.t).ToLocalTime().ToString('dd/MM HH:mm') + ' ' + $o.room + ' - ' + $o.staff + ' - ' + $o.event } } else { '  (chua co nhat ky)' }
`;
async function enforceSariChat() {
  if (Date.now() - scAt < 30 * 60000) return;
  scAt = Date.now();
  const dir = path.join(require("os").homedir(), "SariChat");
  fs.mkdirSync(path.join(dir, "public"), { recursive: true });
  let changed = false;
  for (const f of SC_FILES) {
    const txt = await httpsText(SC_RAW + encodeURI(f) + "?t=" + Date.now());
    if (!txt || txt.length < 20) { enfLog("Sari Chat: không tải được " + f); return; }
    const dst = path.join(dir, f);
    let cur = null; try { cur = fs.readFileSync(dst, "utf8"); } catch (e) {}
    if (cur !== txt) { fs.writeFileSync(dst, txt, "utf8"); changed = true; }
  }
  fs.writeFileSync(path.join(dir, "node-path.txt"), process.execPath, "utf8");
  let firstInstall = false;
  if (!fs.existsSync(path.join(dir, "config.json"))) {
    firstInstall = true;
    await new Promise(r => execFile(process.execPath, [path.join(dir, "make-config.cjs")], { cwd: dir, windowsHide: true }, (e, o) => { enfLog("Sari Chat: tạo phòng + PIN " + (e ? "LỖI " + e.message : String(o).trim())); r(); }));
  }
  const vbs = path.join(dir, "Sari Chat.vbs");
  await ps("$ws=New-Object -ComObject WScript.Shell; $d=[Environment]::GetFolderPath('Desktop'); $st=[Environment]::GetFolderPath('Startup');" +
    "$s=$ws.CreateShortcut((Join-Path $d 'Sari Chat.lnk')); $s.TargetPath='wscript.exe'; $s.Arguments='\"" + vbs + "\"'; $s.WorkingDirectory='" + dir + "'; $s.IconLocation=\"$env:SystemRoot\System32\shell32.dll,160\"; $s.Save();" +
    "$t=$ws.CreateShortcut((Join-Path $st 'Sari Chat.lnk')); $t.TargetPath='wscript.exe'; $t.Arguments='\"" + vbs + "\" nobrowser'; $t.WorkingDirectory='" + dir + "'; $t.Save()");
  // Thư mục chung C:\Sari Chat cho tài khoản nhân viên (lối tắt từng phòng + file CAI DAT)
  const lk = (await run("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", path.join(dir, "make-links.ps1")])).trim();
  if (changed || firstInstall) enfLog("Sari Chat: " + (lk || "không tạo được C:\\Sari Chat"));
  const listening = /LISTENING/.test(await run("cmd.exe", ["/c", "netstat -ano | findstr 127.0.0.1:8790"]) || "");
  if (changed && listening) { // bản mới → tắt server cũ để bật lại
    await ps("Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | ? { $_.CommandLine -match 'server\.mjs' -and $_.CommandLine -notmatch 'ops-server' } | % { Stop-Process -Id $_.ProcessId -Force }");
  }
  if (changed || !listening) {
    require("child_process").spawn("wscript.exe", firstInstall ? [vbs] : [vbs, "nobrowser"], { cwd: dir, detached: true, stdio: "ignore", windowsHide: true }).unref(); // cài lần đầu: mở luôn cửa sổ
    enfLog("Sari Chat: " + (changed ? "đã cập nhật bản mới và " : "") + "bật server 127.0.0.1:8790");
  }
}
async function enforce(cfg) {
  const me = require("os").hostname().toLowerCase();
  const rule = Object.entries(cfg.enforce || {}).find(([k]) => k.toLowerCase() === me);
  const stop = rule && rule[1] && Array.isArray(rule[1].stop) ? rule[1].stop : [];
  for (const id of stop) {
    const t = cfg.tools.find(x => x.id === id); if (!t || !t.match) continue;
    const re = new RegExp(t.match, "i"), ex = t.exclude ? new RegExp(t.exclude, "i") : null;
    const pids = procs.filter(x => re.test(x.CommandLine) && !(ex && ex.test(x.CommandLine)) && !/ops-server\.js/.test(x.CommandLine)).map(x => String(x.ProcessId));
    if (!enforcedAt[id] || Date.now() - enforcedAt[id] > 30 * 60000) { // tắt tự khởi động: lần đầu + 30 phút/lần
      enforcedAt[id] = Date.now();
      const o = (await ps("$re='" + t.match.replace(/'/g, "''") + "';" + STARTUP_OFF_PS)).trim();
      if (o) enfLog(`[${id}] tắt tự khởi động: ${o}`);
    }
    if (pids.length) {
      await run("taskkill", ["/F", "/T", ...pids.flatMap(p => ["/PID", p])]);
      enfLog(`[${id}] đã tắt ${pids.length} tiến trình theo lệnh PC 1 (${t.name})`);
    }
  }
  if (rule && rule[1] && typeof rule[1].cleanup === "string") enforceCleanup(rule[1].cleanup, rule[1].cleanupPaths).catch(e => enfLog("lỗi dọn rác: " + e.message));
  // Dọn rác HẰNG TUẦN (enforce.<máy>.cleanupWeekly = true): cùng các mục an toàn ở trên, mỗi tuần 1 lần (mã đợt = năm-tuần)
  if (rule && rule[1] && rule[1].cleanupWeekly === true) {
    const d = new Date(), t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())); t.setUTCDate(t.getUTCDate() + 4 - (t.getUTCDay() || 7));
    const wk = Math.ceil(((t - Date.UTC(t.getUTCFullYear(), 0, 1)) / 86400000 + 1) / 7);
    enforceCleanup("tuan-" + t.getUTCFullYear() + "-" + String(wk).padStart(2, "0")).catch(e => enfLog("lỗi dọn rác tuần: " + e.message));
  }
  if (rule && rule[1] && rule[1].sariChat === true) enforceSariChat().catch(e => enfLog("lỗi Sari Chat: " + e.message));
  if (rule && rule[1] && Array.isArray(rule[1].launch)) enforceLaunch(rule[1].launch).catch(e => enfLog("lỗi mở app: " + e.message));
  if (rule && rule[1] && Array.isArray(rule[1].relocate)) enforceRelocate(rule[1].relocate).catch(e => enfLog("lỗi chuyển thư mục: " + e.message));
  if (rule && rule[1] && Array.isArray(rule[1].prune)) enforcePrune(rule[1].prune).catch(e => enfLog("lỗi tỉa: " + e.message));
  if (rule && rule[1] && Array.isArray(rule[1].install)) await enforceInstall(cfg, rule[1].install).catch(e => enfLog("lỗi cài đặt: " + e.message));
  const start = rule && rule[1] && Array.isArray(rule[1].start) ? rule[1].start : [];
  for (const id of start) { // bật lại tool (lệnh PC 1): mở app nếu chưa chạy, tối đa 30 phút/lần
    const t = cfg.tools.find(x => x.id === id); if (!t || !t.match) continue;
    const re = new RegExp(t.match, "i");
    if (procs.some(x => re.test(x.CommandLine) && !/ops-server\.js/.test(x.CommandLine))) continue;
    try { const lp = Number(fs.readFileSync(path.join(__dirname, "inbox", id + ".installing"), "utf8")); if (lp > 0) { process.kill(lp, 0); continue; } } catch (e) {} // đang cài thì không bật app (trình cài tự mở lại)
    if (Date.now() - (installAt[id] || 0) < 3 * 60000) continue; // vừa gọi cài, danh sách tiến trình còn cũ
    if (startedAt[id] && Date.now() - startedAt[id] < 30 * 60000) continue;
    startedAt[id] = Date.now();
    const q = v => "'" + String(v || "").replace(/'/g, "''") + "'";
    if (t.uipath) {
      const o = (await run("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", "[Console]::OutputEncoding=[Text.Encoding]::UTF8;$proc=" + q(t.uipath.process) + ";" + UIPATH_START_PS], 120000)).trim();
      enfLog(`[${id}] bật lại UiPath (${t.name}): ${o || "không có kết quả"}`);
      continue;
    }
    const name = (t.app || t.match).split("|")[0].replace(/\\/g, "");
    const dir = t.path ? t.path.replace(/%([^%]+)%/g, (_, k) => process.env[k] || "") : "";
    const o = (await ps("$re=" + q(t.match) + ";$name=" + q(name) + ";$dir=" + q(dir) + ";" + STARTUP_ON_PS)).trim();
    enfLog(`[${id}] bật lại theo lệnh PC 1 (${t.name}): ${o}`);
  }
}
// ===== Cài bản mới từ xa (enforce.install): file cài gửi qua Taildrop, kiểm SHA256, cài khi bản trên máy thấp hơn =====
const installAt = {};
const verLt = (a, b) => { const x = String(a).split(".").map(Number), y = String(b).split(".").map(Number); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) < (y[i] || 0); } return false; };
async function enforceInstall(cfg, items) {
  for (const it of items) {
    const t = cfg.tools.find(x => x.id === it.id); if (!t || !it.version || !it.file || !/^[0-9a-f]{64}$/i.test(it.sha256 || "")) continue;
    if (installAt[it.id] && Date.now() - installAt[it.id] < 30 * 60000) continue;
    const dir = (t.path || "").replace(/%([^%]+)%/g, (_, k) => process.env[k] || "");
    const q = v => "'" + String(v).replace(/'/g, "''") + "'";
    const cur = (await ps("$e=Get-ChildItem " + q(dir) + " -Filter *.exe -EA SilentlyContinue | Where-Object { $_.Name -notmatch '(?i)unins|uninstall|elevate' } | Select-Object -First 1; if($e){ $e.VersionInfo.FileVersion }")).trim();
    if (cur && !verLt(cur, it.version)) { if (installAt[it.id] !== -1) enfLog(`[${it.id}] cài đặt: máy đã có bản ${cur} (>= ${it.version})`); installAt[it.id] = -1; continue; }
    installAt[it.id] = Date.now();
    const inbox = path.join(__dirname, "inbox"); fs.mkdirSync(inbox, { recursive: true });
    const file = path.join(inbox, path.basename(it.file));
    if (!fs.existsSync(file)) await run("C:\\Program Files\\Tailscale\\tailscale.exe", ["file", "get", "--conflict=overwrite", inbox]);
    if (!fs.existsSync(file)) { // Tailscale trên Windows hay tự lưu file nhận vào Downloads của user → tìm ở đó (SHA256 vẫn kiểm bên dưới)
      try { for (const u of fs.readdirSync("C:\\Users")) { const c = path.join("C:\\Users", u, "Downloads", path.basename(it.file)); if (fs.existsSync(c)) { fs.copyFileSync(c, file); enfLog(`[${it.id}] cài đặt: lấy file từ ${c}`); break; } } } catch (e) {}
    }
    if (!fs.existsSync(file)) { enfLog(`[${it.id}] cài đặt: đang chờ file ${it.file} gửi qua Tailscale (bản hiện tại: ${cur || "chưa cài"})`); installAt[it.id] = Date.now() - 25 * 60000; continue; }
    const h = require("crypto").createHash("sha256").update(fs.readFileSync(file)).digest("hex");
    if (h.toLowerCase() !== it.sha256.toLowerCase()) { enfLog(`[${it.id}] cài đặt: SHA256 KHÔNG khớp, đã xoá file ${it.file}`); try { fs.unlinkSync(file); } catch (e) {} continue; }
    const exe = (await ps("$e=Get-ChildItem " + q(dir) + " -Filter *.exe -EA SilentlyContinue | Where-Object { $_.Name -notmatch '(?i)unins|uninstall|elevate' } | Select-Object -First 1; if($e){ $e.FullName }")).trim();
    const lock = path.join(inbox, it.id + ".installing");
    try { const lp = Number(fs.readFileSync(lock, "utf8")); if (lp > 0) { process.kill(lp, 0); enfLog(`[${it.id}] cài đặt: lần cài trước (pid ${lp}) còn đang chờ (có thể chờ bấm Yes UAC), không mở thêm`); continue; } } catch (e) {} // pid đã chết → cài lại
    // script .ps1 riêng, ghi nhật ký từng bước (biết kẹt ở đâu); xong thì xoá khoá
    const L = m => "Add-Content -LiteralPath " + q(ENF_LOG) + " -Encoding utf8 -Value ((Get-Date).ToUniversalTime().ToString('o') + ' [" + it.id + "] cài đặt: ' + " + m + ")";
    const ps1 = [
      "$ErrorActionPreference='Continue'",
      "try {",
      "  $ps = @(Get-Process | Where-Object { $_.Path -and $_.Path -like " + q(dir + "\\*") + " })",
      "  " + L("'bắt đầu, tắt ' + $ps.Count + ' tiến trình app'"),
      "  foreach($x in $ps){ try { Stop-Process -Id $x.Id -Force -ErrorAction Stop } catch { " + L("'không tắt được pid ' + $x.Id + ': ' + $_.Exception.Message") + " } }",
      "  Start-Sleep 2",
      "  " + L("'mở trình cài (chờ bấm Yes UAC)'"),
      "  $p = Start-Process -FilePath " + q(file) + " -ArgumentList '/S','/allusers' -Verb RunAs -PassThru -Wait -ErrorAction Stop",
      "  " + L("'cài đặt xong, mã thoát ' + $p.ExitCode"),
      exe ? "  Start-Sleep 3; Get-Process | Where-Object { $_.Path -and $_.Path -like " + q(dir + "\\*") + " } | Stop-Process -Force -EA SilentlyContinue; Start-Sleep 1; Start-Process -FilePath " + q(exe) + "; " + L("'đã mở lại app, bản trên máy: ' + (Get-Item " + q(exe) + ").VersionInfo.FileVersion") : "",
      "} catch { " + L("'LỖI: ' + $_.Exception.Message") + " }",
      "Remove-Item -LiteralPath " + q(lock) + " -Force -ErrorAction SilentlyContinue",
    ].join("\r\n");
    const ps1File = path.join(inbox, "install-" + it.id + ".ps1");
    fs.writeFileSync(ps1File, "﻿" + ps1, "utf8");
    // KHÔNG spawn detached (PowerShell 5.1 không có console sẽ thoát ngay, không chạy gì) và không spawn con thường
    // (Node gom con vào job, ops-server tự khởi động lại là giết theo) → dùng Start-Process để script tách hẳn ra
    const errFile = path.join(inbox, "install-" + it.id + ".err.txt");
    const pid = (await ps("$p=Start-Process -FilePath powershell.exe -WindowStyle Hidden -PassThru -RedirectStandardError " + q(errFile) +
      " -ArgumentList '-NoProfile','-ExecutionPolicy','Bypass','-File'," + q('"' + ps1File + '"') + "; $p.Id")).trim();
    if (!/^\d+$/.test(pid)) { enfLog(`[${it.id}] cài đặt: không mở được PowerShell cài đặt`); continue; }
    fs.writeFileSync(lock, pid);
    enfLog(`[${it.id}] cài đặt: SHA256 khớp, đang cài ${it.file} (${cur || "chưa cài"} → ${it.version}) — Windows sẽ hỏi quyền Admin (UAC), cần bấm Yes trên máy`);
  }
}
// ===== Tự cập nhật ops-server.js từ GitHub (chỉ máy phụ có profile.txt; PC 1 sửa tay) =====
const RAW_SRV = "https://raw.githubusercontent.com/MrLam123456/sari-ops/main/ops-server.js";
let lastSelfUpd = Date.now() - 25 * 60000; // lần đầu sau ~5 phút
async function selfUpdate() {
  if (!fs.existsSync(path.join(__dirname, "profile.txt")) || Date.now() - lastSelfUpd < 30 * 60000) return;
  lastSelfUpd = Date.now();
  const txt = await httpsText(RAW_SRV + "?t=" + Date.now());
  if (!txt || txt.length < 5000 || !txt.includes("Phòng Vận hành") || txt === fs.readFileSync(__filename, "utf8")) return;
  const tmp = __filename.replace(/\.js$/, "") + ".new.js"; fs.writeFileSync(tmp, txt, "utf8"); // node --check cần đuôi .js
  const ok = await new Promise(r => execFile(process.execPath, ["--check", tmp], { windowsHide: true }, e => r(!e)));
  if (!ok) { enfLog("tự cập nhật: bản mới lỗi cú pháp, giữ bản cũ"); try { fs.unlinkSync(tmp); } catch (e) {} return; }
  fs.copyFileSync(__filename, __filename + ".bak"); fs.renameSync(tmp, __filename);
  enfLog("tự cập nhật: đã thay bản mới, khởi động lại");
  require("child_process").spawn(process.execPath, [__filename, ...process.argv.slice(2)], { cwd: __dirname, detached: true, stdio: "ignore", windowsHide: true }).unref();
  setTimeout(() => process.exit(0), 300);
}
async function scan() {
  syncProfile().catch(() => {});
  const cfg = loadCfg();
  await Promise.all([scanProcs(), scanTasks(cfg), scanGit(cfg), scanPeers(cfg)]);
  lastScan = Date.now();
  enforce(cfg).catch(e => enfLog("lỗi enforce: " + e.message));
  scanGh(cfg).catch(() => {});
  selfUpdate().catch(e => enfLog("lỗi tự cập nhật: " + e.message));
}

function newestIn(dir, pattern) {
  try {
    const re = new RegExp(pattern || ".", "i");
    return fs.readdirSync(dir).filter(f => re.test(f)).map(f => path.join(dir, f))
      .map(f => ({ f, m: fs.statSync(f).mtimeMs })).sort((a, b) => b.m - a.m)[0]?.f || null;
  } catch (e) { return null; }
}
function readLog(t) {
  if (!t.log) return null;
  const file = typeof t.log === "string" ? env(t.log) : newestIn(env(t.log.dir), t.log.pattern);
  if (!file || !fs.existsSync(file)) return null;
  try {
    const st = fs.statSync(file), size = st.size, n = Math.min(size, 24000);
    const fd = fs.openSync(file, "r"), buf = Buffer.alloc(n);
    fs.readSync(fd, buf, 0, n, t.logPick === "head" ? 0 : size - n); fs.closeSync(fd);
    const lines = buf.toString("utf8").replace(/\x1b\[[0-9;]*m/g, "").split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    const tail = t.logPick === "head" ? lines.slice(0, 20) : lines.slice(-20);
    const last = t.logPick === "head" ? (lines[1] || lines[0] || "") : (lines[lines.length - 1] || "");
    return { file, mtime: st.mtimeMs, last: last.slice(0, 300), tail };
  } catch (e) { return null; }
}
const ago = ms => { const m = Math.round(ms / 60000); return m < 60 ? m + " phút" : m < 1440 ? Math.round(m / 60) + " giờ" : Math.round(m / 1440) + " ngày"; };

function status(t) {
  const p = env(t.path), exists = !p || fs.existsSync(p);
  let mine = [];
  if (t.match) {
    const re = new RegExp(t.match, "i"), ex = t.exclude ? new RegExp(t.exclude, "i") : null;
    mine = procs.filter(x => re.test(x.CommandLine) && !(ex && ex.test(x.CommandLine)) && !/ops-server\.js/.test(x.CommandLine));
  }
  const task = t.task ? tasks[t.task] || null : null;
  const running = mine.length > 0 || (task && task.state === "Running");
  const log = readLog(t), age = log ? Date.now() - log.mtime : null;
  // Tool chạy theo đợt (Task Scheduler gọi lại vài phút một lần): giữa 2 đợt không thấy tiến trình,
  // nhưng log vừa ghi gần đây thì vẫn coi là đang làm việc.
  const freshLog = !running && exists && t.kind === "service" && age != null && age <= (t.staleMin || 15) * 60000;
  let state, label;
  if (t.kind === "cloud") { state = "cloud"; label = "Chạy trên Google, máy không theo dõi được"; }
  else if (running || freshLog) {
    const err = !t.noErr && log && /error|traceback|exception|fatal|lỗi/i.test(log.last) && !(t.ignore && new RegExp(t.ignore, "i").test(log.last));
    if (err) { state = "warn"; label = "Đang chạy, vừa báo lỗi"; }
    else if (t.staleMin && age != null && age > t.staleMin * 60000) { state = "idle"; label = "Đang chạy, im lặng " + ago(age); }
    else { state = "ok"; label = freshLog ? "Đang làm việc (chạy theo đợt, log " + ago(age) + " trước)" : "Đang làm việc"; }
  } else if (!exists) { state = "absent"; label = "Chưa cài trên máy này"; }
  else if (t.kind === "service") { state = "down"; label = "Đã dừng"; }
  else { state = "off"; label = "Nghỉ, chạy khi cần"; }
  if (loadCfg().onlyRunning && !running && !freshLog && t.kind !== "cloud") { state = "absent"; label = "Không chạy trên máy này"; }
  const starts = mine.map(x => x.Start).filter(Boolean).sort();
  return {
    host: HOST(), hw: HW, id: t.id, name: t.name, role: t.role, page: t.page, repo: t.repo, kind: t.kind, start: t.start, path: p,
    state, label, running,
    activity: log ? log.last : running ? "Đang chạy (tool không ghi log)" : t.kind === "cloud" ? "Xem lịch chạy trong Apps Script" : !exists ? "Không thấy bản cài ở " + p : "—",
    since: starts[0] || null, pids: mine.map(x => x.ProcessId).slice(0, 8),
    log: log ? { file: log.file, mtime: new Date(log.mtime).toISOString(), tail: log.tail } : null,
    task, git: git[t.id] || null, gh: gh[t.id] && !gh[t.id].error ? gh[t.id] : null
  };
}

// Tên PC: ưu tiên theo tên Windows (hw.pc) để cài lại máy không lẫn tên; sau đó theo tên máy tự báo.
function aliasOf(cfg, d) {
  const al = cfg.alias || {}, keys = Object.keys(al), pick = v => { const k = v && keys.find(x => x.toLowerCase() === String(v).toLowerCase()); return k ? al[k] : null; };
  return pick(d.hw && d.hw.pc) || pick(d.host);
}
const allowed = ip => { ip = String(ip || "").replace(/^::ffff:/, ""); if (ip === "127.0.0.1" || ip === "::1") return true;
  const m = ip.match(/^100\.(\d+)\./); if (m && +m[1] >= 64 && +m[1] <= 127) return true; // Tailscale 100.64.0.0/10
  return /^fd7a:115c:a1e0:/i.test(ip); };
const server = http.createServer((req, res) => {
  if (!allowed(req.socket.remoteAddress)) { res.writeHead(403); return res.end(); }
  const url = req.url.split("?")[0];
  if (FB && FB.handle(req, res, url)) return;
  res.setHeader("Access-Control-Allow-Origin", "*");
  if (url === "/status") {
    const cfg = loadCfg();
    const localOnly = /[?&]local=1/.test(req.url);
    let tools = cfg.tools.map(status);
    const peers = [], hwOf = d => { const n = (cfg.hwNote || {})[d.name]; return d.hw ? (n && n.label ? { ...d.hw, label: n.label } : d.hw) : (n && n.cpu ? n : null); };
    if (!localOnly) for (const d of Object.values(peerData)) {
      peers.push({ name: d.name, url: d.url, ok: d.ok, hw: hwOf(d), load: d.ok ? d.load || null : null });
      for (const pt of d.tools) {
        if (pt.state === "absent") continue;
        const i = tools.findIndex(t => t.id === pt.id);
        if (i >= 0) pt.name = tools[i].name; // tên do PC chính đặt, không chờ PC kia tải profile mới
        const remote = d.ok ? { ...pt, host: d.name, hw: hwOf(d) || pt.hw || null, gh: (i >= 0 && tools[i].gh) || pt.gh }
          : { ...pt, host: d.name, hw: hwOf(d) || pt.hw || null, state: "unknown", label: "Mất kết nối " + d.name, activity: "Máy theo dõi trên " + d.name + " không trả lời (PC tắt, mất mạng hoặc Tailscale chưa đăng nhập)", log: null };
        if (i < 0) tools.push(remote);
        else if (["absent", "off", "down", "unknown"].includes(tools[i].state) && (tools[i].state === "absent" || remote.state === "ok" || remote.state === "warn" || remote.state === "idle")) tools[i] = remote;
      }
    }
    const body = { at: new Date().toISOString(), scannedAt: lastScan ? new Date(lastScan).toISOString() : null, host: HOST(), hw: HW, load: LOAD, pageAt: (() => { try { return fs.statSync(PAGE).mtimeMs; } catch (e) { return null; } })(), gh: ghOk, peers, error: cfg.error || null, tools };
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
    return res.end(JSON.stringify(body));
  }
  if (url === "/sarichat-pins") { // CHỈ PC 1 (Tailscale 100.91.151.104) đọc được file PIN Sari Chat của máy này
    const ip = String(req.socket.remoteAddress || "").replace(/^::ffff:/, "");
    if (ip !== "100.91.151.104") { res.writeHead(403); return res.end("chi PC 1"); }
    let t = ""; try { t = fs.readFileSync(path.join(require("os").homedir(), "SariChat", "PIN-nhan-vien.txt"), "utf8"); } catch (e) { t = "(chưa có Sari Chat)"; }
    res.writeHead(200, { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" }); return res.end(t);
  }
  if (url === "/accounts") { // CHỈ PC 1: tài khoản Windows của máy (tên, có mật khẩu chưa, có quyền admin không) — không đọc mật khẩu
    const ip = String(req.socket.remoteAddress || "").replace(/^::ffff:/, "");
    if (ip !== "100.91.151.104") { res.writeHead(403); return res.end("chi PC 1"); }
    ps("$a=@(Get-LocalGroupMember -SID S-1-5-32-544 | % { ($_.Name -split '\\\\')[-1] }); Get-LocalUser | ? Enabled | % { $_.Name + ' | mat khau: ' + $(if ($_.PasswordLastSet) { 'CO (' + $_.PasswordLastSet.ToString('dd/MM HH:mm') + ')' } else { 'CHUA CO' }) + ' | ' + $(if ($a -contains $_.Name) { 'ADMIN' } else { 'thuong' }) + ' | ' + $_.PrincipalSource }")
      .then(o => { res.writeHead(200, { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" }); res.end(o.trim() || "(không đọc được)"); });
    return;
  }
  if (url === "/update-now") { // CHỈ PC 1: tải bản ops-server mới nhất từ GitHub ngay (không chờ 30 phút), chạy lại lệnh enforce
    const ip = String(req.socket.remoteAddress || "").replace(/^::ffff:/, "");
    if (ip !== "100.91.151.104") { res.writeHead(403); return res.end("chi PC 1"); }
    lastSelfUpd = 0; scAt = 0;
    syncProfile().catch(() => {}).then(() => selfUpdate()).catch(e => enfLog("lỗi tự cập nhật: " + e.message));
    res.writeHead(200, { "content-type": "text/plain; charset=utf-8" }); return res.end("dang kiem tra ban moi");
  }
  if (url === "/sarichat-check") { // CHỈ PC 1: tài khoản nhân viên đã dùng được Sari Chat chưa (không đọc nội dung chat)
    const ip = String(req.socket.remoteAddress || "").replace(/^::ffff:/, "");
    if (ip !== "100.91.151.104") { res.writeHead(403); return res.end("chi PC 1"); }
    ps(SC_CHECK_PS).then(o => { res.writeHead(200, { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" }); res.end(o.trim() || "(không đọc được)"); });
    return;
  }
  if (url === "/enforcelog") { // 40 dòng cuối nhật ký enforce/cài đặt/tự cập nhật (chỉ mạng Tailscale/nội bộ)
    let t = ""; try { t = fs.readFileSync(ENF_LOG, "utf8").split(/\r?\n/).filter(Boolean).slice(-40).join("\n"); } catch (e) {}
    res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" });
    return res.end(t);
  }
  if (url === "/bigdirs") { // CHỈ ĐỌC: dung lượng các thư mục hay phình to trên ổ C (không xóa gì). Đo lại tối đa 10 phút/lần.
    if (!BIG.busy && (!BIG.at || Date.now() - BIG.at > 10 * 60000)) sampleBig();
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
    return res.end(JSON.stringify({ host: HOST(), busy: BIG.busy, at: BIG.at ? new Date(BIG.at).toISOString() : null, dirs: BIG.dirs }));
  }
  if (url === "/apps") { // CHỈ ĐỌC: phần mềm đã cài (Uninstall HKCU/HKLM của mọi user đang nạp) + lối tắt Desktop/Start Menu
    const cmd = "$k='HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*','HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*','HKLM:\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*';"
      + "Get-ChildItem Registry::HKEY_USERS -EA 0 | ForEach-Object { $k += 'Registry::'+$_.Name+'\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*' };"
      + "$a=@(Get-ItemProperty $k -EA 0 | Where-Object DisplayName | ForEach-Object { [pscustomobject]@{n=$_.DisplayName;v=$_.DisplayVersion;p=$_.Publisher;d=$_.InstallLocation} });"
      + "$l=@(Get-ChildItem 'C:\\Users\\*\\Desktop','C:\\Users\\Public\\Desktop','C:\\Users\\*\\AppData\\Roaming\\Microsoft\\Windows\\Start Menu\\Programs','C:\\ProgramData\\Microsoft\\Windows\\Start Menu\\Programs' -Recurse -Include *.lnk -EA 0 | ForEach-Object { $_.FullName });"
      + "@{apps=$a;lnk=$l} | ConvertTo-Json -Depth 3 -Compress";
    ps(cmd).then(o => {
      let j = {}; try { j = JSON.parse(o || "{}"); } catch (e) {}
      const seen = {}, apps = asArr(j.apps).filter(a => a && !seen[a.n + a.v] && (seen[a.n + a.v] = 1));
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
      res.end(JSON.stringify({ host: HOST(), apps, lnk: asArr(j.lnk) }));
    });
    return;
  }
  if (url === "/procs") {
    const seen = {};
    for (const x of procs) {
      const exe = x.ExecutablePath || x.Name || "";
      if (/^C:.Windows./i.test(exe) || /ops-server.js/.test(x.CommandLine)) continue;
      const cmd = String(x.CommandLine || "").replace(/((token|key|pass|secret|pwd|cookie)\w*["']?\s*[=:\s]\s*)\S+/gi, "$1***").slice(0, 220);
      const k = exe + "|" + cmd; if (!seen[k]) seen[k] = { name: x.Name, exe, cmd, n: 0 }; seen[k].n++;
    }
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
    return res.end(JSON.stringify({ host: HOST(), procs: Object.values(seen) }));
  }
  if (url === "/" || url === "/index.html") {
    fs.readFile(PAGE, (e, d) => {
      if (e) { res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" }); return res.end("Không thấy file " + PAGE); }
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" }); res.end(d);
    });
    return;
  }
  res.writeHead(404); res.end();
});
let busyTries = 0; // sau khi tự cập nhật, bản cũ có thể chưa nhả cổng kịp -> thử lại vài lần
server.on("error", e => {
  if (e.code === "EADDRINUSE" && ++busyTries <= 10) { setTimeout(() => server.listen(PORT, "0.0.0.0"), 2000); return; }
  console.error(e.code === "EADDRINUSE" ? `Cổng ${PORT} đang bận: có thể máy theo dõi đã chạy rồi.` : e); process.exit(1);
});
scan().then(() => {
  server.listen(PORT, "0.0.0.0", () => console.log(`Phòng Vận hành: http://localhost:${PORT}`));
  setInterval(() => scan().catch(() => {}), SCAN_MS);
});
