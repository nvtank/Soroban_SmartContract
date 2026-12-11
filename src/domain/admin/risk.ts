import type { SupabaseClient } from "@supabase/supabase-js";
import { ApiError } from "@/lib/api/http";
import type {
  AdminRiskOverviewDto,
  RiskAlertDto,
  RiskAlertHistoryDto,
  RiskAlertStatus,
  RiskRuleCode,
  RiskRuleDefinition,
  RiskSeverity,
} from "./dto";
import { displayText, read, readAll, shortName } from "./read";

/**
 * Bộ quy tắc giám sát giao dịch minh bạch theo ngưỡng rõ ràng.
 * NGUYÊN TẮC: KHÔNG dùng AI chấm điểm hay tự kết luận gian lận.
 * Mọi cảnh báo chỉ đánh dấu bất thường kỹ thuật/nghiệp vụ để quản trị viên rà soát thủ công.
 */
export const RISK_RULES: readonly RiskRuleDefinition[] = [
  {
    code: "DUPLICATE_TX",
    name: "Giao dịch trùng lặp",
    severity: "HIGH",
    thresholdDesc: "Trùng mã sao kê/tham chiếu hoặc ≥ 2 lệnh cùng hợp đồng + cùng loại + cùng số tiền trong 30 phút",
    description:
      "Phát hiện lệnh thanh toán bị gửi lặp trong thời gian ngắn hoặc xuất hiện trùng trên tệp sao kê ngân hàng mô phỏng.",
  },
  {
    code: "LARGE_AMOUNT_DEVIATION",
    name: "Sai lệch số tiền lớn",
    severity: "HIGH",
    thresholdDesc: "Chênh lệch thực trả hoặc sao kê so với số dự kiến ≥ 5% hoặc ≥ 500.000 đ",
    description:
      "Cảnh báo khi số tiền nộp thiếu/thừa đáng kể hoặc số tiền trên sao kê lệch lớn so với lệnh thanh toán RentFlow.",
  },
  {
    code: "RAPID_CONSECUTIVE_TX",
    name: "Nhiều giao dịch liên tiếp bất thường",
    severity: "MEDIUM",
    thresholdDesc: "≥ 3 giao dịch trên cùng một hợp đồng trong cửa sổ 15 phút",
    description:
      "Theo dõi tần suất khởi tạo/thanh toán dồn dập trong thời gian ngắn trên cùng hợp đồng.",
  },
  {
    code: "REPEATED_FAILURES",
    name: "Thanh toán thất bại liên tiếp",
    severity: "MEDIUM",
    thresholdDesc: "≥ 3 giao dịch trạng thái FAILED/EXPIRED trên cùng hợp đồng trong 24 giờ",
    description:
      "Nhận diện lỗi cổng thanh toán hoặc thao tác thanh toán không thành công lặp lại nhiều lần.",
  },
  {
    code: "ABNORMAL_AMOUNT_VS_CONTRACT",
    name: "Số tiền vượt xa giá trị hợp đồng",
    severity: "CRITICAL",
    thresholdDesc: "Số tiền giao dịch ≥ 150% giá trị tiền thuê hoặc tiền cọc ghi trên hợp đồng",
    description:
      "Cảnh báo số tiền nộp vượt ngưỡng bất thường so với giá trị cam kết trong hợp đồng thuê.",
  },
] as const;

const RULE_MAP = new Map<RiskRuleCode, RiskRuleDefinition>(RISK_RULES.map((r) => [r.code, r]));

export type RiskCandidateInput = {
  fingerprint: string;
  ruleCode: RiskRuleCode;
  severity: RiskSeverity;
  contractId: string | null;
  paymentId: string | null;
  userId: string | null;
  reconciliationItemId: string | null;
  reasonDetail: string;
  evidence: Record<string, unknown>;
  detectedAt: string;
};

type PaymentScanRow = {
  id: string;
  contract_id: string;
  order_code: string;
  kind: "DEPOSIT" | "RENT";
  expected_amount: string;
  paid_amount: string;
  status: string;
  created_at: string;
  contract: {
    room_label: string;
    rent_amount: string;
    deposit_amount: string;
    tenant_id: string | null;
  } | null;
};

type ReconScanRow = {
  id: string;
  payment_id: string | null;
  contract_id: string | null;
  reference_code: string | null;
  match_status: string;
  bank_amount: string | null;
  system_amount: string | null;
  amount_diff: string;
  discrepancy_reason: string;
  created_at: string;
};

function absBigInt(v: bigint): bigint {
  return v < 0n ? -v : v;
}

const DEVIATION_ABS_THRESHOLD_VND = 500_000n; // 500.000 đ
const DEVIATION_PCT_THRESHOLD = 5n; // 5%
const DUPLICATE_WINDOW_MS = 30 * 60 * 1000; // 30 phút
const RAPID_WINDOW_MS = 15 * 60 * 1000; // 15 phút
const FAILURE_WINDOW_MS = 24 * 60 * 60 * 1000; // 24 giờ

/**
 * Hàm thuần đánh giá toàn bộ 5 quy tắc rủi ro (dùng chung cho API scan & unit tests).
 */
export function evaluateRiskRules(
  payments: PaymentScanRow[],
  reconciliationItems: ReconScanRow[],
): RiskCandidateInput[] {
  const alerts: RiskCandidateInput[] = [];
  const seenFingerprints = new Set<string>();

  const pushUnique = (item: RiskCandidateInput) => {
    if (seenFingerprints.has(item.fingerprint)) return;
    seenFingerprints.add(item.fingerprint);
    alerts.push(item);
  };

  // Nhóm payments theo hợp đồng (sắp xếp theo thời gian tăng dần)
  const byContract = new Map<string, PaymentScanRow[]>();
  for (const p of payments) {
    const list = byContract.get(p.contract_id) ?? [];
    list.push(p);
    byContract.set(p.contract_id, list);
  }
  for (const list of byContract.values()) {
    list.sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));
  }

  for (const p of payments) {
    const expected = BigInt(p.expected_amount);
    const paid = BigInt(p.paid_amount);
    const room = displayText(p.contract?.room_label ?? null) ?? "Phòng thuê";

    // Rule 2: Sai lệch số tiền lớn (khi có tiền thực trả > 0)
    if (paid > 0n && expected > 0n && paid !== expected) {
      const diff = absBigInt(paid - expected);
      const meetsPct = diff * 100n >= expected * DEVIATION_PCT_THRESHOLD;
      const meetsAbs = diff >= DEVIATION_ABS_THRESHOLD_VND;
      if (meetsPct || meetsAbs) {
        const pct = Number((diff * 1000n) / expected) / 10;
        const severity: RiskSeverity = diff >= 2_000_000n || pct >= 25 ? "CRITICAL" : "HIGH";
        pushUnique({
          fingerprint: `LARGE_AMOUNT_DEVIATION:payment:${p.id}`,
          ruleCode: "LARGE_AMOUNT_DEVIATION",
          severity,
          contractId: p.contract_id,
          paymentId: p.id,
          userId: p.contract?.tenant_id ?? null,
          reconciliationItemId: null,
          reasonDetail: `Giao dịch mã ${p.order_code} (${room}) có số tiền thực trả ${paid.toLocaleString("vi-VN")} đ lệch ${diff.toLocaleString("vi-VN")} đ (${pct}%) so với số dự kiến ${expected.toLocaleString("vi-VN")} đ.`,
          evidence: {
            orderCode: p.order_code,
            expectedAmount: expected.toString(),
            paidAmount: paid.toString(),
            diffAmount: (paid - expected).toString(),
            deviationPercent: pct,
            status: p.status,
          },
          detectedAt: p.created_at,
        });
      }
    }

    // Rule 5: Số tiền vượt xa giá trị hợp đồng (>= 150%)
    if (p.contract && paid > 0n) {
      const baseContractAmount =
        p.kind === "DEPOSIT" ? BigInt(p.contract.deposit_amount) : BigInt(p.contract.rent_amount);
      if (baseContractAmount > 0n && paid * 100n >= baseContractAmount * 150n) {
        const ratioPct = Number((paid * 100n) / baseContractAmount);
        pushUnique({
          fingerprint: `ABNORMAL_AMOUNT_VS_CONTRACT:payment:${p.id}`,
          ruleCode: "ABNORMAL_AMOUNT_VS_CONTRACT",
          severity: "CRITICAL",
          contractId: p.contract_id,
          paymentId: p.id,
          userId: p.contract.tenant_id ?? null,
          reconciliationItemId: null,
          reasonDetail: `Giao dịch mã ${p.order_code} (${room}) có số tiền ${paid.toLocaleString("vi-VN")} đ bằng ${ratioPct}% giá trị ${p.kind === "DEPOSIT" ? "tiền cọc" : "tiền thuê"} hợp đồng (${baseContractAmount.toLocaleString("vi-VN")} đ).`,
          evidence: {
            orderCode: p.order_code,
            kind: p.kind,
            paidAmount: paid.toString(),
            contractBaseAmount: baseContractAmount.toString(),
            ratioPercent: ratioPct,
          },
          detectedAt: p.created_at,
        });
      }
    }
  }

  // Kiểm tra theo hợp đồng: Trùng giao dịch trong 30p, Nhiều giao dịch liên tiếp trong 15p, Thất bại liên tiếp 24h
  for (const [contractId, list] of byContract.entries()) {
    const room = displayText(list[0]?.contract?.room_label ?? null) ?? "Phòng thuê";
    const tenantId = list[0]?.contract?.tenant_id ?? null;

    // Rule 1a: Trùng lệnh cùng hợp đồng + cùng loại + cùng số tiền dự kiến trong 30 phút
    for (let i = 1; i < list.length; i++) {
      const curr = list[i];
      const prev = list[i - 1];
      const deltaMs = Date.parse(curr.created_at) - Date.parse(prev.created_at);
      if (
        curr.kind === prev.kind &&
        curr.expected_amount === prev.expected_amount &&
        deltaMs >= 0 &&
        deltaMs <= DUPLICATE_WINDOW_MS
      ) {
        const mins = Math.max(1, Math.round(deltaMs / 60_000));
        pushUnique({
          fingerprint: `DUPLICATE_TX:payments:${prev.id}:${curr.id}`,
          ruleCode: "DUPLICATE_TX",
          severity: "HIGH",
          contractId,
          paymentId: curr.id,
          userId: tenantId,
          reconciliationItemId: null,
          reasonDetail: `Hai lệnh thanh toán ${curr.kind === "DEPOSIT" ? "tiền cọc" : "tiền thuê"} cùng số tiền ${BigInt(curr.expected_amount).toLocaleString("vi-VN")} đ trên ${room} phát sinh cách nhau ${mins} phút (mã ${prev.order_code} và ${curr.order_code}).`,
          evidence: {
            firstOrderCode: prev.order_code,
            secondOrderCode: curr.order_code,
            amount: curr.expected_amount,
            gapMinutes: mins,
          },
          detectedAt: curr.created_at,
        });
      }
    }

    // Rule 3: >= 3 giao dịch liên tiếp trong 15 phút
    for (let i = 0; i < list.length; i++) {
      const startMs = Date.parse(list[i].created_at);
      const windowItems = list.filter((p) => {
        const ms = Date.parse(p.created_at);
        return ms >= startMs && ms - startMs <= RAPID_WINDOW_MS;
      });
      if (windowItems.length >= 3) {
        const latest = windowItems[windowItems.length - 1];
        const windowBucket = Math.floor(startMs / RAPID_WINDOW_MS);
        pushUnique({
          fingerprint: `RAPID_CONSECUTIVE_TX:contract:${contractId}:bucket:${windowBucket}`,
          ruleCode: "RAPID_CONSECUTIVE_TX",
          severity: "MEDIUM",
          contractId,
          paymentId: latest.id,
          userId: tenantId,
          reconciliationItemId: null,
          reasonDetail: `Phát hiện ${windowItems.length} giao dịch liên tiếp trong 15 phút trên ${room} (các mã: ${windowItems.map((x) => x.order_code).join(", ")}).`,
          evidence: {
            count: windowItems.length,
            windowMinutes: 15,
            orderCodes: windowItems.map((x) => x.order_code),
          },
          detectedAt: latest.created_at,
        });
        break;
      }
    }

    // Rule 4: >= 3 giao dịch FAILED/EXPIRED trong 24 giờ
    const failed = list.filter((p) => p.status === "FAILED" || p.status === "EXPIRED");
    for (let i = 0; i < failed.length; i++) {
      const startMs = Date.parse(failed[i].created_at);
      const windowFails = failed.filter((p) => {
        const ms = Date.parse(p.created_at);
        return ms >= startMs && ms - startMs <= FAILURE_WINDOW_MS;
      });
      if (windowFails.length >= 3) {
        const latest = windowFails[windowFails.length - 1];
        const dayBucket = failed[i].created_at.slice(0, 10);
        pushUnique({
          fingerprint: `REPEATED_FAILURES:contract:${contractId}:day:${dayBucket}`,
          ruleCode: "REPEATED_FAILURES",
          severity: "MEDIUM",
          contractId,
          paymentId: latest.id,
          userId: tenantId,
          reconciliationItemId: null,
          reasonDetail: `${room} ghi nhận ${windowFails.length} giao dịch thất bại/hết hạn trong 24 giờ (mã: ${windowFails.map((x) => x.order_code).join(", ")}).`,
          evidence: {
            failedCount: windowFails.length,
            orderCodes: windowFails.map((x) => x.order_code),
          },
          detectedAt: latest.created_at,
        });
        break;
      }
    }
  }

  // Tích hợp kết quả đối soát ngân hàng (trùng sao kê & sai lệch lớn từ sao kê)
  for (const item of reconciliationItems) {
    if (item.match_status === "DUPLICATE") {
      pushUnique({
        fingerprint: `DUPLICATE_TX:recon:${item.id}`,
        ruleCode: "DUPLICATE_TX",
        severity: "HIGH",
        contractId: item.contract_id,
        paymentId: item.payment_id,
        userId: null,
        reconciliationItemId: item.id,
        reasonDetail: `Đối soát sao kê phát hiện giao dịch trùng lặp (mã tham chiếu ${item.reference_code ?? "N/A"}): ${item.discrepancy_reason}`,
        evidence: {
          referenceCode: item.reference_code,
          bankAmount: item.bank_amount,
          systemAmount: item.system_amount,
          source: "BANK_RECONCILIATION",
        },
        detectedAt: item.created_at,
      });
    } else if (item.match_status === "AMOUNT_MISMATCH") {
      const diff = absBigInt(BigInt(item.amount_diff));
      const sysAmt = item.system_amount ? BigInt(item.system_amount) : 0n;
      const meetsPct = sysAmt > 0n && diff * 100n >= sysAmt * DEVIATION_PCT_THRESHOLD;
      if (diff >= DEVIATION_ABS_THRESHOLD_VND || meetsPct) {
        pushUnique({
          fingerprint: `LARGE_AMOUNT_DEVIATION:recon:${item.id}`,
          ruleCode: "LARGE_AMOUNT_DEVIATION",
          severity: diff >= 2_000_000n ? "CRITICAL" : "HIGH",
          contractId: item.contract_id,
          paymentId: item.payment_id,
          userId: null,
          reconciliationItemId: item.id,
          reasonDetail: `Đối soát sao kê phát hiện sai lệch số tiền lớn (mã ${item.reference_code ?? "N/A"}): chênh ${diff.toLocaleString("vi-VN")} đ.`,
          evidence: {
            referenceCode: item.reference_code,
            bankAmount: item.bank_amount,
            systemAmount: item.system_amount,
            amountDiff: item.amount_diff,
            source: "BANK_RECONCILIATION",
          },
          detectedAt: item.created_at,
        });
      }
    }
  }

  return alerts;
}

export async function scanRiskAlerts(
  db: SupabaseClient,
  actorId?: string,
): Promise<{ evaluated: number; created: number }> {
  const [payments, reconItems, existingAlerts] = await Promise.all([
    readAll<PaymentScanRow>((from, to) =>
      db
        .from("payments")
        .select(
          "id,contract_id,order_code::text,kind,expected_amount::text,paid_amount::text,status,created_at,contract:rental_contracts(room_label,rent_amount::text,deposit_amount::text,tenant_id)",
        )
        .order("created_at", { ascending: false })
        .order("id")
        .range(from, to),
    ),
    readAll<ReconScanRow>((from, to) =>
      db
        .from("reconciliation_items")
        .select(
          "id,payment_id,contract_id,reference_code,match_status,bank_amount::text,system_amount::text,amount_diff::text,discrepancy_reason,created_at",
        )
        .in("match_status", ["DUPLICATE", "AMOUNT_MISMATCH"])
        .order("created_at", { ascending: false })
        .order("id")
        .range(from, to),
    ),
    readAll<{ fingerprint: string }>((from, to) =>
      db.from("risk_alerts").select("fingerprint").order("id").range(from, to),
    ),
  ]);

  const existingSet = new Set(existingAlerts.map((a) => a.fingerprint));
  const candidates = evaluateRiskRules(payments, reconItems);
  const toInsert = candidates.filter((c) => !existingSet.has(c.fingerprint));

  let created = 0;
  if (toInsert.length > 0) {
    const inserted = read<{ id: string; rule_code: RiskRuleCode }[]>(
      await db
        .from("risk_alerts")
        .insert(
          toInsert.map((c) => {
            const rule = RULE_MAP.get(c.ruleCode)!;
            return {
              fingerprint: c.fingerprint,
              rule_code: c.ruleCode,
              rule_name: rule.name,
              severity: c.severity,
              status: "OPEN",
              contract_id: c.contractId,
              payment_id: c.paymentId,
              user_id: c.userId,
              reconciliation_item_id: c.reconciliationItemId,
              threshold_desc: rule.thresholdDesc,
              reason_detail: c.reasonDetail,
              evidence: c.evidence,
              detected_at: c.detectedAt,
            };
          }),
        )
        .select("id,rule_code"),
    );

    created = inserted.length;
    if (inserted.length > 0) {
      read(
        await db.from("risk_alert_histories").insert(
          inserted.map((row) => ({
            alert_id: row.id,
            actor_id: actorId ?? null,
            from_status: null,
            to_status: "OPEN",
            reason: `Hệ thống quy tắc phát hiện tự động (${row.rule_code}) — chờ quản trị viên rà soát thủ công.`,
          })),
        ),
      );
    }
  }

  if (actorId) {
    read(
      await db.from("audit_logs").insert({
        actor_id: actorId,
        action: "ADMIN_RISK_SCAN",
        entity: "risk_alerts",
        entity_id: "scan",
        meta: { evaluated: candidates.length, created },
      }),
    );
  }

  return { evaluated: candidates.length, created };
}

export async function updateRiskAlertStatus(
  db: SupabaseClient,
  actorId: string,
  alertId: string,
  input: { status: RiskAlertStatus; reason: string },
): Promise<{ id: string; status: RiskAlertStatus }> {
  const existing = read<{ id: string; status: RiskAlertStatus; rule_code: string } | null>(
    await db.from("risk_alerts").select("id,status,rule_code").eq("id", alertId).maybeSingle(),
  );
  if (!existing) throw new ApiError("NOT_FOUND");

  const reason = input.reason.trim();
  if (reason.length < 5) {
    throw new ApiError("VALIDATION_ERROR", undefined, "Vui lòng nhập lý do xử lý tối thiểu 5 ký tự.");
  }

  const now = new Date().toISOString();
  const isFinal = input.status === "RESOLVED" || input.status === "DISMISSED";

  read(
    await db
      .from("risk_alerts")
      .update({
        status: input.status,
        latest_note: reason,
        resolved_by: isFinal ? actorId : null,
        resolved_at: isFinal ? now : null,
        updated_at: now,
      })
      .eq("id", alertId),
  );

  read(
    await db.from("risk_alert_histories").insert({
      alert_id: alertId,
      actor_id: actorId,
      from_status: existing.status,
      to_status: input.status,
      reason,
    }),
  );

  read(
    await db.from("audit_logs").insert({
      actor_id: actorId,
      action: "ADMIN_RISK_ALERT_UPDATE",
      entity: "risk_alerts",
      entity_id: alertId,
      meta: {
        ruleCode: existing.rule_code,
        fromStatus: existing.status,
        toStatus: input.status,
        reason: reason.slice(0, 200),
      },
    }),
  );

  return { id: alertId, status: input.status };
}

type RiskAlertDbRow = {
  id: string;
  rule_code: RiskRuleCode;
  rule_name: string;
  severity: RiskSeverity;
  status: RiskAlertStatus;
  contract_id: string | null;
  payment_id: string | null;
  user_id: string | null;
  reconciliation_item_id: string | null;
  threshold_desc: string;
  reason_detail: string;
  evidence: Record<string, unknown> | null;
  detected_at: string;
  updated_at: string;
  resolved_at: string | null;
  latest_note: string | null;
  contract: { room_label: string } | null;
  payment: { order_code: string } | null;
  user: { full_name: string | null } | null;
  resolver: { full_name: string | null; role: string } | null;
};

type RiskHistoryDbRow = {
  id: string;
  alert_id: string;
  from_status: string | null;
  to_status: string;
  reason: string;
  created_at: string;
  actor: { full_name: string | null; role: string } | null;
};

export async function getRiskOverview(
  db: SupabaseClient,
  filters?: { status?: string; severity?: string; ruleCode?: string },
): Promise<AdminRiskOverviewDto> {
  const [alerts, histories] = await Promise.all([
    readAll<RiskAlertDbRow>((from, to) =>
      db
        .from("risk_alerts")
        .select(
          "id,rule_code,rule_name,severity,status,contract_id,payment_id,user_id,reconciliation_item_id,threshold_desc,reason_detail,evidence,detected_at,updated_at,resolved_at,latest_note,contract:rental_contracts(room_label),payment:payments(order_code::text),user:profiles!user_id(full_name),resolver:profiles!resolved_by(full_name,role)",
        )
        .order("detected_at", { ascending: false })
        .order("id")
        .range(from, to),
    ),
    readAll<RiskHistoryDbRow>((from, to) =>
      db
        .from("risk_alert_histories")
        .select("id,alert_id,from_status,to_status,reason,created_at,actor:profiles!actor_id(full_name,role)")
        .order("created_at", { ascending: false })
        .order("id")
        .range(from, to),
    ),
  ]);

  const historyByAlert = new Map<string, RiskAlertHistoryDto[]>();
  for (const h of histories) {
    const list = historyByAlert.get(h.alert_id) ?? [];
    list.push({
      id: h.id,
      actorLabel: h.actor
        ? h.actor.role === "ADMIN_DEMO"
          ? "Quản trị viên"
          : shortName(h.actor.full_name)
        : "Hệ thống quy tắc",
      fromStatus: h.from_status,
      toStatus: h.to_status,
      reason: h.reason,
      createdAt: h.created_at,
    });
    historyByAlert.set(h.alert_id, list);
  }

  const summary = {
    total: alerts.length,
    open: 0,
    investigating: 0,
    resolved: 0,
    dismissed: 0,
    highCriticalOpen: 0,
  };
  for (const a of alerts) {
    if (a.status === "OPEN") summary.open++;
    else if (a.status === "INVESTIGATING") summary.investigating++;
    else if (a.status === "RESOLVED") summary.resolved++;
    else if (a.status === "DISMISSED") summary.dismissed++;
    if ((a.status === "OPEN" || a.status === "INVESTIGATING") && (a.severity === "HIGH" || a.severity === "CRITICAL")) {
      summary.highCriticalOpen++;
    }
  }

  let filtered = alerts;
  if (filters?.status) filtered = filtered.filter((a) => a.status === filters.status);
  if (filters?.severity) filtered = filtered.filter((a) => a.severity === filters.severity);
  if (filters?.ruleCode) filtered = filtered.filter((a) => a.rule_code === filters.ruleCode);

  const items: RiskAlertDto[] = filtered.map((a) => ({
    id: a.id,
    ruleCode: a.rule_code,
    ruleName: a.rule_name,
    severity: a.severity,
    status: a.status,
    contractId: a.contract_id,
    roomLabel: a.contract ? (displayText(a.contract.room_label) ?? "Phòng thuê") : null,
    paymentId: a.payment_id,
    orderCode: a.payment?.order_code ?? null,
    userId: a.user_id,
    userLabel: shortName(a.user?.full_name ?? null),
    reconciliationItemId: a.reconciliation_item_id,
    thresholdDesc: a.threshold_desc,
    reasonDetail: a.reason_detail,
    evidence: a.evidence ?? {},
    detectedAt: a.detected_at,
    updatedAt: a.updated_at,
    resolvedByLabel:
      a.resolver?.role === "ADMIN_DEMO" ? "Quản trị viên" : shortName(a.resolver?.full_name ?? null),
    resolvedAt: a.resolved_at,
    latestNote: a.latest_note,
    histories: historyByAlert.get(a.id) ?? [],
  }));

  return {
    rules: [...RISK_RULES],
    summary,
    items,
  };
}
