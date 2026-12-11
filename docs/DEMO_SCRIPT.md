# Kịch bản trình diễn RentFlow (4 đến 5 phút)

Mọi tiền, ngân hàng, mã QR và OTP trong bản demo đều là **mô phỏng**. Blockchain là **Stellar Testnet thật**, không có giá trị tiền thật. Hãy nói điều này ngay từ đầu, đúng với banner đang hiện trên mọi trang.

## Chuẩn bị (làm trước giờ trình diễn)

1. Bật Supabase local: `pnpm dlx supabase start`.
2. Chạy app: `pnpm dev -p 3112 -H 127.0.0.1`, mở **http://localhost:3112** (dùng `localhost`, không dùng `127.0.0.1`, để Passkey hoạt động).
3. Chuẩn bị dữ liệu: đăng nhập chủ nhà rồi vào **Admin demo** bấm "Chuẩn bị kịch bản demo", hoặc `curl -X POST -H "origin: http://localhost:3112" http://localhost:3112/api/demo/prepare`.
4. Chờ khoảng 1 phút để các giao dịch ghi lên Testnet. Kiểm tra ở trang `/bang-chung`: phải có danh sách giao dịch với liên kết explorer.
5. Mở hai cửa sổ ẩn danh: một cho **Chủ nhà**, một cho **Người thuê**.

| Vai | Số điện thoại | OTP (mô phỏng) |
|---|---|---|
| Chủ nhà | 0900000001 | 123456 |
| Người thuê 1 | 0900000002 | 123456 |
| Người thuê 2 | 0900000003 | 123456 |

Dữ liệu có sẵn sau bước chuẩn bị:

| Hợp đồng | Trạng thái | Dùng để diễn |
|---|---|---|
| Phòng 301 - Tòa Sunrise | Chờ người thuê xác nhận | Bước 1 và 2 |
| Phòng 402 - Căn hộ Moonlight | Đang hiệu lực, kỳ 1 quá hạn có phí trễ | Bước 3 và gia hạn |
| Phòng 102 - Nhà phố Green | Cọc đang khóa chờ xử lý tranh chấp (người thuê 2) | Bước 5 |

## Luồng trình diễn

**0:00 Mở đầu (30 giây)** Trang chủ. Nói ba nỗi đau và cách mỗi nỗi đau được giải quyết. Chỉ banner mô phỏng. Mở `/minh-bach` một lúc: bảng dữ liệu nào ở Off-chain, nào ở On-chain.

**0:30 Bước 1: ký hợp đồng (45 giây)**
- Chủ nhà đăng nhập, xem 3 hợp đồng, mở Phòng 301. Có thể tạo nhanh một hợp đồng mới để cho thấy mã băm hiện ngay khi nhập.
- Người thuê 1 đăng nhập, bấm "Xác nhận & Ký hợp đồng" Phòng 301, ký bằng **Passkey** (hoặc chọn tab "OTP (mô phỏng)" trong hộp thoại ký rồi bấm "Xác nhận & Ký"). Hợp đồng chuyển sang Đang hiệu lực.

**1:15 Bước 2: nạp cọc (45 giây)** Người thuê nạp cọc, hiện mã VietQR **mô phỏng**, bấm nút "Giả lập: Đã nhận đủ tiền". Cọc chuyển sang Đã ghi nhận. Mở ngăn **Bằng chứng on-chain**, chỉ giao dịch `record_deposit_paid`, bấm liên kết sang explorer để cho ban giám khảo thấy giao dịch thật.

**2:00 Bước 3: tiền thuê và phí trễ (45 giây)** Mở Phòng 402, tab Tiền thuê: kỳ 1 quá hạn, có số ngày trễ và phí trễ tính theo công thức đã cam kết. Chủ nhà bấm **Gia hạn thanh toán**, nhập ngày trong "Hạn thanh toán mới", bấm "Xác nhận", xác thực bước hai ("Xác nhận & Ký"): phí trễ được miễn, giao dịch `extend_due` được ghi lên chain.

**2:45 Bước 4: hoàn cọc (45 giây)** Tab Hoàn cọc. Người thuê bấm **Xác nhận hoàn cọc**, xác thực bước hai, hệ thống **chưa** giải ngân (cọc chưa hoàn). Chủ nhà đăng nhập, vào cùng hợp đồng, bấm **Xác nhận hoàn cọc** cùng số tiền, xác thực bước hai: cọc chuyển sang Đã hoàn trả. Nhấn mạnh: một bên không thể tự rút nếu bên kia chưa xác nhận.

**3:30 Bước 5: tranh chấp (45 giây)** Mở Phòng 102 (người thuê 2). Cọc đang ở trạng thái Chờ xử lý tranh chấp. Nói rõ: hệ thống trung lập, không tự kết luận ai đúng hay tự trừ tiền, chỉ chốt khi hai bên cùng đồng thuận gửi một số tiền hoặc có phán quyết.

**4:15 Kết (30 giây)** Trang `/bang-chung`: các giao dịch Testnet thật, không có dữ liệu cá nhân. Nhắc ba điều: dữ liệu cá nhân không lên chain, không dùng AI quyết định nghiệp vụ, những gì là mô phỏng.

## Điểm nhấn theo bốn tiêu chí

| Tiêu chí | Nói và chỉ vào |
|---|---|
| Blockchain và Stellar (20%) | Soroban làm máy trạng thái và kiểm chữ ký từng bên. Phí do nền tảng trả bằng Fee-Bump (CAP-15), người dùng không chạm XLM. Nói thẳng SEP-10 và Anchor là lộ trình. |
| Ứng dụng nghiệp vụ (20%) | Mỗi hành động trên giao diện sinh một giao dịch thật, xem được trên explorer. Nói rõ ngân hàng là mô phỏng. |
| Đạo đức (40%) | Bảng On-chain/Off-chain, giao dịch không có dữ liệu cá nhân, hash có muối, số liệu chưa xác minh có nhãn, không dùng AI, nói trước rủi ro của ví do server giữ hộ. |
| Demo (20%) | Thao tác trực tiếp từ giao diện đến giao dịch trên Testnet. |

## Phương án dự phòng

| Sự cố | Cách xử lý |
|---|---|
| Mạng Testnet chậm hoặc lỗi | Giao dịch hiện trạng thái Thất bại hoặc Đang ghi, nghiệp vụ vẫn chạy bình thường. Nói đây chính là cơ chế hàng đợi và thử lại. Mở sẵn trang explorer của contract và vài giao dịch đã xác nhận: `https://stellar.expert/explorer/testnet/contract/CCDNF4D4HRIDYSHBEOV2IYC2XQSTD7VPSFZ4NSGCT2QVDPJ7RX4UBVXU`. |
| Passkey không hoạt động trên máy trình diễn | Chọn tab OTP (mô phỏng) trong hộp thoại ký, mã `123456`. |
| Dữ liệu bị rối | Admin demo bấm "Đặt lại về kịch bản demo ban đầu", chờ khoảng 1 phút. |
| Web lỗi hoàn toàn | Phát video quay sẵn (`demo-assets/demo-backup.webm`, quay bằng lệnh `pnpm e2e:video`) và mở explorer cho giao dịch thật. |
| Online không truy cập được | Chạy bản local như trên. |

## Kịch bản trình diễn Admin Dashboard (3 đến 4 phút)

> Mọi sao kê ngân hàng, VietQR, số dư lưu ký và KYC trong bảng quản trị đều là **mô phỏng**. Quỹ phí XLM hiển thị rõ đâu là giao dịch **Stellar Testnet thật đã xác minh** và đâu là fixture nạp Friendbot.

### Chuẩn bị dữ liệu Admin (chỉ trên Supabase local cô lập)

1. Bật Supabase local (`pnpm dlx supabase start`) và kiểm tra biến `NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54421`.
2. Khởi chạy app local và nạp dữ liệu Admin demo (idempotent):
   ```bash
   curl -X POST -H "authorization: Bearer $CRON_SECRET" -H "origin: http://localhost:3112" http://localhost:3112/api/demo/seed-admin
   ```
3. Mở `/admin/dang-nhap`, đăng nhập bằng tài khoản `OPERATOR` (`0900000004`, OTP `DEMO_ADMIN_OTP`). Có thể mở cửa sổ ẩn danh khác với tài khoản `VIEWER` (`0900000005`) để chứng minh phân quyền chỉ xem.

### Luồng trình diễn Admin

1. **Tổng quan KPI (`/admin`)**: Chỉ 10 thẻ KPI nối dữ liệu thật (cọc lưu ký, doanh thu phí tách biệt, chênh lệch đối soát, cảnh báo rủi ro). Bấm thẻ **Chênh lệch đối soát** để đi thẳng vào danh sách đã lọc `/admin/doi-soat?resolutionStatus=PENDING`.
2. **Đối soát ngân hàng (`/admin/doi-soat`)**:
   - Tải thử một tệp CSV sao kê mô phỏng → bấm **Xem trước** để xem kiểm tra định dạng và phân loại trước khi lưu → bấm **Lưu đợt đối soát**.
   - Tải lại đúng tệp CSV đó một lần nữa → hệ thống báo đã nhập (`alreadyImported`), **không** sinh thêm bản ghi trùng.
   - Mở danh sách các dòng lệch sẵn có (`Khớp`, `Sai tiền`, `Thiếu trên RentFlow`, `Thiếu trên sao kê`, `Trùng`, `Mơ hồ — không tự ghép`).
   - Chọn một dòng `Mơ hồ` hoặc `Sai tiền`, bấm **Xử lý thủ công**, nhập lý do nghiệp vụ và lưu → kiểm tra thông báo: đối soát **không** tự đánh dấu đã nhận tiền hay kích hoạt giải ngân. Tải lại trang (`F5`) để chứng minh trạng thái và lý do được giữ nguyên trong database.
3. **Giám sát giao dịch (`/admin/giam-sat`)**:
   - Chỉ bảng quy tắc định tính có ngưỡng minh bạch (nhấn mạnh **không dùng AI** kết luận gian lận).
   - Mở chi tiết một cảnh báo (ví dụ: `Lệch số tiền lớn` hoặc `Giao dịch trùng`), cập nhật trạng thái sang `Đang điều tra` kèm lý do → kiểm tra lịch sử người xử lý, thời gian và lý do được ghi nhận đầy đủ.
4. **Tiền lưu ký vs Doanh thu tách biệt (`/admin/luu-ky` & `/admin/doanh-thu`)**:
   - Vào `/admin/luu-ky`: chỉ 3 lớp số dư tách bạch (**Sao kê ngân hàng mô phỏng** vs **RentFlow ghi nhận** vs **Khoản chưa đối soát**), bấm drill-down từ hợp đồng xuống giao dịch/mã tham chiếu. Chỉ rõ trang chỉ theo dõi, **không có nút chuyển/rút/giải ngân**.
   - Chuyển sang `/admin/doanh-thu`: chứng minh doanh thu phí RentFlow (tách `Đã thu` / `Phải thu`) hoàn toàn tách khỏi tiền cọc và tiền thuê.
5. **Quỹ phí XLM, Bảo mật, Nhật ký & Báo cáo**:
   - Mở `/admin/on-chain#fee-pool`: chỉ rõ các dòng có nhãn `TESTNET_VERIFIED` (kèm hash xác minh trên Stellar Expert) tách biệt khỏi dòng `DEMO_FIXTURE`.
   - Mở `/admin/nhat-ky` và `/admin/bao-mat`: xem toàn bộ thao tác vừa làm trong `audit_logs` và danh sách phiên quản trị đang hoạt động.
   - Mở `/admin/bao-cao`: chọn khoảng ngày, đối chiếu số tổng khớp dữ liệu nguồn và tải xuống 1 tệp CSV.

## Việc cần làm trước ngày thi

- Đã quay video dự phòng `demo-assets/demo-backup.webm` (có thể tái tạo bất kỳ lúc nào bằng `pnpm e2e:video`).
- Thử Passkey trên thiết bị trình diễn thật.
- Sau khi deploy online: đặt `WEBAUTHN_RP_ID` và `WEBAUTHN_ORIGIN` đúng tên miền, tắt `DEMO_MODE` bỏ qua bước hai nếu không phải là buổi trình diễn.
