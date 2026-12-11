import type { TourPlacement } from "@/components/app/tour/types";

export type AdminTourTabId =
  | "overview"
  | "live"
  | "doi-soat"
  | "giam-sat"
  | "luu-ky"
  | "doanh-thu"
  | "nguoi-dung"
  | "nguoi-dung-detail"
  | "hop-dong"
  | "hop-dong-detail"
  | "thanh-toan"
  | "on-chain"
  | "bao-cao"
  | "bao-mat"
  | "nhat-ky"
  | "khoi-phuc"
  | "he-thong";

export type AdminTourStep = {
  id: string;
  target: string;
  fallbackTargets?: string[];
  title: string;
  body: string;
  tip?: string;
  placement?: TourPlacement;
};

export type AdminTourDefinition = {
  tabId: AdminTourTabId;
  tabLabel: string;
  steps: readonly AdminTourStep[];
};

const HELP_BUTTON_STEP = (tabId: AdminTourTabId, tabLabel: string, extraTip: string): AdminTourStep => ({
  id: `${tabId}-help-button`,
  target: '[data-admin-tour="topbar-help"]',
  title: `Xem lại hướng dẫn "${tabLabel}" bất cứ lúc nào`,
  body: `Mỗi tab quản trị đều có bộ hướng dẫn riêng. Bấm nút dấu hỏi (?) trên thanh công cụ bất cứ khi nào cần xem lại từng bước.`,
  tip: extraTip,
  placement: "bottom",
});

export const ADMIN_TOURS: Record<AdminTourTabId, AdminTourDefinition> = {
  overview: {
    tabId: "overview",
    tabLabel: "Tổng quan",
    steps: [
      {
        id: "overview-sidebar",
        target: '[data-admin-tour="sidebar-nav"]',
        fallbackTargets: ['[data-admin-tour="mobile-nav-trigger"]', '[data-admin-tour="topbar-help"]'],
        title: "Thanh điều hướng 4 nhóm quản trị",
        body: "Toàn bộ 15 phân hệ được gom thành 4 nhóm: Bảng điều khiển, Tài chính & Rủi ro, Theo dõi vận hành và Quản trị & Báo cáo. Bạn có thể thu gọn thanh bên để mở rộng không gian bảng.",
        tip: "Mỗi mục trong thanh bên đều có hướng dẫn từng bước riêng.",
        placement: "right",
      },
      {
        id: "overview-kpis",
        target: '[data-admin-tour="overview-kpis"]',
        title: "Thẻ KPI nối dữ liệu thật — bấm để lọc ngay",
        body: "Các thẻ KPI đọc trực tiếp từ cơ sở dữ liệu (không hard-code). Bấm vào bất kỳ thẻ nào (Người dùng, Hợp đồng, Tiền lưu ký, Doanh thu phí, Đối soát lệch, Cảnh báo rủi ro...) để đi thẳng vào danh sách đã lọc tương ứng.",
        tip: "Mọi số tiền VND hiển thị trong bản demo đều là dữ liệu mô phỏng.",
        placement: "bottom",
      },
      {
        id: "overview-finance",
        target: '[data-admin-tour="overview-finance"]',
        fallbackTargets: ['[data-admin-tour="overview-kpis"]'],
        title: "Tách bạch lưu ký, doanh thu phí và rủi ro",
        body: "Hàng chỉ số tài chính tách riêng tiền cọc lưu ký, doanh thu phí nền tảng RentFlow, chênh lệch đối soát chưa xử lý và cảnh báo rủi ro đang mở để tránh nhầm dòng tiền.",
        placement: "top",
      },
      {
        id: "overview-charts",
        target: '[data-admin-tour="overview-charts"]',
        title: "Biểu đồ xu hướng 30 ngày & cơ cấu trạng thái",
        body: "Rê chuột lên từng biểu đồ để xem chi tiết số liệu theo ngày: tăng trưởng người dùng, hợp đồng mới, dòng tiền thanh toán mô phỏng và tỷ lệ ghi chứng cứ on-chain.",
        placement: "top",
      },
      HELP_BUTTON_STEP(
        "overview",
        "Tổng quan",
        "Gợi ý luồng demo nhanh: bấm thẻ Chênh lệch đối soát để bắt đầu kiểm tra sao kê ngân hàng.",
      ),
    ],
  },

  live: {
    tabId: "live",
    tabLabel: "Trực tiếp",
    steps: [
      {
        id: "live-controls",
        target: '[data-admin-tour="live-controls"]',
        title: "Cập nhật trực tiếp mỗi 5 giây (có thể tạm dừng)",
        body: "Hệ thống tự động hỏi lại máy chủ mỗi 5 giây khi tab đang mở và tự tạm dừng khi bạn chuyển tab trình duyệt. Bấm nút Tạm dừng để giữ nguyên màn hình khi cần đọc kỹ sự kiện.",
        placement: "bottom",
      },
      {
        id: "live-metrics",
        target: '[data-admin-tour="live-metrics"]',
        title: "Người dùng đang hoạt động & hàng đợi on-chain",
        body: "Theo dõi số tài khoản có thao tác trong 5 phút gần nhất cùng số lượng giao dịch đang chờ gửi, đã gửi hoặc gặp lỗi trên hàng đợi Stellar Testnet.",
        placement: "bottom",
      },
      {
        id: "live-chart",
        target: '[data-admin-tour="live-chart"]',
        title: "Biểu đồ mật độ sự kiện theo phút",
        body: "Hiển thị nhịp độ phát sinh sự kiện trong 15 phút gần nhất giúp quản trị viên nhận diện nhanh thời điểm tăng đột biến lưu lượng.",
        placement: "top",
      },
      {
        id: "live-feed",
        target: '[data-admin-tour="live-feed"]',
        title: "Dòng sự kiện & bộ lọc theo nhóm hành động",
        body: "Lọc nhanh theo nhóm Đăng nhập, Hợp đồng, Thanh toán hoặc On-chain. Mọi số điện thoại đều được che bớt để bảo vệ dữ liệu cá nhân.",
        placement: "top",
      },
      HELP_BUTTON_STEP(
        "live",
        "Trực tiếp",
        "Mọi sự kiện hiển thị tại đây đều được lưu lâu dài trong tab Nhật ký kiểm toán.",
      ),
    ],
  },

  "doi-soat": {
    tabId: "doi-soat",
    tabLabel: "Đối soát ngân hàng",
    steps: [
      {
        id: "recon-upload",
        target: '[data-admin-tour="recon-upload"]',
        title: "Bước 1: Nhập sao kê CSV mô phỏng & Xem trước",
        body: "Chọn tệp CSV hoặc dán dữ liệu sao kê ngân hàng mô phỏng, sau đó bấm Xem trước để máy chủ kiểm tra định dạng và phân loại khớp/lệch trước khi ghi vào cơ sở dữ liệu.",
        tip: "Nhập lại cùng một tệp CSV sẽ tự phát hiện trùng (idempotent) và không sinh thêm bản ghi.",
        placement: "bottom",
      },
      {
        id: "recon-batches",
        target: '[data-admin-tour="recon-batches"]',
        fallbackTargets: ['[data-admin-tour="recon-upload"]'],
        title: "Bước 2: Theo dõi từng đợt sao kê đã nhập",
        body: "Mỗi lần lưu tạo một đợt đối soát có mã băm tệp và thống kê nhanh số dòng khớp, sai tiền, thiếu ở một phía, trùng hoặc mơ hồ. Bấm vào từng đợt để lọc riêng dòng của đợt đó.",
        placement: "bottom",
      },
      {
        id: "recon-filters",
        target: '[data-admin-tour="recon-filters"]',
        title: "Bước 3: Lọc nhanh các trường hợp sai lệch",
        body: "Tập trung xử lý các dòng Chờ xử lý hoặc lọc riêng Sai tiền, Thiếu trên RentFlow, Thiếu trên sao kê, Trùng lặp và Mơ hồ. Các case mơ hồ tuyệt đối không tự động ghép.",
        placement: "bottom",
      },
      {
        id: "recon-table",
        target: '[data-admin-tour="recon-table"]',
        title: "Bước 4: Xử lý thủ công có lý do & lưu kiểm toán",
        body: "Admin có quyền vận hành bấm Xử lý thủ công để ghi nhận kết luận và lý do vào nhật ký kiểm toán. Thao tác đối soát tuyệt đối KHÔNG tự đánh dấu đã nhận tiền hay kích hoạt giải ngân.",
        tip: "Sau khi lưu xử lý, tải lại trang vẫn giữ nguyên trạng thái và lý do đã ghi.",
        placement: "top",
      },
      HELP_BUTTON_STEP(
        "doi-soat",
        "Đối soát ngân hàng",
        "Sau khi xử lý lệch, hãy mở tab Tiền lưu ký để kiểm tra cột Chênh lệch chưa đối soát.",
      ),
    ],
  },

  "giam-sat": {
    tabId: "giam-sat",
    tabLabel: "Giám sát giao dịch",
    steps: [
      {
        id: "risk-header",
        target: '[data-admin-tour="risk-actions"]',
        title: "Giám sát bằng quy tắc định tính — không dùng AI",
        body: "Hệ thống phát hiện rủi ro hoàn toàn dựa trên quy tắc có ngưỡng rõ ràng (giao dịch trùng, lệch số tiền lớn, nhiều giao dịch liên tiếp, thất bại lặp, bất thường so với hợp đồng). Bấm Quét lại quy tắc để rà soát giao dịch mới.",
        tip: "Hệ thống không dùng AI để tự kết luận gian lận; quản trị viên luôn là người kiểm tra và quyết định.",
        placement: "bottom",
      },
      {
        id: "risk-summary",
        target: '[data-admin-tour="risk-summary"]',
        title: "Tổng hợp cảnh báo theo trạng thái & mức độ",
        body: "Nhìn nhanh số lượng cảnh báo Đang mở, Đang điều tra, Đã xử lý và các cảnh báo mức nghiêm trọng cao cần ưu tiên kiểm tra trước.",
        placement: "bottom",
      },
      {
        id: "risk-filters",
        target: '[data-admin-tour="risk-filters"]',
        title: "Bộ lọc trạng thái, mức độ và quy tắc kích hoạt",
        body: "Thu hẹp danh sách cảnh báo theo trạng thái xử lý, mức độ ưu tiên hoặc từng quy tắc cụ thể để phân công rà soát.",
        placement: "bottom",
      },
      {
        id: "risk-table",
        target: '[data-admin-tour="risk-table"]',
        title: "Mở chi tiết, xem ngưỡng & lưu lịch sử xử lý",
        body: "Bấm Xem & xử lý trên từng cảnh báo để xem bằng chứng ngưỡng kích hoạt, chuyển trạng thái kèm lý do bắt buộc và xem toàn bộ lịch sử ai xử lý, vào lúc nào.",
        placement: "top",
      },
      HELP_BUTTON_STEP(
        "giam-sat",
        "Giám sát giao dịch",
        "Tài khoản VIEWER chỉ xem cảnh báo và lịch sử; chỉ tài khoản OPERATOR mới cập nhật được trạng thái.",
      ),
    ],
  },

  "luu-ky": {
    tabId: "luu-ky",
    tabLabel: "Tiền lưu ký",
    steps: [
      {
        id: "escrow-notice",
        target: '[data-admin-tour="escrow-notice"]',
        title: "Khu vực chỉ theo dõi — không có quyền rút/chuyển tiền",
        body: "Admin chỉ theo dõi số dư lưu ký mô phỏng và đối chiếu chênh lệch; trang này tuyệt đối không có nút chuyển tiền, rút tiền hay giải ngân. payOS chỉ tạo mã thanh toán, không phải tài khoản escrow.",
        placement: "bottom",
      },
      {
        id: "escrow-three-way",
        target: '[data-admin-tour="escrow-three-way"]',
        title: "Phân tách 3 lớp số dư đối chiếu",
        body: "So sánh trực quan 3 con số độc lập: (1) Số dư theo sao kê ngân hàng mô phỏng, (2) Số RentFlow ghi nhận trên sổ cái, và (3) Khoản chênh lệch chưa đối soát.",
        tip: "Mọi con số đều dùng số nguyên VND, không dùng số thực dấu phẩy động.",
        placement: "bottom",
      },
      {
        id: "escrow-breakdown",
        target: '[data-admin-tour="escrow-breakdown"]',
        title: "Chi tiết cọc đang giữ, tiền thuê, chờ xử lý & nghĩa vụ hoàn trả",
        body: "Theo dõi riêng từng cấu phần dòng tiền: tiền cọc đang giữ, tiền thuê chuyển tiếp, tổng tiền vào/ra, khoản đang chờ xác nhận và nghĩa vụ phải hoàn trả cho các bên.",
        placement: "top",
      },
      {
        id: "escrow-drilldown",
        target: '[data-admin-tour="escrow-drilldown"]',
        title: "Drill-down xuống từng hợp đồng & giao dịch liên quan",
        body: "Chuyển qua lại giữa tab Hợp đồng lưu ký và Giao dịch / biên lai để lần từ con số tổng xuống từng mã tham chiếu và hợp đồng cụ thể.",
        placement: "top",
      },
      HELP_BUTTON_STEP(
        "luu-ky",
        "Tiền lưu ký",
        "Tiền lưu ký ở đây được tách hoàn toàn khỏi tab Doanh thu phí của RentFlow.",
      ),
    ],
  },

  "doanh-thu": {
    tabId: "doanh-thu",
    tabLabel: "Doanh thu phí",
    steps: [
      {
        id: "revenue-separation",
        target: '[data-admin-tour="revenue-separation"]',
        title: "Không cộng tiền thuê hay tiền cọc vào doanh thu",
        body: "Doanh thu RentFlow chỉ tính đúng phần phí dịch vụ nền tảng được hưởng. Tiền cọc và tiền thuê nhà của chủ nhà/người thuê được hiển thị tách biệt hoàn toàn để đối chiếu minh bạch.",
        placement: "bottom",
      },
      {
        id: "revenue-summary",
        target: '[data-admin-tour="revenue-summary"]',
        title: "Tách bạch khoản Đã thu và Phải thu",
        body: "Phân biệt rõ tổng phí đã thu thực tế (COLLECTED) với khoản phí phát sinh nhưng chưa thu (RECEIVABLE), cùng đối chiếu dòng tiền lưu ký nằm ngoài doanh thu.",
        placement: "bottom",
      },
      {
        id: "revenue-breakdown",
        target: '[data-admin-tour="revenue-breakdown"]',
        fallbackTargets: ['[data-admin-tour="revenue-summary"]'],
        title: "Cơ cấu theo loại phí có dữ liệu thật",
        body: "Chỉ hiển thị các loại phí thực sự có bút toán trong cơ sở dữ liệu (ví dụ phí giao dịch hoặc gói thuê bao nếu phát sinh), không dựng con số giả.",
        placement: "top",
      },
      {
        id: "revenue-ledger",
        target: '[data-admin-tour="revenue-ledger"]',
        title: "Sổ chi tiết từng bút toán phí nền tảng",
        body: "Tra cứu từng khoản phí kèm mô tả, hợp đồng liên quan, số tiền VND nguyên và trạng thái Đã thu / Phải thu.",
        placement: "top",
      },
      HELP_BUTTON_STEP(
        "doanh-thu",
        "Doanh thu phí",
        "Bạn có thể xuất file CSV doanh thu phí từ tab Báo cáo.",
      ),
    ],
  },

  "nguoi-dung": {
    tabId: "nguoi-dung",
    tabLabel: "Người dùng",
    steps: [
      {
        id: "users-header",
        target: '[data-admin-tour="users-header"]',
        title: "Quản lý tài khoản & phân quyền",
        body: "Theo dõi toàn bộ Chủ nhà, Người thuê và Quản trị viên (OPERATOR / VIEWER). Admin vận hành có thể tạo tài khoản mới có kiểm tra quyền ở máy chủ và ghi nhật ký.",
        placement: "bottom",
      },
      {
        id: "users-filters",
        target: '[data-admin-tour="users-filters"]',
        title: "Tìm kiếm & lọc theo vai trò",
        body: "Tìm nhanh theo tên hoặc lọc riêng Chủ nhà, Người thuê, Quản trị viên. Số điện thoại trong bảng luôn được che bớt để giảm lộ dữ liệu cá nhân.",
        placement: "bottom",
      },
      {
        id: "users-table",
        target: '[data-admin-tour="users-table"]',
        title: "Trạng thái tài khoản, KYC mô phỏng & hồ sơ chi tiết",
        body: "Xem trạng thái hoạt động/bị khóa, trạng thái KYC mô phỏng và bấm vào tên người dùng để mở hồ sơ chi tiết, cập nhật hoặc khóa/mở khóa có xác thực bước hai.",
        placement: "top",
      },
      HELP_BUTTON_STEP(
        "nguoi-dung",
        "Người dùng",
        "Dữ liệu cá nhân và trạng thái KYC chỉ lưu ở cơ sở dữ liệu nội bộ, không đưa lên blockchain.",
      ),
    ],
  },

  "nguoi-dung-detail": {
    tabId: "nguoi-dung-detail",
    tabLabel: "Chi tiết người dùng",
    steps: [
      {
        id: "user-detail-header",
        target: '[data-admin-tour="user-detail-header"]',
        title: "Thông tin tài khoản & địa chỉ ví custody",
        body: "Xem vai trò, trạng thái hoạt động, trạng thái KYC mô phỏng và địa chỉ công khai của ví custody (tuyệt đối không hiển thị khóa bí mật).",
        placement: "bottom",
      },
      {
        id: "user-detail-actions",
        target: '[data-admin-tour="user-detail-actions"]',
        fallbackTargets: ['[data-admin-tour="user-detail-header"]'],
        title: "Cập nhật hồ sơ, KYC & khóa/mở khóa có bước hai",
        body: "Thao tác khóa/mở khóa tài khoản hoặc đổi phân quyền quản trị yêu cầu xác thực bước hai (Passkey/OTP) và lý do bắt buộc, đồng thời thu hồi phiên đang mở nếu khóa.",
        placement: "bottom",
      },
      {
        id: "user-detail-activity",
        target: '[data-admin-tour="user-detail-activity"]',
        fallbackTargets: ['[data-admin-tour="user-detail-header"]'],
        title: "Lịch sử hoạt động & hợp đồng liên quan",
        body: "Theo dõi tần suất hoạt động gần đây và dòng lịch sử các thao tác gắn với tài khoản này.",
        placement: "top",
      },
      HELP_BUTTON_STEP(
        "nguoi-dung-detail",
        "Chi tiết người dùng",
        "Mọi thay đổi trên hồ sơ người dùng đều được ghi vào Nhật ký kiểm toán.",
      ),
    ],
  },

  "hop-dong": {
    tabId: "hop-dong",
    tabLabel: "Bất động sản & Hợp đồng",
    steps: [
      {
        id: "contracts-tabs",
        target: '[data-admin-tour="contracts-tabs"]',
        title: "Chuyển giữa Hợp đồng và Bất động sản / Phòng",
        body: "Quản lý cả hai góc nhìn trên cùng một màn hình: danh sách hợp đồng thuê nhà và trạng thái từng phòng (Đang thuê, Phòng trống, Bảo trì).",
        placement: "bottom",
      },
      {
        id: "contracts-expiring",
        target: '[data-admin-tour="contracts-expiring"]',
        fallbackTargets: ['[data-admin-tour="contracts-tabs"]'],
        title: "Lọc hợp đồng sắp hết hạn trong ≤30 ngày",
        body: "Bật nhanh bộ lọc Sắp hết hạn để rà soát các hợp đồng chuẩn bị đáo hạn, chuẩn bị quy trình gia hạn hoặc tất toán hoàn cọc hai bên.",
        placement: "bottom",
      },
      {
        id: "contracts-filters",
        target: '[data-admin-tour="contracts-filters"]',
        fallbackTargets: ['[data-admin-tour="contracts-table"]'],
        title: "Tìm kiếm phòng & lọc trạng thái",
        body: "Lọc nhanh theo trạng thái hợp đồng (Chờ xác nhận, Đang hiệu lực, Đã kết thúc) hoặc theo trạng thái phòng trống/đã thuê.",
        placement: "bottom",
      },
      {
        id: "contracts-table",
        target: '[data-admin-tour="contracts-table"]',
        title: "Mở chi tiết hợp đồng để xem kỳ thuê & thanh toán",
        body: "Bấm vào tên phòng để xem chi tiết cọc, lịch 12 kỳ thuê, khoản quá hạn và lịch sử thanh toán (Admin chỉ xem, không tự thay đổi trạng thái nghiệp vụ).",
        placement: "top",
      },
      HELP_BUTTON_STEP(
        "hop-dong",
        "Bất động sản & Hợp đồng",
        "Hợp đồng tranh chấp chỉ chốt khi Chủ nhà và Người thuê cùng xác nhận một số tiền.",
      ),
    ],
  },

  "hop-dong-detail": {
    tabId: "hop-dong-detail",
    tabLabel: "Chi tiết hợp đồng",
    steps: [
      {
        id: "contract-detail-header",
        target: '[data-admin-tour="contract-detail-header"]',
        title: "Tổng quan hợp đồng (chế độ chỉ xem)",
        body: "Hiển thị thông tin phòng, thời hạn, mức thuê/cọc và hai bên tham gia. Quản trị viên theo dõi minh bạch nhưng không tự can thiệp điều khoản hay phân xử tranh chấp.",
        placement: "bottom",
      },
      {
        id: "contract-detail-periods",
        target: '[data-admin-tour="contract-detail-periods"]',
        fallbackTargets: ['[data-admin-tour="contract-detail-header"]'],
        title: "Lịch kỳ thuê, tiền cọc & thanh toán",
        body: "Kiểm tra tiến độ từng kỳ thuê hàng tháng, ngày đến hạn, khoản nộp thiếu/quá hạn và trạng thái tiền cọc của hợp đồng.",
        placement: "top",
      },
      HELP_BUTTON_STEP(
        "hop-dong-detail",
        "Chi tiết hợp đồng",
        "Dùng liên kết quay lại danh sách để kiểm tra các hợp đồng khác hoặc tab Phòng trống.",
      ),
    ],
  },

  "thanh-toan": {
    tabId: "thanh-toan",
    tabLabel: "Giao dịch & Thanh toán",
    steps: [
      {
        id: "payments-tabs",
        target: '[data-admin-tour="payments-tabs"]',
        title: "Tách giao dịch Thuê/Cọc và danh sách Hoàn cọc",
        body: "Chuyển nhanh giữa lịch sử thu tiền thuê/tiền cọc và các yêu cầu hoàn cọc; bên cạnh có lối tắt sang mục Quỹ phí mạng lưới & On-chain.",
        placement: "bottom",
      },
      {
        id: "payments-filters",
        target: '[data-admin-tour="payments-filters"]',
        fallbackTargets: ['[data-admin-tour="payments-table"]'],
        title: "Tìm theo mã tham chiếu & lọc trạng thái",
        body: "Tra cứu nhanh theo mã tham chiếu giao dịch, tên phòng hoặc lọc theo trạng thái Đang chờ, Đã xác nhận, Nộp thiếu, Thất bại.",
        placement: "bottom",
      },
      {
        id: "payments-table",
        target: '[data-admin-tour="payments-table"]',
        title: "Bảng giao dịch chi tiết kèm mã tham chiếu",
        body: "Đối chiếu mã tham chiếu, loại giao dịch (tiền cọc / tiền thuê), số tiền VND nguyên (mô phỏng), phương thức và thời điểm xác nhận.",
        placement: "top",
      },
      HELP_BUTTON_STEP(
        "thanh-toan",
        "Giao dịch & Thanh toán",
        "Mã tham chiếu ở bảng này chính là khóa đối chiếu với sao kê CSV ở tab Đối soát ngân hàng.",
      ),
    ],
  },

  "on-chain": {
    tabId: "on-chain",
    tabLabel: "On-chain & Quỹ phí",
    steps: [
      {
        id: "onchain-counters",
        target: '[data-admin-tour="onchain-counters"]',
        title: "Bộ đếm trạng thái hàng đợi Stellar Testnet",
        body: "Bấm vào từng thẻ (Tất cả, PENDING, SUBMITTED, CONFIRMED, FAILED) để lọc nhanh các giao dịch ghi bằng chứng hợp đồng lên Soroban.",
        placement: "bottom",
      },
      {
        id: "onchain-list",
        target: '[data-admin-tour="onchain-list"]',
        title: "Hàng đợi giao dịch & nút Thử lại khi FAILED",
        body: "Mỗi giao dịch đã xác nhận đều có liên kết mở trực tiếp trên Stellar Expert. Giao dịch lỗi sẽ hiện chi tiết nguyên nhân và nút Thử lại để đưa lại vào hàng đợi.",
        tip: "Dữ liệu trên chuỗi chỉ có mã băm có muối, số tiền, trạng thái — không có dữ liệu cá nhân.",
        placement: "top",
      },
      {
        id: "feepool-summary",
        target: '[data-admin-tour="feepool-summary"]',
        fallbackTargets: ['[data-admin-tour="onchain-list"]'],
        title: "Quỹ phí XLM (Fee Pool) cho CAP-15 Fee-Bump",
        body: "Theo dõi số dư quỹ phí XLM của nền tảng, tổng phí đã dùng và cảnh báo khi số dư xuống dưới ngưỡng an toàn để đảm bảo người dùng cuối không phải tự mua XLM.",
        placement: "top",
      },
      {
        id: "feepool-table",
        target: '[data-admin-tour="feepool-table"]',
        fallbackTargets: ['[data-admin-tour="feepool-summary"]', '[data-admin-tour="onchain-list"]'],
        title: "Minh bạch nguồn dữ liệu: Testnet thật vs Fixture",
        body: "Bảng chi tiết gắn nhãn rõ từng dòng: TESTNET_VERIFIED là giao dịch thật có hash xác minh trên Stellar Testnet; DEMO_FIXTURE là dữ liệu nạp Friendbot mô phỏng, không dựng hash giả.",
        placement: "top",
      },
      HELP_BUTTON_STEP(
        "on-chain",
        "On-chain & Quỹ phí",
        "Khi hàng đợi có giao dịch chờ, trang tự làm mới mỗi 10 giây.",
      ),
    ],
  },

  "bao-cao": {
    tabId: "bao-cao",
    tabLabel: "Báo cáo & Xuất CSV",
    steps: [
      {
        id: "reports-range",
        target: '[data-admin-tour="reports-range"]',
        title: "Chọn khoảng thời gian đồng bộ số liệu",
        body: "Thiết lập ngày bắt đầu và ngày kết thúc rồi bấm Áp dụng. Toàn bộ số tổng và tệp CSV tải về sẽ lọc nhất quán theo đúng khoảng thời gian này.",
        placement: "bottom",
      },
      {
        id: "reports-summary",
        target: '[data-admin-tour="reports-summary"]',
        title: "Số tổng đối khớp trực tiếp dữ liệu nguồn",
        body: "Tổng hợp theo thời gian thực các chỉ số người dùng, bất động sản, hợp đồng, giao dịch, tiền lưu ký, đối soát, doanh thu phí và cảnh báo rủi ro.",
        placement: "bottom",
      },
      {
        id: "reports-export",
        target: '[data-admin-tour="reports-export"]',
        title: "Xuất CSV theo quyền cho đủ 8 phân hệ",
        body: "Bấm Xuất CSV ở từng nhóm dữ liệu để tải tệp chuẩn UTF-8 (đã chống CSV formula injection). Mỗi lượt xuất đều được kiểm quyền ở server và lưu vào Nhật ký kiểm toán.",
        placement: "top",
      },
      HELP_BUTTON_STEP(
        "bao-cao",
        "Báo cáo & Xuất CSV",
        "Cả tài khoản OPERATOR và VIEWER đều có quyền xem báo cáo và xuất CSV.",
      ),
    ],
  },

  "bao-mat": {
    tabId: "bao-mat",
    tabLabel: "Bảo mật & Phiên",
    steps: [
      {
        id: "security-posture",
        target: '[data-admin-tour="security-posture"]',
        title: "Trạng thái bảo mật hệ thống & phân tách môi trường",
        body: "Kiểm tra nhanh cấu hình an toàn: bật kiểm quyền RBAC + RLS, khóa test bypass ở môi trường production và giữ khóa service_role hoàn toàn ở phía máy chủ.",
        placement: "bottom",
      },
      {
        id: "security-rbac",
        target: '[data-admin-tour="security-rbac"]',
        title: "Phân tách quyền Xem (VIEWER) và Vận hành (OPERATOR)",
        body: "Hiển thị rõ quyền của phiên hiện tại và ma trận giới hạn giữa tài khoản chỉ xem/kiểm toán với tài khoản vận hành có xác thực bước hai.",
        placement: "bottom",
      },
      {
        id: "security-sessions",
        target: '[data-admin-tour="security-sessions"]',
        title: "Quản lý & thu hồi phiên quản trị đang hoạt động",
        body: "Theo dõi danh sách phiên đăng nhập quản trị kèm IP đã che bớt. Admin vận hành có thể thu hồi ngay một phiên bất thường (yêu cầu bước hai và ghi audit).",
        placement: "top",
      },
      HELP_BUTTON_STEP(
        "bao-mat",
        "Bảo mật & Phiên",
        "Phiên bị thu hồi sẽ mất quyền truy cập ngay ở lần gọi API tiếp theo.",
      ),
    ],
  },

  "nhat-ky": {
    tabId: "nhat-ky",
    tabLabel: "Nhật ký kiểm toán",
    steps: [
      {
        id: "audit-filters",
        target: '[data-admin-tour="audit-filters"]',
        title: "Tìm kiếm & lọc theo mã hành động kiểm toán",
        body: "Lọc theo từ khóa tự do hoặc chọn mã hành động cụ thể (ví dụ ADMIN_RECONCILIATION_RESOLVE, ADMIN_RISK_UPDATE, ADMIN_REPORT_EXPORT, LOGIN...) để truy vết nhanh.",
        placement: "bottom",
      },
      {
        id: "audit-timeline",
        target: '[data-admin-tour="audit-timeline"]',
        title: "Dòng thời gian theo ngày (giờ Việt Nam)",
        body: "Mọi thao tác nhạy cảm của quản trị viên được đánh dấu nổi bật với nhãn Quản trị, kèm người thực hiện (đã che SĐT), thời điểm chính xác và lý do/ngữ cảnh.",
        placement: "top",
      },
      HELP_BUTTON_STEP(
        "nhat-ky",
        "Nhật ký kiểm toán",
        "Dùng tab này để đối chiếu bằng chứng sau khi xử lý đối soát hoặc cảnh báo rủi ro.",
      ),
    ],
  },

  "khoi-phuc": {
    tabId: "khoi-phuc",
    tabLabel: "Khôi phục tài khoản",
    steps: [
      {
        id: "recovery-header",
        target: '[data-admin-tour="recovery-header"]',
        title: "Danh sách yêu cầu khôi phục chờ duyệt",
        body: "Hiển thị các tài khoản mất thiết bị Passkey đã qua bước OTP và eKYC mô phỏng đang chờ quản trị viên phê duyệt.",
        placement: "bottom",
      },
      {
        id: "recovery-list",
        target: '[data-admin-tour="recovery-list"]',
        title: "Quy trình duyệt hai bước an toàn",
        body: "Kiểm tra thông tin tài khoản (SĐT đã che), bấm Duyệt và xác nhận lần hai để thu hồi Passkey cũ, cho phép người dùng đăng ký thiết bị mới và tự động lưu audit.",
        placement: "top",
      },
      HELP_BUTTON_STEP(
        "khoi-phuc",
        "Khôi phục tài khoản",
        "Chỉ tài khoản OPERATOR có quyền duyệt yêu cầu; tài khoản VIEWER chỉ được xem.",
      ),
    ],
  },

  "he-thong": {
    tabId: "he-thong",
    tabLabel: "Hệ thống",
    steps: [
      {
        id: "system-health",
        target: '[data-admin-tour="system-health"]',
        title: "Giám sát sức khỏe hạ tầng & số dư ví vận hành",
        body: "Kiểm tra độ trễ cơ sở dữ liệu, trạng thái Stellar RPC, liên kết Smart Contract, số dư XLM testnet của ví nền tảng/oracle và số giao dịch tồn đọng trong hàng đợi.",
        placement: "bottom",
      },
      {
        id: "system-mode",
        target: '[data-admin-tour="system-mode"]',
        title: "Xác nhận chế độ vận hành hiện tại",
        body: "Hiển thị rõ hệ thống đang chạy ở chế độ Demo và phương thức thanh toán mô phỏng để tránh nhầm lẫn với môi trường tiền thật.",
        placement: "top",
      },
      {
        id: "system-jobs",
        target: '[data-admin-tour="system-jobs"]',
        title: "Kích hoạt thủ công tác vụ nền",
        body: "Admin vận hành có thể chạy tay tác vụ Quét kỳ thuê quá hạn hoặc Đẩy hàng đợi on-chain bất cứ khi nào cần kiểm tra, kết quả phản hồi ngay trên màn hình.",
        placement: "top",
      },
      HELP_BUTTON_STEP(
        "he-thong",
        "Hệ thống",
        "Trang tự động cập nhật tình trạng dịch vụ mỗi 30 giây.",
      ),
    ],
  },
};

export function resolveAdminTourTab(pathname: string | null | undefined): AdminTourTabId {
  if (!pathname) return "overview";
  const clean = pathname.replace(/\/+$/, "") || "/admin";
  if (clean === "/admin") return "overview";
  if (clean === "/admin/truc-tiep") return "live";
  if (clean === "/admin/doi-soat") return "doi-soat";
  if (clean === "/admin/giam-sat") return "giam-sat";
  if (clean === "/admin/luu-ky") return "luu-ky";
  if (clean === "/admin/doanh-thu") return "doanh-thu";
  if (clean === "/admin/nguoi-dung") return "nguoi-dung";
  if (clean.startsWith("/admin/nguoi-dung/")) return "nguoi-dung-detail";
  if (clean === "/admin/hop-dong") return "hop-dong";
  if (clean.startsWith("/admin/hop-dong/")) return "hop-dong-detail";
  if (clean === "/admin/thanh-toan") return "thanh-toan";
  if (clean === "/admin/on-chain") return "on-chain";
  if (clean === "/admin/bao-cao") return "bao-cao";
  if (clean === "/admin/bao-mat") return "bao-mat";
  if (clean === "/admin/nhat-ky") return "nhat-ky";
  if (clean === "/admin/khoi-phuc") return "khoi-phuc";
  if (clean === "/admin/he-thong") return "he-thong";
  return "overview";
}
