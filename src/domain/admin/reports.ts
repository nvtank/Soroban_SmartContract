import type { SupabaseClient } from "@supabase/supabase-js";
import type { SessionUser } from "@/domain/dto";
import { ApiError } from "@/lib/api/http";
import type { AdminReportsSummaryDto, ReportDatasetKey } from "./dto";
import { getEscrowOverview } from "./escrow";
import { listProperties } from "./properties";
import { displayText, fullDisplayName, maskPhone, read, readAll } from "./read";
import { getReconciliationOverview } from "./reconciliation";
import { getRevenueOverview } from "./revenue";
import { getRiskOverview } from "./risk";

const VALID_DATASETS = new Set<ReportDatasetKey>([
  "users",
  "properties",
  "contracts",
  "payments",
  "escrow",
  "reconciliation",
  "revenue",
  "risk_alerts",
]);

function inRange(isoDate: string | null | undefined, fromMs: number | null, toMs: number | null): boolean {
  if (!isoDate) return fromMs === null && toMs === null;
  const ms = Date.parse(isoDate);
  if (Number.isNaN(ms)) return false;
  if (fromMs !== null && ms < fromMs) return false;
  if (toMs !== null && ms > toMs) return false;
  return true;
}

export function parseReportRange(from?: string | null, to?: string | null): {
  from: string | null;
  to: string | null;
  fromMs: number | null;
  toMs: number | null;
} {
  let fromMs: number | null = null;
  let toMs: number | null = null;
  const cleanFrom = from?.trim() || null;
  const cleanTo = to?.trim() || null;

  if (cleanFrom) {
    const parsed = Date.parse(cleanFrom.length === 10 ? `${cleanFrom}T00:00:00.000Z` : cleanFrom);
    if (Number.isNaN(parsed)) throw new ApiError("VALIDATION_ERROR", undefined, "Ngày bắt đầu không hợp lệ.");
    fromMs = parsed;
  }
  if (cleanTo) {
    const parsed = Date.parse(cleanTo.length === 10 ? `${cleanTo}T23:59:59.999Z` : cleanTo);
    if (Number.isNaN(parsed)) throw new ApiError("VALIDATION_ERROR", undefined, "Ngày kết thúc không hợp lệ.");
    toMs = parsed;
  }
  if (fromMs !== null && toMs !== null && fromMs > toMs) {
    throw new ApiError("VALIDATION_ERROR", undefined, "Ngày bắt đầu phải nhỏ hơn hoặc bằng ngày kết thúc.");
  }

  return { from: cleanFrom, to: cleanTo, fromMs, toMs };
}

/**
 * Bảo vệ chống CSV Formula Injection (Excel/Sheets): thêm tiền tố dấu nháy đơn với ô bắt đầu bằng =, +, -, @, tab, CR.
 */
export function escapeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? "" : String(value);
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function toCsv(headers: string[], rows: unknown[][]): string {
  const lines = [headers.map(escapeCsvCell).join(",")];
  for (const row of rows) {
    lines.push(row.map(escapeCsvCell).join(","));
  }
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}

function formatVndLabel(amount: bigint | string): string {
  return `${BigInt(amount).toLocaleString("vi-VN")} đ`;
}

const FUNDED_STATUSES = new Set(["CONFIRMED", "OVERPAID", "UNDERPAID"]);

export async function getReportsSummary(
  db: SupabaseClient,
  currentUser: SessionUser,
  rangeInput?: { from?: string | null; to?: string | null },
): Promise<AdminReportsSummaryDto> {
  const range = parseReportRange(rangeInput?.from, rangeInput?.to);

  const [profiles, propertiesDto, contracts, payments, escrowDto, reconDto, revenueDto, riskDto] =
    await Promise.all([
      readAll<{ id: string; created_at: string }>((from, to) =>
        db.from("profiles").select("id,created_at").order("id").range(from, to),
      ),
      listProperties(db),
      readAll<{ id: string; status: string; created_at: string }>((from, to) =>
        db.from("rental_contracts").select("id,status,created_at").order("id").range(from, to),
      ),
      readAll<{ id: string; status: string; paid_amount: string; created_at: string }>((from, to) =>
        db.from("payments").select("id,status,paid_amount::text,created_at").order("id").range(from, to),
      ),
      getEscrowOverview(db),
      getReconciliationOverview(db),
      getRevenueOverview(db, {
        from: range.fromMs ? new Date(range.fromMs).toISOString() : undefined,
        to: range.toMs ? new Date(range.toMs).toISOString() : undefined,
      }),
      getRiskOverview(db),
    ]);

  const usersInRange = profiles.filter((p) => inRange(p.created_at, range.fromMs, range.toMs));
  const contractsInRange = contracts.filter((c) => inRange(c.created_at, range.fromMs, range.toMs));
  const paymentsInRange = payments.filter((p) => inRange(p.created_at, range.fromMs, range.toMs));
  const reconInRange = reconDto.items.filter((i) => inRange(i.createdAt, range.fromMs, range.toMs));
  const riskInRange = riskDto.items.filter((a) => inRange(a.detectedAt, range.fromMs, range.toMs));

  const fundedAmount = paymentsInRange.reduce(
    (sum, p) => sum + (FUNDED_STATUSES.has(p.status) ? BigInt(p.paid_amount) : 0n),
    0n,
  );
  const reconDiscrepancies = reconInRange.filter((i) => i.matchStatus !== "MATCHED").length;
  const openRisk = riskInRange.filter((a) => a.status === "OPEN" || a.status === "INVESTIGATING").length;

  return {
    range: { from: range.from, to: range.to },
    generatedAt: new Date().toISOString(),
    canExport: true,
    adminScope: currentUser.adminScope ?? "OPERATOR",
    totals: {
      users: usersInRange.length,
      properties: propertiesDto.items.length,
      contracts: contractsInRange.length,
      paymentsCount: paymentsInRange.length,
      paymentsFundedAmount: fundedAmount.toString(),
      escrowHeldAmount: escrowDto.balances.depositHeld,
      reconciliationDiscrepancies: reconDiscrepancies,
      revenueCollected: revenueDto.summary.collectedTotal,
      revenueReceivable: revenueDto.summary.receivableTotal,
      riskOpenAlerts: openRisk,
    },
    datasets: [
      {
        key: "users",
        label: "Người dùng & phân quyền",
        description: "Danh sách chủ nhà, người thuê, quản trị (đã che SĐT), trạng thái khóa và KYC mô phỏng.",
        rowCount: usersInRange.length,
        headlineMetric: `${usersInRange.length} tài khoản`,
        isSimulated: false,
      },
      {
        key: "properties",
        label: "Bất động sản & phòng",
        description: "Phòng trống, đang thuê, bảo trì và hợp đồng sắp hết hạn.",
        rowCount: propertiesDto.items.length,
        headlineMetric: `${propertiesDto.summary.occupied} đã thuê / ${propertiesDto.summary.vacant} trống`,
        isSimulated: false,
      },
      {
        key: "contracts",
        label: "Hợp đồng thuê",
        description: "Trạng thái hợp đồng, tiền thuê, tiền cọc mô phỏng và thời hạn hiệu lực.",
        rowCount: contractsInRange.length,
        headlineMetric: `${contractsInRange.length} hợp đồng`,
        isSimulated: true,
      },
      {
        key: "payments",
        label: "Giao dịch thanh toán (mô phỏng)",
        description: "Lệnh nạp cọc, tiền thuê, mã tham chiếu, số dự kiến/thực trả và trạng thái.",
        rowCount: paymentsInRange.length,
        headlineMetric: `${formatVndLabel(fundedAmount)} đã ghi nhận`,
        isSimulated: true,
      },
      {
        key: "escrow",
        label: "Tiền lưu ký theo hợp đồng (mô phỏng)",
        description: "Tổng hợp tiền cọc đang giữ, nghĩa vụ hoàn trả và khoản chưa đối soát từng hợp đồng.",
        rowCount: escrowDto.contracts.length,
        headlineMetric: `${formatVndLabel(escrowDto.balances.depositHeld)} cọc đang giữ`,
        isSimulated: true,
      },
      {
        key: "reconciliation",
        label: "Đối soát ngân hàng (CSV mô phỏng)",
        description: "Kết quả đối chiếu khớp, sai tiền, thiếu một phía, trùng, mơ hồ và lý do xử lý thủ công.",
        rowCount: reconInRange.length,
        headlineMetric: `${reconDiscrepancies} sai lệch / ${reconInRange.length} dòng`,
        isSimulated: true,
      },
      {
        key: "revenue",
        label: "Doanh thu phí RentFlow (tách bạch)",
        description: "Chỉ gồm phí nền tảng RentFlow được hưởng (đã thu / phải thu), không cộng tiền thuê và tiền cọc.",
        rowCount: revenueDto.entries.length,
        headlineMetric: `${formatVndLabel(revenueDto.summary.collectedTotal)} đã thu`,
        isSimulated: true,
      },
      {
        key: "risk_alerts",
        label: "Giám sát giao dịch & cảnh báo rủi ro",
        description: "Cảnh báo theo quy tắc ngưỡng rõ (không AI), mức độ, trạng thái và người xử lý.",
        rowCount: riskInRange.length,
        headlineMetric: `${openRisk} đang mở / ${riskInRange.length} cảnh báo`,
        isSimulated: false,
      },
    ],
  };
}

export async function exportReportCsv(
  db: SupabaseClient,
  actor: SessionUser,
  dataset: string,
  rangeInput?: { from?: string | null; to?: string | null },
): Promise<{ fileName: string; csv: string; rowCount: number }> {
  if (!VALID_DATASETS.has(dataset as ReportDatasetKey)) {
    throw new ApiError("VALIDATION_ERROR", undefined, "Loại báo cáo không hợp lệ.");
  }
  const key = dataset as ReportDatasetKey;
  const range = parseReportRange(rangeInput?.from, rangeInput?.to);
  const dateStamp = new Date().toISOString().slice(0, 10);

  let headers: string[] = [];
  let rows: unknown[][] = [];

  if (key === "users") {
    const profiles = await readAll<{
      id: string;
      full_name: string | null;
      phone: string | null;
      role: string;
      admin_scope: string;
      account_status: string;
      kyc_status: string;
      created_at: string;
      last_active_at: string | null;
    }>((from, to) =>
      db
        .from("profiles")
        .select("id,full_name,phone,role,admin_scope,account_status,kyc_status,created_at,last_active_at")
        .order("created_at", { ascending: false })
        .order("id")
        .range(from, to),
    );
    const filtered = profiles.filter((p) => inRange(p.created_at, range.fromMs, range.toMs));
    headers = [
      "ID",
      "Ho ten",
      "SDT da che",
      "Vai tro",
      "Quyen quan tri",
      "Trang thai tai khoan",
      "KYC mo phong",
      "Ngay tao",
      "Hoat dong gan nhat",
    ];
    rows = filtered.map((p) => [
      p.id,
      displayText(p.full_name) ?? "",
      maskPhone(p.phone),
      p.role,
      p.admin_scope,
      p.account_status,
      p.kyc_status,
      p.created_at,
      p.last_active_at ?? "",
    ]);
  } else if (key === "properties") {
    const props = await listProperties(db);
    headers = [
      "Ma phong",
      "Toa nha",
      "Phong",
      "Khu vuc",
      "Chu nha",
      "Tien thue niem yet (VND mo phong)",
      "Tien coc niem yet (VND mo phong)",
      "Tinh trang phong",
      "Ma hop dong",
      "Trang thai hop dong",
      "Ngay het han",
      "So ky qua han",
    ];
    rows = props.items.map((p) => [
      p.code,
      p.buildingName,
      p.roomLabel,
      p.areaLabel,
      p.landlordLabel,
      p.listedRentAmount,
      p.listedDepositAmount,
      p.occupancyStatus,
      p.currentContractId ?? "",
      p.contractStatus ?? "",
      p.contractEndDate ?? "",
      p.overduePeriods,
    ]);
  } else if (key === "contracts") {
    const contracts = await readAll<{
      id: string;
      room_label: string;
      status: string;
      rent_amount: string;
      deposit_amount: string;
      start_date: string;
      end_date: string;
      created_at: string;
      deposit: { status: string; paid_amount: string } | null;
      landlord: { full_name: string | null } | null;
      tenant: { full_name: string | null } | null;
    }>((from, to) =>
      db
        .from("rental_contracts")
        .select(
          "id,room_label,status,rent_amount::text,deposit_amount::text,start_date,end_date,created_at,deposit:deposits(status,paid_amount::text),landlord:profiles!landlord_id(full_name),tenant:profiles!tenant_id(full_name)",
        )
        .order("created_at", { ascending: false })
        .order("id")
        .range(from, to),
    );
    const filtered = contracts.filter((c) => inRange(c.created_at, range.fromMs, range.toMs));
    headers = [
      "ID hop dong",
      "Phong",
      "Chu nha",
      "Nguoi thue",
      "Trang thai",
      "Tien thue (VND mo phong)",
      "Tien coc (VND mo phong)",
      "Trang thai coc",
      "Coc da nop (VND mo phong)",
      "Ngay bat dau",
      "Ngay ket thuc",
      "Ngay tao",
    ];
    rows = filtered.map((c) => [
      c.id,
      displayText(c.room_label) ?? "",
      fullDisplayName(c.landlord?.full_name ?? null) ?? "",
      fullDisplayName(c.tenant?.full_name ?? null) ?? "",
      c.status,
      c.rent_amount,
      c.deposit_amount,
      c.deposit?.status ?? "UNPAID",
      c.deposit?.paid_amount ?? "0",
      c.start_date,
      c.end_date,
      c.created_at,
    ]);
  } else if (key === "payments") {
    const payments = await readAll<{
      id: string;
      contract_id: string;
      order_code: string;
      kind: string;
      period_no: number | null;
      expected_amount: string;
      paid_amount: string;
      status: string;
      provider: string;
      is_simulated: boolean;
      created_at: string;
      room: { room_label: string } | null;
    }>((from, to) =>
      db
        .from("payments")
        .select(
          "id,contract_id,order_code::text,kind,period_no,expected_amount::text,paid_amount::text,status,provider,is_simulated,created_at,room:rental_contracts(room_label)",
        )
        .order("created_at", { ascending: false })
        .order("id")
        .range(from, to),
    );
    const filtered = payments.filter((p) => inRange(p.created_at, range.fromMs, range.toMs));
    headers = [
      "ID giao dich",
      "Ma tham chieu",
      "ID hop dong",
      "Phong",
      "Loai",
      "Ky",
      "Du kien (VND mo phong)",
      "Thuc tra (VND mo phong)",
      "Trang thai",
      "Nguon",
      "Mo phong",
      "Thoi gian tao",
    ];
    rows = filtered.map((p) => [
      p.id,
      p.order_code,
      p.contract_id,
      displayText(p.room?.room_label ?? null) ?? "",
      p.kind,
      p.period_no ?? "",
      p.expected_amount,
      p.paid_amount,
      p.status,
      p.provider,
      p.is_simulated ? "CO" : "KHONG",
      p.created_at,
    ]);
  } else if (key === "escrow") {
    const escrow = await getEscrowOverview(db);
    headers = [
      "ID hop dong",
      "Phong",
      "Chu nha",
      "Nguoi thue",
      "Trang thai coc",
      "Coc dang giu (VND mo phong)",
      "Coc da hoan (VND mo phong)",
      "Coc da khau tru (VND mo phong)",
      "Tien thue di qua (VND mo phong)",
      "Khoan dang cho (VND mo phong)",
      "Tien nop thua (VND mo phong)",
      "Nghia vu hoan tra (VND mo phong)",
      "So muc chua doi soat",
    ];
    rows = escrow.contracts.map((c) => [
      c.contractId,
      c.roomLabel,
      c.landlordLabel,
      c.tenantLabel ?? "",
      c.depositStatus,
      c.depositHeld,
      c.depositRefunded,
      c.depositDeducted,
      c.rentCollected,
      c.pendingAmount,
      c.overpaidSurplus,
      c.refundObligation,
      c.unreconciledCount,
    ]);
  } else if (key === "reconciliation") {
    const recon = await getReconciliationOverview(db);
    const filtered = recon.items.filter((i) => inRange(i.createdAt, range.fromMs, range.toMs));
    headers = [
      "ID doi soat",
      "Tep sao ke",
      "Ma GD ngan hang",
      "Ma tham chieu",
      "Phong",
      "Ket qua doi chieu",
      "So tien sao ke (VND mo phong)",
      "So tien RentFlow (VND mo phong)",
      "Chenh lech (VND)",
      "Trang thai xu ly",
      "Ly do xu ly thu cong",
      "Nguoi xu ly",
      "Thoi diem xu ly",
    ];
    rows = filtered.map((i) => [
      i.id,
      i.batchFileName,
      i.bankTxId ?? "",
      i.referenceCode ?? "",
      i.roomLabel ?? "",
      i.matchStatus,
      i.bankAmount ?? "",
      i.systemAmount ?? "",
      i.amountDiff,
      i.resolutionStatus,
      i.resolutionNote ?? "",
      i.resolvedByLabel ?? "",
      i.resolvedAt ?? "",
    ]);
  } else if (key === "revenue") {
    const rev = await getRevenueOverview(db, {
      from: range.fromMs ? new Date(range.fromMs).toISOString() : undefined,
      to: range.toMs ? new Date(range.toMs).toISOString() : undefined,
    });
    headers = [
      "ID phi",
      "Loai phi RentFlow",
      "Mo ta",
      "Phong",
      "So tien phi (VND mo phong)",
      "Trang thai (DA THU / PHAI THU)",
      "Thoi diem phat sinh",
      "Thoi diem thu",
      "Ghi chu",
    ];
    rows = rev.entries.map((e) => [
      e.id,
      e.feeType,
      e.label,
      e.roomLabel ?? "",
      e.amount,
      e.status,
      e.incurredAt,
      e.collectedAt ?? "",
      e.note ?? "",
    ]);
  } else if (key === "risk_alerts") {
    const risk = await getRiskOverview(db);
    const filtered = risk.items.filter((a) => inRange(a.detectedAt, range.fromMs, range.toMs));
    headers = [
      "ID canh bao",
      "Ma quy tac",
      "Ten quy tac",
      "Muc do",
      "Trang thai",
      "Phong",
      "Ma tham chieu",
      "Nguong kich hoat",
      "Ly do canh bao",
      "Ghi chu xu ly moi nhat",
      "Nguoi xu ly",
      "Thoi diem phat hien",
    ];
    rows = filtered.map((a) => [
      a.id,
      a.ruleCode,
      a.ruleName,
      a.severity,
      a.status,
      a.roomLabel ?? "",
      a.orderCode ?? "",
      a.thresholdDesc,
      a.reasonDetail,
      a.latestNote ?? "",
      a.resolvedByLabel ?? "",
      a.detectedAt,
    ]);
  }

  read(
    await db.from("audit_logs").insert({
      actor_id: actor.id,
      action: "ADMIN_REPORT_EXPORT",
      entity: "reports",
      entity_id: key,
      meta: {
        dataset: key,
        from: range.from,
        to: range.to,
        rowCount: rows.length,
        adminScope: actor.adminScope ?? "OPERATOR",
      },
    }),
  );

  return {
    fileName: `rentflow-${key}-${dateStamp}.csv`,
    csv: toCsv(headers, rows),
    rowCount: rows.length,
  };
}
