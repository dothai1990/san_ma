# Kế hoạch MVP — game săn ma AR (web: three.js + WebXR, Chrome Android)

Chốt 2026-12-22. Luật chơi: `GAME-DESIGN.md` (nguồn chính) và `../README.md`. Tài liệu này chỉ nói CÁCH làm.
Đổi hướng 2026-12-22: ban đầu chọn Unity + AR Foundation; anh chuyển sang web vì hình đã vẽ bằng three.js và chỉ thử trên Android. Unity để sau.

## 1. Phạm vi MVP
- 1 lượt = 5 khu → boss ngẫu nhiên (1/5) → màn chúc mừng; hết máu → màn chia buồn.
- 19 ma thường/hiếm + 5 boss lấy từ `design/mau-nhan-vat.html` (phong cách craft).
- Ma/boss tiến chậm kiểu zombie (0.4–0.7 m/s). Tên + thanh máu trên đầu khi bị bắn.
- Súng năng lượng: tâm ngắm giữa màn hình, chạm để bắn tia, 6 ô, tự sạc.
- HUD theo `GAME-DESIGN.md` mục 9.
- Ngoài MVP: âm thanh 3D đầy đủ, 2 máy, phụ huynh, iPhone.

## 2. Công nghệ
| Mục | Chọn |
|---|---|
| Vẽ 3D | three.js 0.160 (giống trang thiết kế) |
| AR | WebXR `immersive-ar` trên Chrome Android (ARCore). Tính năng: `local-floor`, `hit-test` (tìm sàn), `dom-overlay` (HUD bằng HTML), `depth-sensing` (ma bị vật thật che; tùy máy, có thì bật), `anchors` (tùy chọn) |
| Bước chân | `DeviceMotionEvent` (gia tốc) → đếm bước đơn giản, dùng để xác nhận đi thật |
| Âm thanh | Web Audio, vài tiếng tổng hợp (bắn, trúng, nổ bùm, CLEAR) |
| Thử trên máy tính | Chế độ giả lập khi không có WebXR: nền phòng vẽ sẵn, xoay/di chuyển bằng chuột + phím, để kiểm tra luật chơi |

Cần kiểm tra trên máy thật (`verify`): điện thoại của anh có hỗ trợ `depth-sensing` không; nếu không thì bỏ phần ma bị vật thật che.

## 3. Cấu trúc thư mục
```
game/
  index.html           — trang game: nút Bắt đầu, khởi tạo WebXR hoặc giả lập, HUD (dom-overlay)
  js/characters.js     — TẠO TỰ ĐỘNG từ design/mau-nhan-vat.html (builders, face rig, ACTS, BODY, DEF, DEFB, craft materials)
  js/main.js           — vòng lặp, renderer, phiên XR, giả lập
  js/game.js           — máy trạng thái: Intro → Khu 1..5 (CLEAR/GO) → Boss intro → Boss → Thắng | Thua
  js/area.js           — ô sàn 1m, vùng đã sạch, luật khu mới ≥ 2m + có bước chân
  js/floor.js          — gom điểm sàn từ hit-test (sàn đã thấy), chặn chỗ hụt (độ cao lệch > 0.2m)
  js/spawner.js        — chọn điểm 1–3m trên sàn đã thấy; vòng sáng + "!" → khe nứt → trồi lên
  js/ghost.js          — trêu → tiến chậm lắc lư → chạm = trừ máu; trúng = khựng; hết máu = trò bị hạ → nổ bùm
  js/boss.js           — giai đoạn, chiêu (vật thể bay theo bảng boss), lộ chỗ yếu sau khi phòng thủ, chỉ trúng chỗ yếu mới trừ máu
  js/gun.js            — súng năng lượng, tia, 6 ô, tự sạc
  js/hud.js            — thanh máu, ô năng lượng, mũi tên/mép đỏ, radar, tên + máu trên đầu, CLEAR/GO, thẻ boss, màn kết thúc
  js/steps.js          — đếm bước
  js/audio.js
tools/
  extract_characters.py — cắt phần nhân vật từ design/mau-nhan-vat.html → game/js/characters.js (một nguồn duy nhất)
  serve.py              — máy chủ tĩnh cục bộ (cổng 8000)
```
Nguồn sự thật cho hình nhân vật vẫn là trang thiết kế; sửa ở đó rồi chạy lại `extract_characters.py`.

## 4. Chạy thử trên điện thoại (không cần đưa lên mạng)
- WebXR và camera cần "nguồn an toàn": `https` hoặc `localhost`.
- Cách cục bộ: `python tools/serve.py` trên máy tính + cắm cáp điện thoại + `adb reverse tcp:8000 tcp:8000` → trên điện thoại mở Chrome vào `http://localhost:8000/game/` (được coi là an toàn).
- Cần `adb` (Android Platform Tools, tải gói nhỏ của Google, khoảng 10 MB), điện thoại bật **Tùy chọn nhà phát triển → Gỡ lỗi USB**, cài/cập nhật **Google Play Services for AR**.
- Muốn gửi link cho người khác chơi: đưa lên một trang https (ví dụ GitHub Pages) — chỉ làm khi anh đồng ý.

## 5. Thứ tự làm (mỗi bước = 1 agent sonnet effort high; cuối bước: kiểm tra + 1 opus review)
1. **Tách nhân vật**: `extract_characters.py` + `characters.js` dùng được dạng module; trang thử nhỏ dựng đủ 24 nhân vật.
2. **Khung game**: `index.html`, `main.js`, phiên WebXR (hit-test, dom-overlay, local-floor) + chế độ giả lập trên máy tính.
3. **Súng + HUD + một con ma**: bắn tia, ô năng lượng, ma xuất hiện → tiến chậm → khựng → nổ bùm, tên + máu trên đầu, mép đỏ khi bị trúng.
4. **Khu + nhịp chơi**: sàn đã thấy, điểm xuất hiện an toàn, 5 khu, CLEAR/GO, luật ≥ 2m + bước chân, mũi tên quay + radar.
5. **Boss**: 5 boss, giai đoạn, vật thể bay bắn hạ được, lộ chỗ yếu, thẻ tên, thanh máu boss.
6. **Kết thúc**: màn chúc mừng / chia buồn, chơi lại từ đầu.
7. **Thử trên điện thoại** qua `adb reverse`, chỉnh tốc độ, cỡ chữ, độ khó.

## 6. Kiểm tra mỗi bước
- Chế độ giả lập trên máy tính: chạy hết một lượt (5 khu → boss → kết thúc) không lỗi console.
- Chụp màn hình bằng Edge headless như trang thiết kế (1 lần mỗi bước).
- Trên điện thoại: khu mới chỉ mở khi đi ≥ 2m; xoay tại chỗ không mở; ma không ra bên kia chỗ hụt; mũi tên chỉ hướng quay; khung hình mượt (mục tiêu 30 fps trở lên).

## 7. Để sau: bản app Unity
Kế hoạch Unity cũ (AR Foundation + ARCore, xuất GLB từ trang thiết kế, port rig sang C#) vẫn dùng được khi cần iPhone hoặc lên cửa hàng ứng dụng.

## 8. Đóng gói APK (chốt 2026-12-22)
- Kiểu **TWA** (Trusted Web Activity): APK là vỏ mở game bằng Chrome toàn màn hình. Lý do: app WebView thường không chạy được WebXR.
- Game đặt trên **GitHub Pages** (repo riêng chỉ chứa game, anh xem trước rồi mới đẩy; cần tên tài khoản GitHub của anh). Chạy cần có mạng.
- Công cụ đặt ở `D:\Users\thaidv\tools\android\` (ổ C gần đầy): JDK 17 bản giải nén, Android SDK (platform-tools, platform 34, build-tools 34), Gradle qua wrapper. Không cài vào hệ thống.
- Dự án Android: `android-twa/` (androidbrowserhelper). Ký bằng khóa riêng trong `android-twa/keystore/` (không đưa lên git). Script `tools/build_apk.ps1 -Url <https url>`.
- Thanh địa chỉ: muốn ẩn hẳn cần file `/.well-known/assetlinks.json` ở gốc tên miền (với GitHub Pages là repo `<user>.github.io`). Chưa có thì APK vẫn chạy nhưng có thể hiện thanh địa chỉ nhỏ.
- Game cần thêm `manifest.webmanifest` + icon (PWA tối thiểu) — làm cùng bước đưa lên Pages.

### 8b. Đổi hướng 2026-12-22: APK chạy độc lập (anh chọn)
- APK chứa luôn toàn bộ `game/` (chép vào assets lúc build) + một máy chủ HTTP tí hon trong app, chỉ nghe `127.0.0.1`. App bật máy chủ rồi mở Chrome (TWA/Custom Tab) vào `http://localhost:<cổng>/game/` — Chrome coi localhost là an toàn nên WebXR chạy.
- Không cần máy tính, không cần mạng, không cần GitHub. Đổi lại: thông báo nhỏ "Săn Ma đang chạy" khi chơi (dịch vụ nền giữ máy chủ sống); cập nhật game = cài APK mới.
- GitHub Pages để sau (nếu cần chia sẻ link / cập nhật không cài lại).
