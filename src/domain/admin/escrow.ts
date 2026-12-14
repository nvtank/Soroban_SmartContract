import type { SupabaseClient } from "@supabase/supabase-js";
import type { ContractStatus, DepositStatus, PaymentStatus } from "@/domain/states";
import type {
  AdminEscrowOverviewDto,
  EscrowContractBreakdownDto,
  EscrowMovementRowDto,
  ReconciliationMatchStatus,
} from "./dto";
import { displayText, fullDisplayName, readAll } from "./read";

type ContractRow = {
  id: string;
  landlord_id?: string;
  tenant_id?: string | null;
  room_label: string;
  status: ContractStatus;
  deposit_amount: string;
  landlord: { full_name: string | null } | null;
  tenant: { full_name: string | null } | null;
};

type DepositRow = {
  contract_id: string;
  status: DepositStatus;
  paid_amount: string;
  refund_amount: string;
  deducted_amount: string;
};

type PaymentRow = {
  id: string;
  contract_id: string;
  order_code: string;
  kind: "DEPOSIT" | "RENT";
  expected_amount: string;
  paid_amount: string;
  status: PaymentStatus;
  provider: string;
  is_simulated: boolean;
  created_at: string;
};

type BatchRow = {
  id: string;
  file_name: string;
  bank_name: string;
  statement_date: string | null;
  closing_balance: string;
  created_at: string;
};

type ReconRow = {
  payment_id: string | null;
  contract_id: string | null;
  match_status: ReconciliationMatchStatus;
  resolution_status: string;
  bank_amount: string | null;
  system_amount: string | null;
  amount_diff: string;
};

const HELD_DEPOSIT_STATUSES = new Set<DepositStatus>(["RECORDED", "PENDING_REFUND", "PENDING_DISPUTE"]);
const FUNDED_PAYMENT_STATUSES = new Set<PaymentStatus>(["CONFIRMED", "OVERPAID", "UNDERPAID"]);

function absBigInt(v: bigint): bigint {
  return v < 0n ? -v : v;
}

/**
 * Tổng hợp theo dõi tiền lưu ký (mô phỏng VND) bằng số nguyên BigInt.
 * NGUYÊN TẮC: Chỉ theo dõi, phân biệt rõ 3 số dư (sao kê mô phỏng / RentFlow ghi nhận / chưa đối soát),
 * KHÔNG có bất kỳ thao tác tự chuyển/rút/giải ngân nào.
 */
export async function getEscrowOverview(db: SupabaseClient): Promise<AdminEscrowOverviewDto> {
  const [contracts, deposits, payments, batches, reconItems] = await Promise.all([
    readAll<ContractRow>((from, to) =>
      db
        .from("rental_contracts")
        .select(
          "id,landlord_id,tenant_id,room_label,status,deposit_amount::text,landlord:profiles!landlord_id(full_name),tenant:profiles!tenant_id(full_name)",
        )
        .order("created_at", { ascending: false })
        .order("id")
        .range(from, to),
    ),
    readAll<DepositRow>((from, to) =>
      db
        .from("deposits")
        .select("contract_id,status,paid_amount::text,refund_amount::text,deducted_amount::text")
        .order("contract_id")
        .range(from, to),
    ),
    readAll<PaymentRow>((from, to) =>
      db
        .from("payments")
        .select(
          "id,contract_id,order_code::text,kind,expected_amount::text,paid_amount::text,status,provider,is_simulated,created_at",
        )
        .order("created_at", { ascending: false })
        .order("id")
        .range(from, to),
    ),
    readAll<BatchRow>((from, to) =>
      db
        .from("bank_statement_batches")
        .select("id,file_name,bank_name,statement_date,closing_balance::text,created_at")
        .order("created_at", { ascending: false })
        .order("id")
        .range(from, to),
    ),
    readAll<ReconRow>((from, to) =>
      db
        .from("reconciliation_items")
        .select(
          "payment_id,contract_id,match_status,resolution_status,bank_amount::text,system_amount::text,amount_diff::text",
        )
        .order("created_at", { ascending: false })
        .order("id")
        .range(from, to),
    ),
  ]);

  const depositByContract = new Map(deposits.map((d) => [d.contract_id, d]));
  const contractById = new Map(contracts.map((c) => [c.id, c]));

  // Map trạng thái đối soát mới nhất theo payment_id
  const reconByPayment = new Map<string, ReconciliationMatchStatus>();
  const unreconciledCountByContract = new Map<string, number>();
  let unreconciledAmount = 0n;

  for (const r of reconItems) {
    if (r.payment_id && !reconByPayment.has(r.payment_id)) {
      reconByPayment.set(r.payment_id, r.match_status);
    }
    if (r.match_status !== "MATCHED" && r.resolution_status === "PENDING") {
      if (r.contract_id) {
        unreconciledCountByContract.set(
          r.contract_id,
          (unreconciledCountByContract.get(r.contract_id) ?? 0) + 1,
        );
      }
      const diffAbs = absBigInt(BigInt(r.amount_diff));
      const fallbackAmt = r.bank_amount ? BigInt(r.bank_amount) : r.system_amount ? BigInt(r.system_amount) : 0n;
      unreconciledAmount += diffAbs > 0n ? diffAbs : fallbackAmt;
    }
  }

  let depositHeld = 0n;
  let depositPendingRefund = 0n;
  let depositPendingDispute = 0n;
  let depositRefundedTotal = 0n;
  let depositDeductedTotal = 0n;

  for (const d of deposits) {
    const paid = BigInt(d.paid_amount);
    const refunded = BigInt(d.refund_amount);
    const deducted = BigInt(d.deducted_amount);
    if (HELD_DEPOSIT_STATUSES.has(d.status)) depositHeld += paid;
    if (d.status === "PENDING_REFUND") depositPendingRefund += paid;
    if (d.status === "PENDING_DISPUTE") depositPendingDispute += paid;
    depositRefundedTotal += refunded;
    depositDeductedTotal += deducted;
  }

  let rentPassThrough = 0n;
  let depositInflow = 0n;
  let pendingInflow = 0n;
  let overpaidSurplus = 0n;

  const rentByContract = new Map<string, bigint>();
  const pendingByContract = new Map<string, bigint>();
  const overpaidByContract = new Map<string, bigint>();

  for (const p of payments) {
    const expected = BigInt(p.expected_amount);
    const paid = BigInt(p.paid_amount);
    if (FUNDED_PAYMENT_STATUSES.has(p.status)) {
      if (p.kind === "RENT") {
        rentPassThrough += paid;
        rentByContract.set(p.contract_id, (rentByContract.get(p.contract_id) ?? 0n) + paid);
      } else {
        depositInflow += paid;
      }
      if (paid > expected) {
        const surplus = paid - expected;
        overpaidSurplus += surplus;
        overpaidByContract.set(p.contract_id, (overpaidByContract.get(p.contract_id) ?? 0n) + surplus);
      }
    } else if (p.status === "PENDING") {
      pendingInflow += expected;
      pendingByContract.set(p.contract_id, (pendingByContract.get(p.contract_id) ?? 0n) + expected);
    }
  }

  // Nếu chưa có payment dòng cọc nhưng deposit đã RECORDED (seed cũ), đảm bảo tổng tiền vào không nhỏ hơn tiền cọc
  const effectiveDepositInflow = depositInflow > depositHeld ? depositInflow : depositHeld + depositRefundedTotal + depositDeductedTotal;
  const totalInflow = effectiveDepositInflow + rentPassThrough;
  // Tiền thuê mô phỏng chuyển chủ nhà + cọc đã hoàn/khấu trừ
  const totalOutflow = rentPassThrough + depositRefundedTotal + depositDeductedTotal;
  // Số dư lưu ký RentFlow ghi nhận = cọc đang bảo chứng + tiền nộp thừa chưa xử lý
  const rentflowRecordedBalance = depositHeld + overpaidSurplus;
  const refundObligation = depositHeld + overpaidSurplus;

  const latestBatch = batches[0] ?? null;
  const bankStatementBalance = latestBatch ? BigInt(latestBatch.closing_balance) : 0n;
  const balanceVariance = latestBatch ? bankStatementBalance - rentflowRecordedBalance : 0n;

  const contractRows: EscrowContractBreakdownDto[] = contracts.map((c) => {
    const dep = depositByContract.get(c.id);
    const depStatus: DepositStatus = dep?.status ?? "UNPAID";
    const held = dep && HELD_DEPOSIT_STATUSES.has(dep.status) ? BigInt(dep.paid_amount) : 0n;
    const refunded = dep ? BigInt(dep.refund_amount) : 0n;
    const deducted = dep ? BigInt(dep.deducted_amount) : 0n;
    const surplus = overpaidByContract.get(c.id) ?? 0n;

    return {
      contractId: c.id,
      roomLabel: displayText(c.room_label) ?? "Phòng thuê",
      landlordId: c.landlord_id,
      landlordLabel: fullDisplayName(c.landlord?.full_name ?? null) ?? "Chủ nhà",
      tenantId: c.tenant_id ?? null,
      tenantLabel: fullDisplayName(c.tenant?.full_name ?? null),
      contractStatus: c.status,
      depositStatus: depStatus,
      depositExpected: c.deposit_amount,
      depositHeld: held.toString(),
      depositRefunded: refunded.toString(),
      depositDeducted: deducted.toString(),
      rentCollected: (rentByContract.get(c.id) ?? 0n).toString(),
      pendingAmount: (pendingByContract.get(c.id) ?? 0n).toString(),
      overpaidSurplus: surplus.toString(),
      refundObligation: (held + surplus).toString(),
      unreconciledCount: unreconciledCountByContract.get(c.id) ?? 0,
    };
  });

  const movements: EscrowMovementRowDto[] = payments.slice(0, 60).map((p) => {
    const contract = contractById.get(p.contract_id);
    return {
      paymentId: p.id,
      orderCode: p.order_code,
      contractId: p.contract_id,
      roomLabel: displayText(contract?.room_label ?? null) ?? "Phòng thuê",
      kind: p.kind,
      direction: "INFLOW",
      expectedAmount: p.expected_amount,
      paidAmount: p.paid_amount,
      status: p.status,
      provider: p.provider === "PAYOS" ? "PAYOS" : "SIMULATED",
      isSimulated: p.is_simulated,
      reconciliationStatus: reconByPayment.get(p.id) ?? "UNCHECKED",
      occurredAt: p.created_at,
    };
  });

  return {
    generatedAt: new Date().toISOString(),
    isSimulated: true,
    balances: {
      bankStatementBalance: bankStatementBalance.toString(),
      rentflowRecordedBalance: rentflowRecordedBalance.toString(),
      balanceVariance: balanceVariance.toString(),
      unreconciledAmount: unreconciledAmount.toString(),
      depositHeld: depositHeld.toString(),
      depositPendingRefund: depositPendingRefund.toString(),
      depositPendingDispute: depositPendingDispute.toString(),
      rentPassThrough: rentPassThrough.toString(),
      totalInflow: totalInflow.toString(),
      totalOutflow: totalOutflow.toString(),
      pendingInflow: pendingInflow.toString(),
      refundObligation: refundObligation.toString(),
      overpaidSurplus: overpaidSurplus.toString(),
    },
    latestStatement: latestBatch
      ? {
          batchId: latestBatch.id,
          fileName: latestBatch.file_name,
          bankName: latestBatch.bank_name,
          statementDate: latestBatch.statement_date,
          importedAt: latestBatch.created_at,
        }
      : null,
    contracts: contractRows,
    movements,
  };
}
