// Sari Chat — tạo config.json + PIN cho từng phòng (mỗi tool có trên máy này = 1 phòng).
// Chạy: node make-config.cjs ["Tên máy"]   (chạy lại = đổi toàn bộ PIN)
// PIN ghi vào PIN-nhan-vien.txt cạnh file này — chỉ quản lý giữ.
const fs = require('fs'), crypto = require('crypto'), os = require('os'), path = require('path')
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex')
const H = os.homedir()
const LA = process.env.LOCALAPPDATA || path.join(H, 'AppData', 'Local')
const RA = process.env.APPDATA || path.join(H, 'AppData', 'Roaming')
const PF = process.env.ProgramFiles || 'C:\\Program Files'
const J = (...a) => path.join(...a)
const NAMES = { 'DESKTOP-D4SAD92': 'PC 1 - 892', 'ADMIN-PC': 'PC 2 - 750', 'DESKTOP-ESH4R6B': 'PC 3 - 176', 'DESKTOP-U7GL1F6': 'Laptop - 078' }
const pcName = process.argv[2] || NAMES[os.hostname().toUpperCase()] || os.hostname()
const SRC = 'Có mã nguồn: đọc README/CLAUDE.md trong thư mục để hiểu cấu trúc trước khi sửa.'
const BIN = 'Đây là bản ĐÃ CÀI (không có mã nguồn trên máy): chỉ xem được cấu hình và nhật ký để tìm lỗi, giải thích cho nhân viên; không sửa file chương trình (.exe/.dll/.asar).'

// dirs: các nơi tool có thể nằm (lấy chỗ đầu tiên tồn tại)
const ALL = [
  { id: 'mkt', name: 'MKT · Đăng bài fanpage', dirs: [J(H, 'SariOps', 'fb')],
    about: 'fb-poster: đăng bài tự động lên các fanpage (n = Học online, e = Nhà trọ, vib/bidv/vcb/vtb = 4 trang "Tư vấn <Ngân hàng> Hà Nội", hotline 0829536666). config.json: bật/tắt và gán trang; queue.json: hàng chờ; gen/: script tạo nội dung và ảnh (bankposts.py); img/: ảnh bài đăng.',
    rules: 'Không giả mạo ngân hàng: giữ câu miễn trừ trách nhiệm, không dùng logo ngân hàng, không chép bài/ảnh của trang khác.' },
  { id: 'tool9', name: 'Tool 9 · Lớp học 1-1 Zalo + Meet', dirs: [J(H, '9-ZaloMeetTG')], addDirs: [J(RA, 'zalo-moi-gioi')], bash: ['npm run build', 'npm test'],
    about: 'App Electron: cầu nối nhóm Zalo giáo viên ↔ học sinh, gửi link Meet trước buổi học, bot ghi âm Meet, xin tài liệu trong nhóm tài liệu. Mã nguồn src/main. Nhật ký ở thư mục zalo-moi-gioi: zalo.log, tai-lieu.log, cau-noi.log. Sau khi sửa: npm run build rồi npm test; việc khởi động lại app thì báo nhân viên Vận hành.' },
  { id: 'tool1p', name: 'Tool 1+ · Đẩy phòng Sari lên web', dirs: [J(H, 'RequestDataToWeb')],
    about: 'Python: đồng bộ dữ liệu phòng Sari từ sheet lên web (sari_to_web.py, sari_sync/). Chạy bằng run_forever.bat. ' + SRC },
  { id: 'tool1', name: 'Tool 1 · Cập nhật sheet phòng trống', dirs: [J(H, 'Desktop', 'Thinh-ToolUpdateRoom', 'ToolUpdateRoom')],
    about: 'Tool cập nhật sheet phòng trống (đàm). ' + SRC },
  { id: 'aiagent', name: 'Tool 3 · AI Agent cập nhật phòng', dirs: [J(H, '3-ToolUpdateAIAgent'), J(H, 'Desktop', 'ToolUpdateAIAgent'), J(H, 'Desktop', 'Thinh-AI Agents', 'ToolUpdateAIAgent')],
    about: 'AI Agent đọc tin nhóm Zalo và cập nhật phòng trống lên sheet. Nhật ký trong thư mục log/. ' + SRC },
  { id: 'saripost', name: 'Tool 4 · Sari Post tòa mới', dirs: [J(LA, 'Programs', 'SariAutoPoster')], about: 'Sari Auto Poster: đăng bài tòa nhà mới. ' + BIN },
  { id: 'autofb', name: 'Tool 5 · AutoFB đăng bài + bình luận', dirs: [J(LA, 'Programs', 'AutoFB')], about: 'AutoFB: đăng bài, bình luận, trả lời khách trên Facebook. ' + BIN },
  { id: 'sarisheet', name: 'Tool 2 · SariSheet', dirs: [J(LA, 'Programs', 'SariSheet')], about: 'SariSheet: quét tin nhắn nhóm Zalo, nhận diện phòng trống, cập nhật trạng thái và giá lên Google Sheet. ' + BIN },
  { id: 'live', name: 'Tool 7 · Live phòng trọ AI', dirs: [J(PF, 'Sari Live Assistant')], about: 'Sari Live Assistant: livestream phòng trọ bằng AI. ' + BIN },
  { id: 'fbscan', name: 'Tool 9+ · Quét post FB', dirs: [J(LA, 'Programs', 'FB Group Scanner')], about: 'FB Group Scanner: quét bài đăng nhóm Facebook theo từ khoá (chủ nhà, khách thuê). ' + BIN },
  { id: 'sendzalo', name: 'Tool 10 · Gửi phòng vào nhóm Zalo', dirs: [J(LA, 'Programs', 'SendMessageZalo')], about: 'SendMessageZalo: gửi phòng Sari vào các nhóm Zalo. ' + BIN },
  { id: 'fbpostgroup', name: 'Tool 10+ · Đăng phòng lên nhóm FB', dirs: [J(LA, 'Programs', 'FbPostGroup')], about: 'FbPostGroup: đăng phòng Sari lên các nhóm Facebook. ' + BIN },
  { id: 'zalosender', name: 'Tool 11 · Zalo Auto Sender', dirs: [J(PF, 'Zalo Auto Sender')], about: 'Zalo Auto Sender: trả lời tin nhắn Zalo HR/sale, quét SĐT bài viết, nhắn tin Zalo theo SĐT/UID. ' + BIN },
  { id: 'uipath', name: 'Tool 8 · Booking Zalo (UiPath)', dirs: [J(H, 'Documents', 'UiPath'), J(H, 'Desktop', 'UiPath')], about: 'Dự án UiPath nhắn tin booking tới Zalo. Chỉ MỘT máy được chạy robot booking. ' + SRC },
]
const rooms = []
const lines = []
for (const r of ALL) {
  const cwd = r.dirs.find((d) => { try { return fs.statSync(d).isDirectory() } catch { return false } })
  if (!cwd) continue
  const p = String(crypto.randomInt(100000, 999999))
  const { dirs, ...rest } = r
  rooms.push({ ...rest, cwd, pinHash: sha(p) })
  lines.push(`${r.name}: ${p}`)
}
fs.writeFileSync(path.join(__dirname, 'config.json'), JSON.stringify({ pcName, port: 8790, rooms }, null, 2))
fs.writeFileSync(path.join(__dirname, 'PIN-nhan-vien.txt'),
  `Sari Chat – PIN từng phòng (máy ${pcName}) – chỉ quản lý giữ, đưa đúng PIN phòng cho đúng nhân viên.\n` +
  `Tên nhân viên: nhân viên tự gõ tên mình khi đăng nhập (để ghi nhật ký).\n` + (lines.join('\n') || '(máy này không có tool nào)') + '\n')
console.log('phòng:', rooms.map((r) => r.id).join(', ') || '(không có)')
