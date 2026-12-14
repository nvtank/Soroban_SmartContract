/**
 * Bộ gọi API admin phía giao diện. Mọi trang admin chỉ lấy dữ liệu qua đây.
 * Khi NEXT_PUBLIC_ADMIN_FIXTURES=1 thì trả dữ liệu mẫu (src/lib/admin/fixtures.ts) cho các màn hình cũ.
 * Không bao giờ bật cờ này trên môi trường thật.
 */
import type { AccountStatus, AdminScope, KycStatus, UserRole } from "@/domain/dto";
import type {
  AdminAuditRow,
  AdminContractDetailDto,
  AdminContractRow,
  AdminEscrowOverviewDto,
  AdminFeePoolDto,
  AdminHealthDto,
  AdminLiveDto,
  AdminOnchainRow,
  AdminOverviewDto,
  AdminPaymentRow,
  AdminPropertiesDto,
  AdminReconciliationOverviewDto,
  AdminRecoveryRow,
  AdminRefundSummaryRow,
  AdminReportsSummaryDto,
  AdminRevenueDto,
  AdminRiskOverviewDto,
  AdminSecurityDto,
  AdminSyncWatermarkDto,
  AdminUserDetailDto,
  AdminUserRow,
  ListQuery,
  Page,
  ReconciliationMatchStatus,
  ReconciliationPreviewDto,
  ReconciliationResolutionStatus,
  ReportDatasetKey,
  RiskAlertStatus,
} from "@/domain/admin/dto";

const USE_FIXTURES = process.env.NEXT_PUBLIC_ADMIN_FIXTURES === "1";

export class AdminApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    credentials: "same-origin",
    headers: { "content-type": "application/json", ...(init?.headers ?? {}) },
    cache: "no-store",
  });
  const json = (await res.json().catch(() => null)) as {
    data?: T;
    error?: { message?: string; details?: unknown };
  } | null;
  if (!res.ok) {
    throw new AdminApiError(res.status, json?.error?.message ?? `Lỗi ${res.status}`, json?.error?.details);
  }
  return json?.data as T;
}

function qs(q: ListQuery | Record<string, string | number | undefined | null> = {}) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(q)) {
    if (v !== undefined && v !== null && v !== "") p.set(k, String(v));
  }
  const s = p.toString();
  return s ? `?${s}` : "";
}

/** Chế độ dữ liệu mẫu: nạp fixtures khi cần (không vào bundle khi tắt cờ), giả độ trễ mạng nhỏ. */
async function fx<T>(make: (f: (typeof import("./fixtures"))["fixtures"]) => T): Promise<T> {
  const { fixtures } = await import("./fixtures");
  await new Promise((r) => setTimeout(r, 250));
  return make(fixtures);
}

export const adminApi = {
  sync: (): Promise<AdminSyncWatermarkDto> =>
    USE_FIXTURES
      ? fx(() => ({
          revision: "fixtures",
          checkedAt: new Date().toISOString(),
          counts: { users: 48, contracts: 36, payments: 64, onchain: 80, recoveryPending: 2, riskOpen: 0 },
          latestEventAt: new Date().toISOString(),
        }))
      : call("/api/admin/sync"),
  overview: (): Promise<AdminOverviewDto> =>
    USE_FIXTURES ? fx((f) => f.overview()) : call("/api/admin/overview"),
  live: (since?: string): Promise<AdminLiveDto> =>
    USE_FIXTURES ? fx((f) => f.live(since)) : call(`/api/admin/live${qs({ since })}`),
  users: (q: ListQuery = {}): Promise<Page<AdminUserRow>> =>
    USE_FIXTURES ? fx((f) => f.users(q)) : call(`/api/admin/users${qs(q)}`),
  user: (id: string): Promise<AdminUserDetailDto> =>
    USE_FIXTURES ? fx((f) => f.user(id)) : call(`/api/admin/users/${id}`),
  createUser: (payload: {
    phone: string;
    fullName: string;
    role: UserRole;
    adminScope?: AdminScope;
    kycStatus?: KycStatus;
    kycNote?: string;
  }): Promise<{ id: string; role: UserRole; adminScope: AdminScope; phoneMasked: string }> =>
    call("/api/admin/users", { method: "POST", body: JSON.stringify(payload) }),
  updateUser: (
    id: string,
    payload: {
      fullName?: string;
      role?: UserRole;
      adminScope?: AdminScope;
      kycStatus?: KycStatus;
      kycNote?: string;
      reason: string;
    },
  ): Promise<{ id: string; role: UserRole; adminScope: AdminScope; kycStatus: KycStatus }> =>
    call(`/api/admin/users/${id}`, { method: "PATCH", body: JSON.stringify(payload) }),
  setUserLock: (
    id: string,
    payload: { accountStatus: AccountStatus; reason: string },
    stepUpToken: string,
  ): Promise<{ id: string; accountStatus: AccountStatus }> =>
    call(`/api/admin/users/${id}/lock`, {
      method: "POST",
      headers: { "x-step-up-token": stepUpToken },
      body: JSON.stringify(payload),
    }),
  contracts: (q: ListQuery = {}): Promise<Page<AdminContractRow>> =>
    USE_FIXTURES ? fx((f) => f.contracts(q)) : call(`/api/admin/contracts${qs(q)}`),
  contract: (id: string): Promise<AdminContractDetailDto> =>
    USE_FIXTURES ? fx((f) => f.contract(id)) : call(`/api/admin/contracts/${id}`),
  properties: (q: { occupancy?: string; q?: string; expiring?: string } = {}): Promise<AdminPropertiesDto> =>
    call(`/api/admin/properties${qs(q)}`),
  payments: (q: ListQuery = {}): Promise<Page<AdminPaymentRow>> =>
    USE_FIXTURES ? fx((f) => f.payments(q)) : call(`/api/admin/payments${qs(q)}`),
  refunds: (): Promise<AdminRefundSummaryRow[]> => call("/api/admin/payments/refunds"),
  onchain: (q: ListQuery = {}): Promise<Page<AdminOnchainRow>> =>
    USE_FIXTURES ? fx((f) => f.onchain(q)) : call(`/api/admin/onchain${qs(q)}`),
  retryOnchain: (id: string): Promise<AdminOnchainRow> =>
    USE_FIXTURES
      ? fx((f) => ({ ...f.onchain({}).items[0], id, status: "PENDING" as const }))
      : call(`/api/admin/onchain/${id}/retry`, { method: "POST", body: "{}" }),
  feePool: (): Promise<AdminFeePoolDto> => call("/api/admin/fee-pool"),
  reconciliation: (q: {
    batchId?: string;
    matchStatus?: string;
    resolutionStatus?: string;
  } = {}): Promise<AdminReconciliationOverviewDto> => call(`/api/admin/reconciliation${qs(q)}`),
  previewReconciliation: (payload: {
    fileName: string;
    csvContent: string;
  }): Promise<ReconciliationPreviewDto> =>
    call("/api/admin/reconciliation/preview", { method: "POST", body: JSON.stringify(payload) }),
  importReconciliation: (payload: {
    fileName: string;
    csvContent: string;
    bankName?: string;
    openingBalance?: string;
    closingBalance?: string;
  }): Promise<{
    alreadyImported: boolean;
    batchId: string;
    summary: Record<ReconciliationMatchStatus, number>;
  }> => call("/api/admin/reconciliation", { method: "POST", body: JSON.stringify(payload) }),
  resolveReconciliation: (
    id: string,
    payload: {
      resolutionStatus: Exclude<ReconciliationResolutionStatus, "PENDING">;
      resolutionNote: string;
      linkedPaymentId?: string | null;
    },
  ): Promise<{ id: string; resolutionStatus: ReconciliationResolutionStatus }> =>
    call(`/api/admin/reconciliation/${id}/resolve`, { method: "POST", body: JSON.stringify(payload) }),
  risk: (q: { status?: string; severity?: string; ruleCode?: string } = {}): Promise<AdminRiskOverviewDto> =>
    call(`/api/admin/risk${qs(q)}`),
  scanRisk: (): Promise<{ evaluated: number; created: number }> =>
    call("/api/admin/risk", { method: "POST", body: "{}" }),
  updateRiskAlert: (
    id: string,
    payload: { status: RiskAlertStatus; reason: string },
  ): Promise<{ id: string; status: RiskAlertStatus }> =>
    call(`/api/admin/risk/${id}`, { method: "PATCH", body: JSON.stringify(payload) }),
  escrow: (): Promise<AdminEscrowOverviewDto> => call("/api/admin/escrow"),
  revenue: (q: { from?: string; to?: string; status?: string } = {}): Promise<AdminRevenueDto> =>
    call(`/api/admin/revenue${qs(q)}`),
  security: (): Promise<AdminSecurityDto> => call("/api/admin/security"),
  revokeSession: (
    id: string,
    payload: { reason: string },
    stepUpToken: string,
  ): Promise<{ id: string; revokedAt: string }> =>
    call(`/api/admin/security/sessions/${id}/revoke`, {
      method: "POST",
      headers: { "x-step-up-token": stepUpToken },
      body: JSON.stringify(payload),
    }),
  reports: (q: { from?: string; to?: string } = {}): Promise<AdminReportsSummaryDto> =>
    call(`/api/admin/reports${qs(q)}`),
  reportExportUrl: (dataset: ReportDatasetKey, q: { from?: string; to?: string } = {}): string =>
    `/api/admin/reports/export${qs({ dataset, from: q.from, to: q.to })}`,
  audit: (q: ListQuery = {}): Promise<Page<AdminAuditRow>> =>
    USE_FIXTURES ? fx((f) => f.audit(q)) : call(`/api/admin/audit${qs(q)}`),
  recovery: (): Promise<AdminRecoveryRow[]> =>
    USE_FIXTURES ? fx((f) => f.recovery()) : call("/api/admin/recovery"),
  approveRecovery: (id: string): Promise<{ ok: true }> =>
    USE_FIXTURES
      ? fx(() => ({ ok: true as const }))
      : call(`/api/admin/recovery/${id}/approve`, { method: "POST", body: "{}" }),
  health: (): Promise<AdminHealthDto> => (USE_FIXTURES ? fx((f) => f.health()) : call("/api/admin/health")),
  runOverdueScan: (): Promise<unknown> =>
    USE_FIXTURES
      ? fx(() => ({ ok: true }))
      : call("/api/admin/jobs/overdue-scan", { method: "POST", body: "{}" }),
  flushOnchain: (): Promise<unknown> =>
    USE_FIXTURES
      ? fx(() => ({ ok: true }))
      : call("/api/admin/jobs/flush-onchain", { method: "POST", body: "{}" }),
};

/** Định dạng tiền VND chính xác từ chuỗi số nguyên (không chuyển qua float cho số lớn). */
export function formatVnd(amount: string | number | bigint): string {
  try {
    const val = typeof amount === "bigint" ? amount : BigInt(Math.trunc(Number(amount)));
    return `${val.toLocaleString("vi-VN")} đ`;
  } catch {
    return `${Number(amount).toLocaleString("vi-VN")} đ`;
  }
}
