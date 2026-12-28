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
const pcName = process.argv.slice(2).find((a) => !a.startsWith('--')) || NAMES[os.hostname().toUpperCase()] || os.hostname()
const SRC = 'Có mã nguồn: đọc README/CLAUDE.md trong thư mục để hiểu cấu trúc trước khi sửa.'
const BIN = 'Đây là bản ĐÃ CÀI (không có mã nguồn trên máy): chỉ xem được cấu hình và nhật ký để tìm lỗi, giải thích cho nhân viên; không sửa file chương trình (.exe/.dll/.asar). Muốn sửa code: báo quản lý dùng phòng (sửa code) của tool này trong Sari Chat trên PC 1.'

// dirs: các nơi tool có thể nằm (lấy chỗ đầu tiên tồn tại)
const ALL = [
  { id: 'mkt', name: 'MKT · Đăng bài fanpage', dirs: [J(H, 'SariOps', 'fb')],
    about: 'fb-poster: đăng bài tự động lên các fanpage (n = Học online, e = Nhà trọ, vib/bidv/vcb/vtb = 4 trang "Tư vấn <Ngân hàng> Hà Nội", hotline 0829536666). config.json: bật/tắt và gán trang; queue.json: hàng chờ; gen/: script tạo nội dung và ảnh (bankposts.py); img/: ảnh bài đăng.',
    rules: 'Không giả mạo ngân hàng: giữ câu miễn trừ trách nhiệm, không dùng logo ngân hàng, không chép bài/ảnh của trang khác.' },
  { id: 'phong3d', name: 'Phòng 3D · Marketing + Vận hành', dirs: [J(H, 'SariMarketing3D')], bash: ['node sao-luu.cjs', 'node hoan-tac.cjs', 'node hoan-tac.cjs:*'],
    about: 'Trang mô phỏng 3D (Three.js) "Phòng Marketing Sari" + "Phòng Vận hành", xem ở http://localhost:8787 (phòng Vận hành: http://localhost:8787/#van-hanh). File DUY NHẤT đang chạy: "Phong Marketing Sari.html" (rất dài ~1350 dòng: dùng Grep tìm đúng chỗ rồi Read từng đoạn, không đọc cả file; index.src.html là bản cũ, không cần sửa). Phòng Marketing: các bàn làm việc (bàn 01–10), màn hình tường cho các fanpage, 4 màn hình page ngân hàng. Phòng Vận hành: mỗi tool là 1 nhân viên/bàn, trạng thái máy PC 1/PC 2/PC 3/Laptop lấy từ /status của máy chủ Vận hành (danh sách tool do quản lý cấu hình, không sửa ở đây). BẮT BUỘC: trước khi sửa chạy node sao-luu.cjs; sửa xong báo nhân viên mở http://localhost:8787 và bấm Ctrl+F5 để xem. Nếu nhân viên muốn quay lại bản trước: node hoan-tac.cjs. Không bịa số liệu/cam kết (số phòng, số giáo viên, giá) ngoài những gì đã có trên trang.',
    rules: 'Giữ nguyên phần kết nối dữ liệu (/status, /fb/...) và các nút đăng bài; chỉ thêm/sửa phần hình 3D, chữ, bố cục khi nhân viên yêu cầu.' },
  { id: 'simplezalo', name: 'Zalo Marketing (Sari Zalo)', dirs: [J(H, 'SariTools', 'sari-zalo')], addDirs: [J(H, 'SariTools', 'simplezalo')],
    bash: ['node zalo.mjs:*', 'node ../simplezalo/szalo.cjs trangthai', 'node ../simplezalo/szalo.cjs tat', 'node ../simplezalo/szalo.cjs xuat'],
    about: 'LUÔN đọc HUONG-DAN.md (trong thư mục làm việc) trước khi làm: bảng đối chiếu câu quản lý nói ↔ lệnh, nguồn danh sách, hạn mức. Sari Zalo: bộ lệnh điều khiển 1 tài khoản Zalo MARKETING (thay thao tác tay trong Simple Zalo). Chạy node zalo.mjs huongdan để xem đủ lệnh: dangnhap (hiện QR — nhân viên mở file C:/Users/Public/Documents/Zalo-QR-dang-nhap.png hoặc nhìn màn hình PC 1 để quét bằng điện thoại của tài khoản marketing), taikhoan, nhom [từ khoá], thanhvien "<nhóm>" (xuất CSV vào xuat/), banbe, timsdt, guinhom, guinhieunhom, nhantin, nhantinds, ketban, tiendo, dung <mã>. Việc gửi nhiều chạy nền, giãn cách và có hạn mức/ngày để tránh bị Zalo khoá. Nhật ký: nhatky.log. Simple Zalo (app ATP, bản cũ): xem trạng thái node ../simplezalo/szalo.cjs trangthai; danh sách thành viên app đã xuất: node ../simplezalo/szalo.cjs xuat rồi đọc ../simplezalo/xuat/.',
    rules: 'TRƯỚC KHI GỬI HÀNG LOẠT (guinhieunhom, nhantinds, ketban): luôn chạy với --thu trước, đọc lại cho nhân viên danh sách + nội dung + thời gian ước tính, và CHỈ chạy thật khi nhân viên trả lời đồng ý. Không gửi nội dung lừa đảo, giả mạo, quấy rối; không vượt hạn mức. Tài khoản đăng nhập phải là tài khoản marketing, KHÔNG phải tài khoản Zalo của Tool 9 (lớp học). Không đọc/đưa ra phiên đăng nhập (file data/zalo-secret-cred.json).' },
  { id: 'tool9', name: 'Tool 9 · Lớp học 1-1 Zalo + Meet', dirs: [J(H, '9-ZaloMeetTG')], addDirs: [J(RA, 'zalo-moi-gioi')], bash: ['npm run build', 'npm test'],
    about: 'App Electron: cầu nối nhóm Zalo giáo viên ↔ học sinh, gửi link Meet trước buổi học, bot ghi âm Meet, xin tài liệu trong nhóm tài liệu. Mã nguồn src/main. Nhật ký ở thư mục zalo-moi-gioi: zalo.log, tai-lieu.log, cau-noi.log. Sau khi sửa: npm run build rồi npm test; việc khởi động lại app thì báo nhân viên Vận hành.' },
  { id: 'tool1p', name: 'Tool 1+ · Đẩy phòng Sari lên web', dirs: [J(H, 'RequestDataToWeb')],
    about: 'Python: đồng bộ dữ liệu phòng Sari từ sheet lên web (sari_to_web.py, sari_sync/). Chạy bằng run_forever.bat. ' + SRC },
  { id: 'tool1', name: 'Tool 1 · Cập nhật sheet phòng trống', dirs: [J(H, 'Desktop', 'Thinh-ToolUpdateRoom', 'ToolUpdateRoom')],
    about: 'Tool cập nhật sheet phòng trống (đàm). ' + SRC },
  { id: 'aiagent', src: true, name: 'Tool 3 · AI Agent cập nhật phòng', dirs: [J(H, 'SariSource', 'aiagent'), J(H, '3-ToolUpdateAIAgent'), J(H, 'Desktop', 'ToolUpdateAIAgent'), J(H, 'Desktop', 'Thinh-AI Agents', 'ToolUpdateAIAgent')],
    about: 'AI Agent đọc tin nhóm Zalo và cập nhật phòng trống lên sheet. Nhật ký trong thư mục log/. ' + SRC },
  { id: 'saripost', src: true, name: 'Tool 4 · Sari Post tòa mới', dirs: [J(H, 'SariSource', 'saripost'), J(LA, 'Programs', 'SariAutoPoster')], about: 'Sari Auto Poster: đăng bài tòa nhà mới. ' + BIN },
  { id: 'autofb', src: true, name: 'Tool 5 · AutoFB đăng bài + bình luận', dirs: [J(H, 'SariSource', 'autofb'), J(LA, 'Programs', 'AutoFB')], about: 'AutoFB: đăng bài, bình luận, trả lời khách trên Facebook. ' + BIN },
  { id: 'sarisheet', src: true, name: 'Tool 2 · SariSheet', dirs: [J(H, 'SariSource', 'sarisheet'), J(LA, 'Programs', 'SariSheet')], about: 'SariSheet: quét tin nhắn nhóm Zalo, nhận diện phòng trống, cập nhật trạng thái và giá lên Google Sheet. ' + BIN },
  { id: 'live', src: true, name: 'Tool 7 · Live phòng trọ AI', dirs: [J(H, 'SariSource', 'live'), J(PF, 'Sari Live Assistant')], about: 'Sari Live Assistant: livestream phòng trọ bằng AI. ' + BIN },
  { id: 'fbscan', src: true, name: 'Tool 9+ · Quét post FB', dirs: [J(H, 'SariSource', 'fbscan'), J(LA, 'Programs', 'FB Group Scanner')], about: 'FB Group Scanner: quét bài đăng nhóm Facebook theo từ khoá (chủ nhà, khách thuê). ' + BIN },
  { id: 'sendzalo', src: true, name: 'Tool 10 · Gửi phòng vào nhóm Zalo', dirs: [J(H, 'SariSource', 'sendzalo'), J(LA, 'Programs', 'SendMessageZalo')], about: 'SendMessageZalo: gửi phòng Sari vào các nhóm Zalo. ' + BIN },
  { id: 'fbpostgroup', src: true, name: 'Tool 10+ · Đăng phòng lên nhóm FB', dirs: [J(H, 'SariSource', 'fbpostgroup'), J(LA, 'Programs', 'FbPostGroup')], about: 'FbPostGroup: đăng phòng Sari lên các nhóm Facebook. ' + BIN },
  { id: 'zalosender', src: true, name: 'Tool 11 · Zalo Auto Sender', dirs: [J(H, 'SariSource', 'zalosender'), J(PF, 'Zalo Auto Sender')], about: 'Zalo Auto Sender: trả lời tin nhắn Zalo HR/sale, quét SĐT bài viết, nhắn tin Zalo theo SĐT/UID. ' + BIN },
  { id: 'uipath', src: true, name: 'Tool 8 · Booking Zalo (UiPath)', dirs: [J(H, 'SariSource', 'uipath'), J(H, 'Documents', 'UiPath'), J(H, 'Desktop', 'UiPath')], about: 'Dự án UiPath nhắn tin booking tới Zalo. Chỉ MỘT máy được chạy robot booking. ' + SRC },
]
// Giữ PIN cũ của phòng đã có (chỉ tạo PIN cho phòng mới). Đổi toàn bộ PIN: node make-config.cjs --doi-pin
const fresh = process.argv.includes('--doi-pin')
let oldCfg = { rooms: [] }, oldPins = {}
try { oldCfg = JSON.parse(fs.readFileSync(path.join(__dirname, 'config.json'), 'utf8')) } catch {}
try { for (const l of fs.readFileSync(path.join(__dirname, 'PIN-nhan-vien.txt'), 'utf8').split(/\r?\n/)) { const m = l.match(/^(.+): (\d{6})$/); if (m) oldPins[m[1]] = m[2] } } catch {}
const GIT = 'Đây là bản MÃ NGUỒN (kho GitHub riêng tư) trên PC 1, KHÔNG phải bản đang chạy trên các máy. Sau khi sửa: lưu lên GitHub bằng đúng 3 lệnh: git add -A ; git commit -m "<mô tả ngắn tiếng Việt>" ; git push. Rồi báo nhân viên: tool này là app đóng gói thì cần build bộ cài mới và cài lại trên máy chạy tool (báo Vận hành); tool dạng script thì máy chạy tool cần tải bản mới (git pull) và chạy lại.'
const GITBASH = ['git status', 'git diff --stat', 'git add -A', 'git commit -m:*', 'git push', 'git pull', 'git log --oneline -10']
const rooms = []
const lines = []
for (const r of ALL) {
  const cwd = r.dirs.find((d) => { try { return fs.statSync(d).isDirectory() } catch { return false } })
  if (!cwd) continue
  const { dirs, src, ...rest } = r
  const isSrc = src && cwd.includes(path.sep + 'SariSource' + path.sep)
  if (isSrc) {
    rest.name = rest.name + ' (sửa code)'
    rest.about = rest.about.replace(BIN, '').trim() + ' ' + GIT
    rest.bash = [...(rest.bash || []), ...GITBASH]
  }
  const old = oldCfg.rooms.find((x) => x.id === rest.id)
  // Phòng cũ mà file PIN không còn ghi PIN (vd file bị xoá trắng) -> GIỮ PIN cũ (pinHash), không tự đổi
  if (!fresh && old && old.pinHash && !oldPins[old.name]) {
    rooms.push({ ...rest, cwd, pinHash: old.pinHash }); lines.push(`${rest.name}: (giữ PIN cũ)`); continue
  }
  let p = !fresh && old && oldPins[old.name] ? oldPins[old.name] : String(crypto.randomInt(100000, 999999))
  rooms.push({ ...rest, cwd, pinHash: sha(p) })
  lines.push(`${rest.name}: ${p}`)
}
fs.writeFileSync(path.join(__dirname, 'config.json'), JSON.stringify({ pcName, port: 8790, rooms }, null, 2))
fs.writeFileSync(path.join(__dirname, 'PIN-nhan-vien.txt'),
  `Sari Chat – PIN từng phòng (máy ${pcName}) – chỉ quản lý giữ, đưa đúng PIN phòng cho đúng nhân viên.\n` +
  `Tên nhân viên: nhân viên tự gõ tên mình khi đăng nhập (để ghi nhật ký).\n` + (lines.join('\n') || '(máy này không có tool nào)') + '\n')
console.log('phòng:', rooms.map((r) => r.id).join(', ') || '(không có)')
