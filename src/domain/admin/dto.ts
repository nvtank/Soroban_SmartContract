/**
 * Hợp đồng dữ liệu của bảng điều khiển quản trị (admin).
 * API (src/app/api/admin/**) trả đúng các kiểu này; giao diện (src/app/(admin)/**) chỉ đọc các kiểu này.
 *
 * Nguyên tắc (docs/ADMIN_API.md):
 * - Admin KHÔNG phân xử tranh chấp, KHÔNG giải ngân / rút / chuyển tiền lưu ký,
 *   KHÔNG dùng thao tác đối soát để tự đánh dấu đã nhận tiền.
 * - Mọi thao tác quản trị nhạy cảm kiểm quyền ở máy chủ (tách quyền xem VIEWER và quyền xử lý OPERATOR),
 *   xác thực bước hai (Passkey/MFA) khi cần và ghi audit_logs.
 * - Số điện thoại luôn che bớt; tiền VND dùng số nguyên chuỗi (MoneyString), không dùng float.
 * - Không dùng AI tự kết luận gian lận.
 */
import type { AccountStatus, AdminScope, IsoDateTime, KycStatus, MoneyString, UserRole } from "@/domain/dto";
import type {
  ContractStatus,
  DepositStatus,
  DisputeStatus,
  OnchainTxStatus,
  PaymentStatus,
  RentStatus,
} from "@/domain/states";

/** Một điểm của chuỗi theo ngày. */
export type DailyPoint = { date: string /* YYYY-MM-DD */; value: number };
/** Một điểm của chuỗi theo phút (biểu đồ trực tiếp). */
export type MinutePoint = { at: IsoDateTime; value: number };

export type AdminKpis = {
  users: { total: number; landlords: number; tenants: number; newLast7d: number; activeLast24h: number };
  contracts: { total: number; byStatus: Record<ContractStatus, number>; expiringSoon?: number };
  deposits: { byStatus: Record<DepositStatus, number>; heldAmount: MoneyString /* mô phỏng */ };
  rent: {
    byStatus: Record<RentStatus, number>;
    overdueAmount: MoneyString;
    collectedLast30d: MoneyString;
  };
  disputes: { byStatus: Record<DisputeStatus, number> };
  payments: { byStatus: Record<PaymentStatus, number>; simulatedShare: number /* 0..1 */ };
  onchain: { byStatus: Record<OnchainTxStatus, number>; successRate: number /* 0..1, 30 ngày */ };
  recovery: { pending: number };
  properties?: { total: number; occupied: number; vacant: number; maintenance: number };
  escrow?: {
    recordedBalance: MoneyString;
    bankStatementBalance: MoneyString;
    unreconciledAmount: MoneyString;
    refundObligation: MoneyString;
  };
  revenue?: {
    collectedTotal: MoneyString;
    receivableTotal: MoneyString;
  };
  risk?: {
    openAlerts: number;
    highCriticalOpen: number;
  };
  reconciliation?: {
    batches: number;
    pendingDiscrepancies: number;
  };
};

export type AdminOverviewDto = {
  kpis: AdminKpis;
  /** 30 ngày gần nhất, đủ 30 điểm (ngày không có dữ liệu = 0). */
  series: {
    newUsers: DailyPoint[];
    newContracts: DailyPoint[];
    paymentsAmount: DailyPoint[]; // VND, mô phỏng
    onchainConfirmed: DailyPoint[];
    onchainFailed: DailyPoint[];
    logins: DailyPoint[];
  };
  generatedAt: IsoDateTime;
};

export type AdminEventAction =
  | "LOGIN"
  | "LOGOUT"
  | "CONTRACT_CREATED"
  | "CONTRACT_CONFIRMED"
  | "PAYMENT_CREATED"
  | "PAYMENT_SETTLED"
  | "REFUND_REQUESTED"
  | "REFUND_APPROVED"
  | "DEDUCTION_PROPOSED"
  | "DEDUCTION_RESPONDED"
  | "DISPUTE_OPENED"
  | "DISPUTE_RESOLVED"
  | "DUE_EXTENDED"
  | "ONCHAIN_CONFIRMED"
  | "ONCHAIN_FAILED"
  | "RECOVERY_REQUESTED"
  | "RECOVERY_APPROVED"
  | "ADMIN_ACTION"
  | "OTHER";

export type AdminEvent = {
  id: string;
  at: IsoDateTime;
  action: AdminEventAction;
  /** Tên hiển thị đã rút gọn, ví dụ "Trần T. Bình"; null với hệ thống. */
  actorLabel: string | null;
  actorRole: UserRole | "SYSTEM";
  actorId: string | null;
  target: {
    type: "contract" | "payment" | "onchain" | "user" | "recovery";
    id: string;
    label: string;
  } | null;
  /** Một câu mô tả ngắn tiếng Việt. */
  summary: string;
};

export type AdminLiveDto = {
  now: IsoDateTime;
  /** Người dùng có hoạt động trong 5 phút gần nhất. */
  activeUsers: number;
  /** 60 điểm, mỗi phút một điểm: số người dùng hoạt động trong phút đó. */
  activeSeries: MinutePoint[];
  /** 60 điểm, mỗi phút: số sự kiện. */
  eventSeries: MinutePoint[];
  /** Sự kiện mới nhất trước, tối đa 30. Dùng `since` để chỉ lấy sự kiện mới. */
  events: AdminEvent[];
  queue: { pending: number; submitted: number; failed: number };
};

export type Page<T> = { items: T[]; total: number; page: number; pageSize: number };

export type AdminUserRow = {
  id: string;
  fullName: string | null;
  phoneMasked: string; // "090***0002"
  role: UserRole;
  accountStatus?: AccountStatus;
  kycStatus?: KycStatus;
  kycNote?: string | null;
  adminScope?: AdminScope;
  lockedReason?: string | null;
  lockedAt?: IsoDateTime | null;
  createdAt: IsoDateTime;
  lastActiveAt: IsoDateTime | null;
  contractCount: number;
  hasPasskey: boolean;
  walletPublicKey: string | null; // địa chỉ công khai, không bao giờ có khóa bí mật
};

export type AdminUserDetailDto = AdminUserRow & {
  contracts: AdminContractRow[];
  recentEvents: AdminEvent[];
  activityByDay: DailyPoint[]; // 30 ngày
};

export type AdminContractRow = {
  id: string;
  roomLabel: string;
  status: ContractStatus;
  depositStatus: DepositStatus;
  disputeStatus: DisputeStatus;
  landlordId?: string;
  landlordLabel: string;
  landlordPhoneMasked?: string;
  tenantId?: string | null;
  tenantLabel: string | null;
  tenantPhoneMasked?: string | null;
  tenantPhoneInvitedMasked?: string | null;
  rentAmount: MoneyString;
  depositAmount: MoneyString;
  overduePeriods: number;
  onchain: { confirmed: number; total: number };
  startDate?: string;
  endDate?: string;
  daysUntilEnd?: number | null;
  isExpiringSoon?: boolean;
  createdAt: IsoDateTime;
};

export type AdminContractDetailDto = AdminContractRow & {
  periods: {
    periodNo: number;
    dueDate: string;
    amountDue: MoneyString;
    amountPaid: MoneyString;
    lateFee: MoneyString;
    status: RentStatus;
  }[];
  payments: AdminPaymentRow[];
  onchainTxs: AdminOnchainRow[];
  events: AdminEvent[];
};

export type AdminPropertyRow = {
  id: string;
  code: string;
  buildingName: string;
  roomLabel: string;
  areaLabel: string;
  landlordId?: string;
  landlordLabel: string;
  tenantId?: string | null;
  tenantLabel?: string | null;
  listedRentAmount: MoneyString;
  listedDepositAmount: MoneyString;
  occupancyStatus: "VACANT" | "OCCUPIED" | "MAINTENANCE";
  currentContractId: string | null;
  contractStatus: ContractStatus | null;
  contractEndDate: string | null;
  daysUntilEnd: number | null;
  isExpiringSoon: boolean;
  overduePeriods: number;
};

export type AdminPropertiesDto = {
  summary: {
    total: number;
    occupied: number;
    vacant: number;
    maintenance: number;
    expiringSoon: number;
  };
  items: AdminPropertyRow[];
};

export type AdminPaymentRow = {
  id: string;
  contractId: string;
  roomLabel: string;
  orderCode?: string;
  kind: "DEPOSIT" | "RENT";
  periodNo: number | null;
  businessAmount?: MoneyString;
  expectedAmount: MoneyString;
  paidAmount: MoneyString;
  status: PaymentStatus;
  provider: string;
  isSimulated: boolean;
  eventCount?: number;
  createdAt: IsoDateTime;
  settledAt: IsoDateTime | null;
};

export type AdminRefundSummaryRow = {
  contractId: string;
  roomLabel: string;
  landlordId?: string;
  landlordLabel: string;
  tenantId?: string | null;
  tenantLabel: string | null;
  depositStatus: DepositStatus;
  paidAmount: MoneyString;
  refundAmount: MoneyString;
  deductedAmount: MoneyString;
  landlordRefundAmount: MoneyString | null;
  tenantRefundAmount: MoneyString | null;
  createdAt: IsoDateTime;
};

export type AdminOnchainRow = {
  id: string;
  contractId: string | null;
  roomLabel: string | null;
  action: string;
  status: OnchainTxStatus;
  txHash: string | null;
  explorerUrl: string | null;
  retryCount: number;
  error: string | null;
  createdAt: IsoDateTime;
  updatedAt: IsoDateTime;
};

export type AdminAuditRow = {
  id: string;
  at: IsoDateTime;
  actorLabel: string | null;
  actorRole: UserRole | "SYSTEM";
  action: string;
  entity: string;
  entityId: string | null;
  detail: string | null;
};

export type AdminRecoveryRow = {
  id: string;
  userId: string;
  userLabel: string;
  phoneMasked: string;
  status: string;
  createdAt: IsoDateTime;
};

export type AdminHealthDto = {
  checkedAt: IsoDateTime;
  database: { ok: boolean; latencyMs: number };
  stellar: {
    rpcOk: boolean;
    latestLedger: number | null;
    contractOk: boolean;
    contractId: string | null;
    platformBalanceXlm: number | null;
    oracleBalanceXlm: number | null;
    lowBalance: boolean;
    error: string | null;
  };
  queue: { pending: number; submitted: number; failed: number; oldestPendingSeconds: number | null };
  demoMode: boolean;
  paymentMode: string;
};

export type ListQuery = {
  page?: number;
  pageSize?: number;
  q?: string;
  status?: string;
  role?: string;
  sort?: string;
  kind?: string;
  expiring?: string;
  kyc?: string;
  accountStatus?: string;
};

// =========================================================================
// 1. Đối soát ngân hàng (Bank Reconciliation - Simulated CSV)
// =========================================================================
export type ReconciliationMatchStatus =
  | "MATCHED"
  | "AMOUNT_MISMATCH"
  | "MISSING_IN_RENTFLOW"
  | "MISSING_IN_BANK"
  | "DUPLICATE"
  | "AMBIGUOUS";

export type ReconciliationResolutionStatus =
  | "PENDING"
  | "MANUALLY_MATCHED"
  | "NOTED_DISCREPANCY"
  | "ESCALATED"
  | "IGNORED";

export type BankCsvValidationError = {
  rowNumber: number;
  field: string;
  message: string;
};

export type ReconciliationCandidateDto = {
  paymentId: string;
  contractId: string;
  roomLabel: string;
  orderCode: string;
  kind: "DEPOSIT" | "RENT";
  expectedAmount: MoneyString;
  paidAmount: MoneyString;
  status: PaymentStatus;
  createdAt: IsoDateTime;
};

export type ReconciliationPreviewRowDto = {
  rowNumber: number | null;
  bankTxId: string | null;
  referenceCode: string | null;
  direction: "CREDIT" | "DEBIT" | null;
  bankAmount: MoneyString | null;
  systemAmount: MoneyString | null;
  amountDiff: MoneyString;
  bankTime: IsoDateTime | null;
  systemTime: IsoDateTime | null;
  bankStatus: string | null;
  systemStatus: string | null;
  matchStatus: ReconciliationMatchStatus;
  discrepancyReason: string;
  paymentId: string | null;
  contractId: string | null;
  roomLabel: string | null;
  candidates: ReconciliationCandidateDto[];
};

export type ReconciliationPreviewDto = {
  fileName: string;
  fileHash: string;
  alreadyImported: boolean;
  existingBatchId: string | null;
  validRowCount: number;
  validationErrors: BankCsvValidationError[];
  summary: Record<ReconciliationMatchStatus, number>;
  bankCreditTotal: MoneyString;
  bankDebitTotal: MoneyString;
  rows: ReconciliationPreviewRowDto[];
};

export type BankStatementBatchDto = {
  id: string;
  fileName: string;
  fileHash: string;
  bankName: string;
  statementDate: string | null;
  openingBalance: MoneyString;
  closingBalance: MoneyString;
  totalRows: number;
  matchedCount: number;
  discrepancyCount: number;
  isSimulated: boolean;
  uploadedByLabel: string | null;
  createdAt: IsoDateTime;
};

export type ReconciliationItemDto = {
  id: string;
  batchId: string;
  batchFileName: string;
  bankTxId: string | null;
  referenceCode: string | null;
  paymentId: string | null;
  contractId: string | null;
  roomLabel: string | null;
  matchStatus: ReconciliationMatchStatus;
  bankAmount: MoneyString | null;
  systemAmount: MoneyString | null;
  amountDiff: MoneyString;
  bankTime: IsoDateTime | null;
  systemTime: IsoDateTime | null;
  bankStatus: string | null;
  systemStatus: string | null;
  discrepancyReason: string;
  candidates: ReconciliationCandidateDto[];
  resolutionStatus: ReconciliationResolutionStatus;
  resolutionNote: string | null;
  resolvedByLabel: string | null;
  resolvedAt: IsoDateTime | null;
  createdAt: IsoDateTime;
};

export type AdminReconciliationOverviewDto = {
  summary: Record<ReconciliationMatchStatus, number> & {
    totalItems: number;
    pendingReview: number;
    resolvedManual: number;
  };
  batches: BankStatementBatchDto[];
  items: ReconciliationItemDto[];
};

// =========================================================================
// 2. Giám sát giao dịch & Cảnh báo rủi ro (Rule-based, NO AI)
// =========================================================================
export type RiskRuleCode =
  | "DUPLICATE_TX"
  | "LARGE_AMOUNT_DEVIATION"
  | "RAPID_CONSECUTIVE_TX"
  | "REPEATED_FAILURES"
  | "ABNORMAL_AMOUNT_VS_CONTRACT";

export type RiskSeverity = "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
export type RiskAlertStatus = "OPEN" | "INVESTIGATING" | "RESOLVED" | "DISMISSED";

export type RiskRuleDefinition = {
  code: RiskRuleCode;
  name: string;
  severity: RiskSeverity;
  thresholdDesc: string;
  description: string;
};

export type RiskAlertHistoryDto = {
  id: string;
  actorLabel: string | null;
  fromStatus: string | null;
  toStatus: string;
  reason: string;
  createdAt: IsoDateTime;
};

export type RiskAlertDto = {
  id: string;
  ruleCode: RiskRuleCode;
  ruleName: string;
  severity: RiskSeverity;
  status: RiskAlertStatus;
  contractId: string | null;
  roomLabel: string | null;
  paymentId: string | null;
  orderCode: string | null;
  userId: string | null;
  userLabel: string | null;
  reconciliationItemId: string | null;
  thresholdDesc: string;
  reasonDetail: string;
  evidence: Record<string, unknown>;
  detectedAt: IsoDateTime;
  updatedAt: IsoDateTime;
  resolvedByLabel: string | null;
  resolvedAt: IsoDateTime | null;
  latestNote: string | null;
  histories: RiskAlertHistoryDto[];
};

export type AdminRiskOverviewDto = {
  rules: RiskRuleDefinition[];
  summary: {
    total: number;
    open: number;
    investigating: number;
    resolved: number;
    dismissed: number;
    highCriticalOpen: number;
  };
  items: RiskAlertDto[];
};

// =========================================================================
// 3. Theo dõi tiền lưu ký (Escrow / Custody Tracking - Simulated VND)
// =========================================================================
export type EscrowContractBreakdownDto = {
  contractId: string;
  roomLabel: string;
  landlordId?: string;
  landlordLabel: string;
  tenantId?: string | null;
  tenantLabel: string | null;
  contractStatus: ContractStatus;
  depositStatus: DepositStatus;
  depositExpected: MoneyString;
  depositHeld: MoneyString;
  depositRefunded: MoneyString;
  depositDeducted: MoneyString;
  rentCollected: MoneyString;
  pendingAmount: MoneyString;
  overpaidSurplus: MoneyString;
  refundObligation: MoneyString;
  unreconciledCount: number;
};

export type EscrowMovementRowDto = {
  paymentId: string;
  orderCode: string;
  contractId: string;
  roomLabel: string;
  kind: "DEPOSIT" | "RENT";
  direction: "INFLOW" | "OUTFLOW";
  expectedAmount: MoneyString;
  paidAmount: MoneyString;
  status: PaymentStatus;
  provider: string;
  isSimulated: boolean;
  reconciliationStatus: ReconciliationMatchStatus | "UNCHECKED";
  occurredAt: IsoDateTime;
};

export type AdminEscrowOverviewDto = {
  generatedAt: IsoDateTime;
  isSimulated: true;
  balances: {
    /** Số dư theo sao kê ngân hàng mô phỏng gần nhất */
    bankStatementBalance: MoneyString;
    /** Số dư lưu ký RentFlow ghi nhận (tiền cọc đang giữ + phần nộp thừa chưa xử lý) */
    rentflowRecordedBalance: MoneyString;
    /** Chênh lệch giữa sao kê ngân hàng mô phỏng và sổ cái RentFlow */
    balanceVariance: MoneyString;
    /** Tổng giá trị các khoản chưa đối soát / còn sai lệch */
    unreconciledAmount: MoneyString;
    /** Tổng tiền cọc đang giữ (RECORDED + PENDING_REFUND + PENDING_DISPUTE) */
    depositHeld: MoneyString;
    /** Tiền cọc chờ hai bên hoàn tất xác nhận hoàn trả */
    depositPendingRefund: MoneyString;
    /** Tiền cọc khóa chờ xử lý tranh chấp */
    depositPendingDispute: MoneyString;
    /** Tổng tiền thuê đi qua hệ thống (mô phỏng) */
    rentPassThrough: MoneyString;
    /** Tổng tiền vào đã ghi nhận (cọc + thuê) */
    totalInflow: MoneyString;
    /** Tổng tiền đã hoàn trả / khấu trừ / chuyển chủ nhà mô phỏng */
    totalOutflow: MoneyString;
    /** Khoản đang chờ thanh toán / chờ xác nhận */
    pendingInflow: MoneyString;
    /** Tổng nghĩa vụ hoàn trả (tiền cọc đang giữ + tiền nộp thừa chưa hoàn) */
    refundObligation: MoneyString;
    /** Phần tiền nộp thừa chờ xử lý */
    overpaidSurplus: MoneyString;
  };
  latestStatement: {
    batchId: string;
    fileName: string;
    bankName: string;
    statementDate: string | null;
    importedAt: IsoDateTime;
  } | null;
  contracts: EscrowContractBreakdownDto[];
  movements: EscrowMovementRowDto[];
};

// =========================================================================
// 4. Doanh thu phí RentFlow (Platform Fee Revenue)
// =========================================================================
export type PlatformFeeType = "CONTRACT_SERVICE_FEE" | "PAYMENT_PROCESSING_FEE" | "SUBSCRIPTION_PLAN";
export type PlatformFeeStatus = "COLLECTED" | "RECEIVABLE" | "WAIVED";

export type PlatformFeeEntryDto = {
  id: string;
  contractId: string | null;
  roomLabel: string | null;
  paymentId: string | null;
  feeType: PlatformFeeType;
  label: string;
  amount: MoneyString;
  status: PlatformFeeStatus;
  incurredAt: IsoDateTime;
  collectedAt: IsoDateTime | null;
  isSimulated: boolean;
  note: string | null;
};

export type AdminRevenueDto = {
  generatedAt: IsoDateTime;
  summary: {
    collectedTotal: MoneyString;
    receivableTotal: MoneyString;
    waivedTotal: MoneyString;
    entryCount: number;
  };
  /** Chỉ liệt kê loại phí có phát sinh dữ liệu thật trong sổ phí. */
  byType: {
    feeType: PlatformFeeType;
    label: string;
    collectedAmount: MoneyString;
    receivableAmount: MoneyString;
    count: number;
  }[];
  /** Dòng tiền hộ/lưu ký KHÔNG cộng vào doanh thu RentFlow (hiển thị tách biệt). */
  excludedPassThrough: {
    depositHeld: MoneyString;
    rentCollected: MoneyString;
  };
  entries: PlatformFeeEntryDto[];
};

// =========================================================================
// 5. Fee Pool XLM (Stellar Testnet)
// =========================================================================
export type FeePoolSourceOrigin = "TESTNET_VERIFIED" | "TESTNET_RPC_LIVE" | "DEMO_FIXTURE";

export type FeePoolLedgerRowDto = {
  id: string;
  entryType: "TOP_UP" | "TX_FEE_SPENT";
  amountStroops: string;
  amountXlm: string;
  txHash: string | null;
  explorerUrl: string | null;
  contractId: string | null;
  action: string;
  roomLabel: string | null;
  txStatus: "CONFIRMED" | "FAILED" | "RECORDED";
  feeSource: string;
  sourceOrigin: FeePoolSourceOrigin;
  occurredAt: IsoDateTime;
  note: string | null;
};

export type AdminFeePoolDto = {
  checkedAt: IsoDateTime;
  contractId: string | null;
  contractExplorerUrl: string | null;
  network: "Stellar Testnet";
  platformPublicKey: string | null;
  oraclePublicKey: string | null;
  platformBalanceXlm: number | null;
  oracleBalanceXlm: number | null;
  minThresholdXlm: number;
  lowBalance: boolean;
  rpcOk: boolean;
  latestLedger: number | null;
  totals: {
    totalTopUpStroops: string;
    totalTopUpXlm: string;
    totalSpentStroops: string;
    totalSpentXlm: string;
    verifiedTxCount: number;
    fixtureCount: number;
  };
  history: FeePoolLedgerRowDto[];
  transactions: FeePoolLedgerRowDto[];
};

// =========================================================================
// 6. Bảo mật, Phân quyền & Phiên đăng nhập
// =========================================================================
export type AdminSessionRowDto = {
  id: string;
  userId: string;
  actorLabel: string;
  adminScope: AdminScope;
  ipMasked: string;
  userAgent: string;
  authMethod: string;
  createdAt: IsoDateTime;
  lastSeenAt: IsoDateTime;
  expiresAt: IsoDateTime;
  revokedAt: IsoDateTime | null;
  revokeReason: string | null;
  isCurrent: boolean;
  isActive: boolean;
};

export type AdminSecurityDto = {
  currentAdmin: {
    id: string;
    label: string;
    adminScope: AdminScope;
    hasPasskey: boolean;
    passkeyCount: number;
  };
  posture: {
    rlsEnabled: boolean;
    serverRbacEnforced: boolean;
    demoMode: boolean;
    stepUpBypassEnabled: boolean;
    serviceRoleServerOnly: boolean;
    environment: string;
  };
  rbacMatrix: {
    capability: string;
    viewerAllowed: boolean;
    operatorAllowed: boolean;
    stepUpRequired: boolean;
  }[];
  sessions: AdminSessionRowDto[];
};

// =========================================================================
// 7. Báo cáo & Xuất CSV
// =========================================================================
export type ReportDatasetKey =
  | "users"
  | "properties"
  | "contracts"
  | "payments"
  | "escrow"
  | "reconciliation"
  | "revenue"
  | "risk_alerts";

export type AdminSyncWatermarkDto = {
  /** Chuỗi watermark nhẹ đổi ngay khi phát sinh hợp đồng, thanh toán, người dùng, sự kiện hoặc cảnh báo mới. */
  revision: string;
  checkedAt: IsoDateTime;
  counts: {
    users: number;
    contracts: number;
    payments: number;
    onchain: number;
    recoveryPending: number;
    riskOpen: number;
  };
  latestEventAt: IsoDateTime | null;
};

export type AdminReportsSummaryDto = {
  range: { from: string | null; to: string | null };
  generatedAt: IsoDateTime;
  canExport: boolean;
  adminScope: AdminScope;
  datasets: {
    key: ReportDatasetKey;
    label: string;
    description: string;
    rowCount: number;
    headlineMetric: string;
    isSimulated: boolean;
  }[];
  totals: {
    users: number;
    properties: number;
    contracts: number;
    paymentsCount: number;
    paymentsFundedAmount: MoneyString;
    escrowHeldAmount: MoneyString;
    reconciliationDiscrepancies: number;
    revenueCollected: MoneyString;
    revenueReceivable: MoneyString;
    riskOpenAlerts: number;
  };
};
