# Bảng điều khiển quản trị: nguyên tắc và API

Kiểu dữ liệu: `src/domain/admin/dto.ts`. Bộ gọi API phía giao diện: `src/lib/admin/api-client.ts`.

## Nguyên tắc (bắt buộc)

1. **Tách quyền xem và quyền vận hành (`VIEWER` vs `OPERATOR`).** Mọi endpoint `/api/admin/**` kiểm tra quyền ở server qua `requireAdmin("VIEW" | "OPERATE")` và `adminRoute()`:
   - `OPERATOR` (`0900000004`): xem toàn bộ và thực hiện thao tác quản trị (nhập sao kê đối soát, xử lý lệch/mơ hồ, cập nhật cảnh báo rủi ro, tạo/cập nhật/khóa/mở khóa tài khoản, thu hồi phiên quản trị, thử lại on-chain, duyệt khôi phục, chạy tác vụ nền).
   - `VIEWER` (`0900000005`): chỉ xem dữ liệu và xuất báo cáo CSV (`GET`); mọi yêu cầu ghi (`POST`/`PATCH`/`DELETE`) trả về `403`.
   - `LANDLORD` / `TENANT` bị chặn `403` ở API và chuyển hướng khỏi `/admin/**`.
2. **Ranh giới tài chính và đạo đức (bắt buộc):**
   - **Không dùng AI** để kết luận gian lận hay chấm điểm người dùng — chỉ áp dụng quy tắc định tính có ngưỡng minh bạch.
   - **Đối soát ngân hàng** không bao giờ tự đánh dấu đã nhận tiền hay kích hoạt giải ngân; case mơ hồ không tự ghép; mọi xử lý thủ công phải có lý do và ghi `audit_logs`.
   - **Theo dõi tiền lưu ký** chỉ xem và đối chiếu 3 lớp (sao kê mô phỏng vs RentFlow ghi nhận vs khoản chưa đối soát); không có nút chuyển/rút/giải ngân.
   - **Doanh thu** chỉ ghi nhận phí RentFlow thực sự được hưởng (tách `COLLECTED` và `RECEIVABLE`), không cộng tiền thuê hay tiền cọc.
   - **Không phân xử tranh chấp**, không đăng nhập thay người dùng, không đưa dữ liệu cá nhân/KYC lên blockchain.
3. **Xác thực bước hai (Passkey/MFA/OTP step-up):** thao tác nhạy cảm (`ADMIN_LOCK_USER`, `ADMIN_REVOKE_SESSION`, `ADMIN_UPDATE_ROLE`) yêu cầu mã xác thực bước hai dùng một lần qua `/api/auth/step-up`. `ALLOW_DEMO_STEP_UP_BYPASS` bị khóa cứng khi `NODE_ENV=production`.
4. **Tối thiểu dữ liệu cá nhân.** Số điện thoại luôn che bớt (`090***0002`). Không hiển thị CCCD. Không bao giờ trả khóa bí mật ví, `SESSION_SECRET`, hay `SUPABASE_SERVICE_ROLE_KEY`. Mọi bảng quản trị mới đều bật RLS khóa chặt cho `service_role`.
5. **Tiền là mô phỏng.** Mọi số tiền dùng số nguyên VND (`bigint` / chuỗi số nguyên), không dùng float; contract không giữ VND; payOS không phải tài khoản escrow.
6. **Chống CSRF & quản lý phiên:** mọi thao tác ghi kiểm tra header `Origin`; phiên quản trị lưu `jti` trong `admin_sessions`, hỗ trợ thu hồi ngay lập tức; tài khoản `LOCKED` bị chặn truy cập ở cả đăng nhập và phiên hiện hữu.
7. **Trực tiếp** bằng cách hỏi lại mỗi 5 giây (polling), dừng khi tab bị ẩn. Không dùng WebSocket.

## Đăng nhập admin

Trang `/admin/dang-nhap` hỗ trợ:
- Đăng nhập mật khẩu (`POST /api/auth/admin/password`) khi bật `DEMO_MODE` và cấu hình `DEMO_ADMIN_PASSWORD_HASH` (vào vai `OPERATOR` `0900000004`).
- Đăng nhập OTP bí mật (`DEMO_ADMIN_OTP`) qua `/api/auth/otp/verify` cho cả `0900000004` (`OPERATOR`) và `0900000005` (`VIEWER`).

## Các trang

| Đường dẫn | Nội dung |
|---|---|
| `/admin` | Tổng quan: 10 thẻ KPI bấm vào danh sách đã lọc và biểu đồ 30 ngày |
| `/admin/doi-soat` | Đối soát ngân hàng (CSV mô phỏng, preview, đối chiếu, xử lý thủ công có audit) |
| `/admin/giam-sat` | Giám sát giao dịch theo quy tắc có ngưỡng, xử lý cảnh báo và lịch sử |
| `/admin/luu-ky` | Theo dõi tiền lưu ký (chỉ xem, 3 lớp số dư, drill-down hợp đồng & giao dịch) |
| `/admin/doanh-thu` | Doanh thu phí RentFlow (tách đã thu / phải thu, tách khỏi tiền thuê & cọc) |
| `/admin/nguoi-dung`, `/admin/nguoi-dung/[id]` | Người dùng, phân quyền, KYC mô phỏng, tạo/cập nhật/khóa/mở khóa, lịch sử |
| `/admin/hop-dong`, `/admin/hop-dong/[id]` | Hợp đồng (gồm lọc sắp hết hạn ≤30 ngày) và tab Bất động sản/phòng |
| `/admin/thanh-toan` | Giao dịch (tiền thuê, tiền cọc, hoàn tiền, mã tham chiếu, liên kết Quỹ phí) |
| `/admin/on-chain` | Hàng đợi giao dịch Stellar, thử lại và bảng Quỹ phí XLM (Fee Pool) |
| `/admin/bao-mat` | Bảo mật & quản trị (RBAC, cấu hình an toàn, quản lý & thu hồi phiên) |
| `/admin/bao-cao` | Báo cáo tổng hợp theo khoảng thời gian và xuất CSV 8 nhóm dữ liệu |
| `/admin/truc-tiep` | Trực tiếp: người dùng đang hoạt động, sự kiện theo phút, dòng sự kiện |
| `/admin/nhat-ky` | Nhật ký kiểm toán (`audit_logs`) |
| `/admin/khoi-phuc` | Duyệt khôi phục tài khoản |
| `/admin/he-thong` | Tình trạng hệ thống, tác vụ nền |

## API

Tất cả `GET` trả `{ data: T }` theo `ok()` của `src/lib/api/http.ts`.

| Method | Đường dẫn | Quyền | Trả về / Chức năng |
|---|---|---|---|
| GET | `/api/admin/overview` | VIEW | `AdminOverviewDto` (gồm KPI bất động sản, lưu ký, doanh thu phí, đối soát, rủi ro) |
| GET | `/api/admin/reconciliation` | VIEW | Danh sách đợt sao kê và dòng đối soát đã lọc |
| POST | `/api/admin/reconciliation/preview` | OPERATE | Validate CSV sao kê mô phỏng và xem trước kết quả đối chiếu (chưa lưu) |
| POST | `/api/admin/reconciliation` | OPERATE | Lưu đợt sao kê (idempotent theo `file_hash`, nhập lặp không nhân đôi) |
| POST | `/api/admin/reconciliation/[id]/resolve` | OPERATE | Xử lý thủ công dòng lệch/thiếu/trùng/mơ hồ có lý do + ghi audit |
| GET | `/api/admin/risk` | VIEW | Danh sách cảnh báo rủi ro, quy tắc định tính và lịch sử xử lý |
| POST | `/api/admin/risk` | OPERATE | Chạy đánh giá lại quy tắc giám sát trên giao dịch hiện có |
| PATCH | `/api/admin/risk/[id]` | OPERATE | Cập nhật trạng thái cảnh báo (`OPEN`/`INVESTIGATING`/`RESOLVED`/`DISMISSED`) + lý do + lịch sử |
| GET | `/api/admin/escrow` | VIEW | Tổng hợp tiền lưu ký 3 lớp và danh sách drill-down (chỉ đọc, không có endpoint ghi) |
| GET | `/api/admin/revenue` | VIEW | Doanh thu phí RentFlow (tách `COLLECTED`/`RECEIVABLE`, tách khỏi cọc/thuê) |
| GET | `/api/admin/fee-pool` | VIEW | Quỹ phí XLM (số dư, phí đã dùng, cảnh báo thấp, bảng giao dịch có nguồn `TESTNET_VERIFIED`/`DEMO_FIXTURE`) |
| GET / POST | `/api/admin/users` | VIEW / OPERATE | Danh sách / tạo tài khoản người dùng hoặc quản trị viên |
| GET / PATCH | `/api/admin/users/[id]` | VIEW / OPERATE | Chi tiết / cập nhật hồ sơ, KYC mô phỏng, vai trò (`ADMIN_UPDATE_ROLE` step-up khi đổi vai) |
| POST | `/api/admin/users/[id]/lock` | OPERATE + step-up | Khóa / mở khóa tài khoản (`ADMIN_LOCK_USER`) + thu hồi phiên + ghi audit |
| GET | `/api/admin/properties` | VIEW | Danh sách bất động sản/phòng (trống/đã thuê/bảo trì) gắn hợp đồng |
| GET | `/api/admin/contracts` & `/[id]` | VIEW | Hợp đồng (hỗ trợ `?expiring=soon`) và chi tiết kỳ thuê/thanh toán |
| GET | `/api/admin/payments` & `/refunds` | VIEW | Giao dịch tiền thuê/cọc (`orderCode`) và danh sách hoàn cọc |
| GET | `/api/admin/security` | VIEW | Thông tin RBAC, trạng thái bảo mật môi trường và danh sách phiên quản trị |
| POST | `/api/admin/security/sessions/[id]/revoke` | OPERATE + step-up | Thu hồi phiên quản trị (`ADMIN_REVOKE_SESSION`) + ghi audit |
| GET | `/api/admin/reports` | VIEW | Tổng hợp số liệu 8 phân hệ theo khoảng ngày (`from`, `to`) khớp nguồn |
| GET | `/api/admin/reports/export?dataset=&from=&to=` | VIEW | Xuất CSV (chống CSV formula injection) + ghi `audit_logs` |
| POST | `/api/demo/seed-admin` | OPERATE / CRON_SECRET | Nạp dữ liệu demo Admin v2 (khóa chặt chỉ chạy với Supabase local) |
| GET / POST | `/api/admin/live`, `/onchain`, `/onchain/[id]/retry`, `/audit`, `/recovery`, `/recovery/[id]/approve`, `/health`, `/jobs/*` | VIEW / OPERATE | Các API vận hành sẵn có |

## Theo dõi hoạt động người dùng

- Đăng nhập (OTP, Passkey) và đăng xuất ghi `audit_logs` (`action = LOGIN | LOGOUT`).
- Mọi thao tác nghiệp vụ đã ghi `audit_logs`; API chuyển chúng thành `AdminEvent`.
- `profiles.last_active_at` cập nhật khi người dùng gọi API, gộp tối đa 1 lần mỗi phút để không ghi quá nhiều.
