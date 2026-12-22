# Thiết kế game săn ma AR — các điều đã chốt

Cập nhật: 2026-12-22. Đây là bản tổng hợp để xem lại. Khi có thay đổi, sửa file này cùng lúc với `../README.md` (mục "Quyết định đã chốt").

Xem hình: `design/mau-nhan-vat.html` (nhân vật, boss) và `design/mau-nhan-vat.html?page=game` (màn hình game).

---

## 1. Tổng quan
- Game điện thoại dùng camera (AR). Ma xuất hiện ngay trong cảnh thật quanh người chơi. Điện thoại là "kính dò".
- Chủ đề: **săn ma dễ thương cho trẻ em**. Ma bị bắt rồi nổ bùm biến mất, không máu me.
- Bộ nhân vật **mới hoàn toàn**, không dùng lại nhân vật cũ hay của game khác.
- Học **cơ chế** bắn kiểu House of the Dead; học **cách vẽ** kiểu It Takes Two. Không chép tên, nhân vật, hình ảnh của các game đó.

## 2. Nền tảng và phạm vi MVP
- **MVP làm bằng web**: three.js + WebXR, chạy trên **Chrome Android** (dùng ARCore qua trình duyệt). Mở link là chơi, không cần cài app.
- Thử trên **Android**. iPhone và bản app Unity + AR Foundation để sau (khi cần lên cửa hàng ứng dụng hoặc chạy iPhone).
- Kế hoạch làm: `MVP-PLAN.md`.

## 3. Phong cách hình ảnh
- **Kiểu It Takes Two (craft)**: đồ thủ công nhám như đất sét, vải nỉ; vân tay, vân sợi; nắng chiều vàng ấm, ánh xanh dội lại, viền sáng sau lưng; cảm giác món đồ chơi nhỏ trong thế giới đồ vật khổng lồ.
- Các kiểu đã thử và bỏ (chỉ giữ để tham khảo): đồ chơi bóng, Disney, anime (`?style=toy|disney|anime`).
- Hình ảnh nhân vật, boss, màn hình game: anh **duyệt tạm OK**.

## 4. Không gian chơi, di chuyển, an toàn
- **Không quét phòng trước**. Chơi được mọi chỗ.
- Người chơi **đi lại tự do**. Bãi chiến bán kính khoảng 6m đi theo người chơi. Đang đi cầu thang thì trận tạm dừng.
- **Xác định khu bằng vị trí** người chơi (vị trí AR, độ cao; mất định vị thì ước lượng bằng bước chân + hướng). Đã bỏ dấu vân cảnh (hai phòng giống nhau sẽ nhầm).
- **Khu đã sạch** = các ô sàn 1m người chơi đã đi trong lúc đánh khu đó + một vòng ô bao quanh.
- **Khu mới** (sau khi hiện GO) = đứng cách mọi khu đã sạch **≥ 2m**, có bước chân thật. Xoay tại chỗ, lắc máy không tính. Không chắc thì tính là khu mới.
- **Chỉ 2 khu đã sạch GẦN NHẤT chặn khu mới** (chốt 2026-12-22): khu cũ hơn được thả ra, để nhà nhỏ không bị kẹt. "Cách ≥ 2m" tính với hai khu đó; vẫn cần ≥ 4 bước thật sau GO, xoay tại chỗ không tính.
- **Tạm dừng**: mất định vị (hiện "Đưa máy chậm lại để máy nhận lại vị trí.") hoặc đi cầu thang / thang máy (độ cao đầu lệch > ~0.3 m quá 0.5 s, hoặc đang di chuyển dọc) thì ma, đạn, đồng hồ đứng yên cho tới khi ổn định lại ~1 giây.
- Quay về khu đã sạch: vẫn hiện GO, không ra ma.
- **An toàn**: game **không chỉ đường**, không dụ người chơi tới chỗ chưa thấy (có thể là hố, bậc). Ma **xuất hiện tự do giữa không khí** quanh người chơi, cách **3–5m** (con đầu mỗi khu 3.5–4.5m ngay phía trước), hiện ra từ **làn sương mờ rồi rõ dần** (chốt 2026-12-22; không có cổng / khe nứt nữa); chỉ ma loại sàn (Nấm, Bí Đỏ, Tất Lẻ, Dép, Chăn Bông, Kẹo Mút, Hộp Quà, Điều Khiển, Dây Sạc) ưu tiên trồi từ khe nứt trên sàn khi đã thấy sàn an toàn (cách 3–5m, không bên kia chỗ hụt, không ô lệch độ cao). Vì ma bay tới chứ không dụ người đi, không cần sàn đã thấy mới chơi được. Boss cũng không cần sàn: đứng trên sàn đã thấy nếu có, không thì lơ lửng 5–6m phía trước. Người chơi bắn từ chỗ đứng, không bao giờ phải đi tới chỗ ma. (Chốt 2026-12-22)
- **Mũi tên báo vị trí ma** chỉ để người chơi **quay tại chỗ** về phía ma, không phải đi tới.

## 5. Một lượt chơi
```
Khu 1 → CLEAR → GO → (đi ≥ 2m) → Khu 2 → … → Khu 5 → CLEAR
→ Boss (chọn ngẫu nhiên 1 trong 5) → thắng: màn "YOU WIN", hết lượt
Hết máu bất kỳ lúc nào → thua luôn: màn "GAME OVER"
```
- Hết ma trong khu: hiện **"CLEAR"** rồi **"GO"** nhấp nháy liên tục tới khi người chơi sang khu mới. Không ra thêm ma, không thưởng, không mũi tên.
- Chữ trên màn hình **ngắn kiểu game**, không câu dài.
- Không có thưởng cho việc di chuyển.

- **Độ dài một ván: 7–10 phút** (chốt 2026-12-22). Số ma tăng dần theo khu: khu 1 = 5, khu 2 = 6, khu 3 = 7, khu 4 = 7, khu 5 = 8 (tổng 33); tối đa cùng lúc 2 (khu 1–2), 3 (khu 3–5). Chỉnh lại theo thời gian đo được khi thử thật.

## 6. Ma thường
### 6.1 Danh sách (13 thường + 6 hiếm)
| Ma | Loại | Nét riêng |
|---|---|---|
| Ma Bánh Bao | Thường | Núp sau cửa, tủ rồi ló nửa người ra |
| Ma Giọt Sương | Thường | Bám tường, trần, nhỏ giọt |
| Ma Nấm Đêm | Thường | Mọc từ sàn, đốm mũ phát sáng |
| Ma Đèn Lồng | Thường | Bay lượn, soi chỗ ma khác trốn |
| Ma Chăn Bông | Thường | Đứng im giả đồ vật, chỉ lộ mắt |
| Ma Mây Ngủ | Thường | Bay cao, ngủ gật, thả mưa |
| Ma Kẹo Mút | Thường | Nhảy lò cò |
| Ma Bí Đỏ | Thường | Lăn tròn trên sàn |
| Ma Một Mắt | Thường | Nhìn chằm chằm theo người chơi |
| Ma Ốc Vàng | Thường | Bò trên tường, để vệt sáng |
| Ma Tất Lẻ | Thường | Trốn trong góc, lẻn đi |
| Ma Dép Tổ Ong | Thường | Giấu mất một chiếc dép |
| Ma Giấy Cuộn | Thường | Kéo giấy vệ sinh như cái đuôi |
| Ma Bọt Xà Phòng | Hiếm | Vỡ thì văng bọt lên kính |
| Ma Hộp Quà | Hiếm | Giả làm quà, bật nắp nhảy ra |
| Ma Sứa Bay | Hiếm | Trôi lơ lửng, kéo đàn sứa con |
| Ma Điều Khiển | Hiếm | Bấm đổi kênh lung tung |
| Ma Bóng Bay | Hiếm | Bay lên trần, xì hơi lao vòng |
| Ma Dây Sạc | Hiếm | Cuộn như rắn, đầu là cục sạc |

Đã bỏ: Ma Trứng Ốp La.

### 6.2 Xuất hiện và di chuyển
- Báo trước: **vòng sáng** + dấu **"!"**, tiếng cười phát theo hướng (chốt 2026-12-22, KHÔNG có cổng / khe nứt): **sương mờ tụ lại** tại chỗ ma sắp ra rồi ma **rõ dần từ trong suốt trong khoảng 1.2–1.5 giây**, **chưa bắn trúng được cho tới khi rõ hẳn**. Ma cách người chơi **3–5m** (con đầu mỗi khu **3.5–4.5m** ngay phía trước, lệch ≤ ±35°), cao từ ngang gối tới quá đầu một chút. Ma loại sàn: sương nằm trên sàn khi đã thấy sàn an toàn. Hướng ra theo trọng số: **±60° trước mặt 70%** · 60–90° hai bên 25% · 90–180° sau lưng 5%.
- Sương tụ → ma **rõ dần** (giữa không khí hoặc từ sàn) → **trêu** một chút → **tiến lại chậm** (ma bay giữ gần nguyên độ cao, nhún nhẹ, từ từ hạ về tầm đầu để chạm được người chơi). Boss: **5–6m phía trước**, sương đen dày rồi hiện dần (0.8–2.5 giây đầu màn giới thiệu). Điểm radar tối đa 6m.
- **Tốc độ**: ma và boss cử động, tiến lại **chậm, từ từ, lắc lư như zombie trong House of the Dead** (khoảng 0.4–0.7 m/giây, không lao vút). Các nét riêng ở bảng trên (nhảy, lăn, bay…) chỉ là kiểu cử động, vẫn chậm.
- Ma tới sát mặt: dính kính, **trừ máu** người chơi, mép màn hình chớp đỏ.

### 6.3 Biểu cảm trêu
Mặt và thân diễn liên tục, mỗi con 4–5 trò: Nhìn khinh khỉnh, Lè lưỡi trêu, Nháy mắt, Cười khúc khích, Liếc trộm, Giả vờ ngây thơ, Quay mông trêu. Mắt hai bên lệch nhẹ cho ranh mãnh.

### 6.4 Bị bắn và bị hạ
- Trúng tia: **khựng lại**, bị ngắt đòn.
- Bắn trúng: **tên mục tiêu hiện dọc ở mép phải, giữa màn hình** (chữ chạy từ trên xuống), 1.5 giây kể từ phát trúng cuối rồi mờ dần; trúng mục tiêu khác thì tên mới thay ngay. KHÔNG hiện tên/máu trên đầu ma và boss.
- Số phát trúng để hạ: ma thường 3, ma hiếm 4.
- Hết máu: diễn 1 trong 5 trò, **kiểu nào cũng kết thúc bằng nổ bùm biến mất** (nổ ngay từ tư thế đang dở):
  - Choáng váng (mắt xoáy, sao quanh đầu)
  - Ngất xỉu (ngã lăn, mắt X, thè lưỡi)
  - Khóc nhè ăn vạ (mắt "><", gào, nước mắt)
  - Giơ cờ trắng
  - Nổ bùm biến mất
- Đã bỏ: Bị nhốt bong bóng, Bẹp dí.

## 7. Boss (ma lớn)
### 7.1 Chủ đề và danh sách
Chủ đề: **"những thứ bắt bé phải ngoan"**. Boss chọn **ngẫu nhiên** sau khu 5.

| Boss | Gắn với | Giai đoạn | Vật thể bắn ra | Chỗ yếu | Tư thế lộ chỗ yếu |
|---|---|---|---|---|---|
| **Vua Gối Bông** | Bị bắt ngủ trưa | 1 | Lông ngỗng trắng (bay thẳng, nhanh vừa đủ bắn từng cái); cục bông (chậm) | Viên ngọc trên vương miện | Vương miện trễ xuống, ngọc chĩa ra |
| **Trùm Báo Thức** | Bị gọi dậy sớm | 1 | Con số (chậm); đạn hình chuông vàng (nhanh) | Quả búa gõ chuông | Thân chúi tới, búa gục xuống |
| **Ma Bài Tập** | Bị bắt làm bài | 2 | GĐ1 vở đóng: vụn gọt bút chì (nhanh). GĐ2 vở mở toang, đứng yên, lộ trang bài tập: hàng chữ dài bay cong uốn éo (chậm) | Cục tẩy trên đuôi bút chì | Bút chì bật lên, bìa mở toang |
| **Vua Đũa Dài** | Bị đánh đũa | 3 | GĐ1 đũa dài: phóng đũa như lao. GĐ2 đũa chỉ huy: nốt nhạc lượn theo nhịp. GĐ3 dùi trống (nện trống trường): một nốt nhạc to nét gãy gập uốn éo, cần nhiều phát, bay nhanh | GĐ1 đầu đũa sơn đỏ · GĐ2 chiếc nơ · GĐ3 cổ dùi | GĐ1 ngả người · GĐ2 ngả ra sau cho nơ chìa · GĐ3 dùi gác lên trống |
| **Chổi Lông Gà** (trùm cuối) | Bị đánh đòn | 1 | Lông gà phất phơ rơi chậm; gió (nhanh) | Nút buộc chỉ đỏ | Cúi gập đầu, nút buộc phồng to |

Đã bỏ: Cá Voi Mộng (lạc đề), Máy Giặt, Tủ Áo, Hộp Nhạc.

### 7.2 Luật đánh boss
- Trước trận: màn tối, rung, **thẻ tên boss**.
- Boss **bắn vật thể bay tới**; người chơi **bắn hạ để phòng thủ**. Vật thể "nhanh" vẫn phải bắn kịp.
- Phòng thủ xong một đợt → boss ở **tư thế lộ chỗ yếu** một lúc.
- **Chỉ trúng chỗ yếu mới trừ máu boss.** Bắn thân chỉ làm khựng nhẹ.
- Chỗ yếu KHÔNG khoanh đỏ suốt trận (sửa 2026-12-22): chỉ khi boss lộ chỗ yếu mới có **ping đỏ** kiểu ra-đa tại chỗ yếu, khoảng 1 giây một lần (ping ngay lúc bắt đầu lộ). Đổi giai đoạn thì ping ở chỗ yếu mới, không thêm thông báo.
- KHÔNG có thanh máu boss (bỏ 2026-12-22), không có tên/máu trên đầu. Tên boss chỉ hiện ở thẻ ra mắt và tên dọc mép phải khi bắn trúng.
- Máu boss (số phát trúng chỗ yếu): boss 1 giai đoạn 12; Ma Bài Tập 8 + 8; Vua Đũa Dài 7 + 7 + 7.
- **Nổi điên / đổi giai đoạn**: boss 1 giai đoạn khi máu dưới một nửa thì nổi điên (quầng khí đỏ lên, đạn nhanh và dày hơn một chút, không biến hình). Boss nhiều giai đoạn: đổi giai đoạn = biến hình sang dạng mới + cũng nổi điên kiểu đó (mỗi giai đoạn đỏ hơn, đạn nhanh và dày hơn). Không thêm chữ.
- Trò riêng của boss: Gầm thét (rung màn hình), Dậm chân (sóng sàn, rung), Cười đắc ý, Lộ chỗ yếu. Mặt dữ nhưng hợp trẻ em: mắt tròng phát sáng, lông mày chau, nhe nanh. Có quầng khí, đốm sáng, nhìn từ dưới lên cho áp đảo.

## 8. Vũ khí và chiến đấu
- **Súng năng lượng** (thân xanh đậm, tay cầm cam, 3 vòng sáng ở nòng, pha lê đầu nòng, ống năng lượng có cuộn dây quay). **Chỉ thấy phần ĐẦU súng** (nòng, 3 vòng sáng, pha lê, một đoạn ống năng lượng) thò vào từ mép dưới-phải màn hình; tay cầm và thân sau không bao giờ lộ ra (chốt 2026-12-22).
- Ngắm bằng **tâm ngắm giữa màn hình** (chĩa điện thoại), **chạm màn hình để bắn**.
- Mỗi phát là **tia năng lượng xanh** từ nòng tới mục tiêu, có chớp nòng và tia lóe chỗ trúng.
- **6 ô năng lượng**. Hết thì súng **tự sạc** (~1 giây, có hình súng chúc xuống, cuộn dây quay nhanh); lúc sạc không bắn được.
- **Một thanh máu**, hết là thua. Không tim, không mạng.
- Đã bỏ: "bạn nhỏ không được bắn nhầm", súng bong bóng.

## 9. Màn hình (HUD)
| Vị trí | Thành phần |
|---|---|
| Trên trái | Thanh máu người chơi |
| Giữa | Tâm ngắm |
| Dưới phải | Súng 3D |
| Dưới trái | 6 biểu tượng đạn năng lượng (hết thì tự nạp) |
| Trên phải | Radar (hình quạt hướng nhìn, chấm đỏ = ma) |
| Mép phải, giữa | Tên mục tiêu vừa bắn trúng, chữ dọc |
| Mép màn hình | Mép đỏ + mũi tên khi ma ngoài khung hình; mép dưới đỏ + mũi tên quay lại khi ma sau lưng |
| Giữa màn hình | CLEAR, GO; thẻ tên boss; màn kết thúc |
| Chỗ ma sắp ra | Vòng sáng + dấu "!" |

## 9b. Màn kết thúc (chốt 2026-12-22)
- Dùng chữ kiểu game, cùng phong cách con dấu với CLEAR/GO; không câu tâm sự.
- Thắng: dấu "YOU WIN" + thời gian chơi + số ma đã bắt + nút "Chơi lại".
- Thua: dấu "GAME OVER" + nút "Chơi lại".
- Âm thanh (chốt 2026-12-22): màn thắng có tiếng hoan hô cổ vũ (vỗ tay, reo hò, kèn chiến thắng ngắn); màn thua có đoạn nhạc buồn ngắn. Chọn "YOU WIN" vì dễ hiểu với trẻ và không trùng chữ CLEAR của từng khu.
- Khi chơi thật (AR) nền luôn là hình camera ngoài đời; phòng gỗ chỉ là chế độ giả lập trên máy tính.

## 10. Chưa chốt, để sau
- Số ma mỗi khu và ra từng con hay theo đợt (đề xuất: 4–6 con/khu, chủ yếu từng con, có một đợt 2–3 con).
- Âm thanh 3D đầy đủ (MVP chỉ vài tiếng cơ bản).
- Chơi 2 máy (cùng bắt ma, trốn tìm).
- Cài đặt phụ huynh (giới hạn giờ chơi, chỉ chơi 1 tầng, độ tuổi).
- Nhiều chương, sưu tầm, màu hiếm.
- iPhone, bản app Unity, lên cửa hàng ứng dụng.
- Mô tả trên thẻ nhân vật ở trang thiết kế chỉ là ý tưởng tính cách; luật chơi theo file này.
