import type { SupabaseClient } from "@supabase/supabase-js";
import type { AdminRevenueDto, PlatformFeeEntryDto, PlatformFeeStatus, PlatformFeeType } from "./dto";
import { displayText, readAll } from "./read";

const FEE_TYPE_LABELS: Record<PlatformFeeType, string> = {
  CONTRACT_SERVICE_FEE: "Phí dịch vụ bảo chứng hợp đồng",
  PAYMENT_PROCESSING_FEE: "Phí xử lý giao dịch",
  SUBSCRIPTION_PLAN: "Gói thuê bao chủ nhà",
};

type FeeDbRow = {
  id: string;
  contract_id: string | null;
  payment_id: string | null;
  fee_type: PlatformFeeType;
  label: string;
  amount: string;
  status: PlatformFeeStatus;
  incurred_at: string;
  collected_at: string | null;
  is_simulated: boolean;
  note: string | null;
  contract: { room_label: string } | null;
};

type DepositHeldRow = { status: string; paid_amount: string };
type RentPaymentRow = { kind: string; status: string; paid_amount: string };

const HELD_STATUSES = new Set(["RECORDED", "PENDING_REFUND", "PENDING_DISPUTE"]);
const FUNDED_STATUSES = new Set(["CONFIRMED", "OVERPAID", "UNDERPAID"]);

/**
 * Báo cáo doanh thu phí RentFlow.
 * NGUYÊN TẮC KẾ TOÁN TRUNG THỰC:
 * - CHỈ cộng phí RentFlow thực sự được hưởng từ bảng platform_fee_entries.
 * - Tách riêng Đã thu (COLLECTED) và Phải thu (RECEIVABLE).
 * - TUYỆT ĐỐI KHÔNG cộng tiền thuê hoặc tiền cọc bảo chứng vào doanh thu.
 * - Chỉ hiển thị loại phí giao dịch / gói thuê bao khi có bản ghi phát sinh thực tế.
 */
export async function getRevenueOverview(
  db: SupabaseClient,
  filters?: { from?: string; to?: string; status?: string },
): Promise<AdminRevenueDto> {
  const [feeRows, deposits, payments] = await Promise.all([
    readAll<FeeDbRow>((from, to) =>
      db
        .from("platform_fee_entries")
        .select(
          "id,contract_id,payment_id,fee_type,label,amount::text,status,incurred_at,collected_at,is_simulated,note,contract:rental_contracts(room_label)",
        )
        .order("incurred_at", { ascending: false })
        .order("id")
        .range(from, to),
    ),
    readAll<DepositHeldRow>((from, to) =>
      db.from("deposits").select("status,paid_amount::text").order("contract_id").range(from, to),
    ),
    readAll<RentPaymentRow>((from, to) =>
      db.from("payments").select("kind,status,paid_amount::text").order("id").range(from, to),
    ),
  ]);

  let filtered = feeRows;
  if (filters?.from) {
    const fromMs = Date.parse(filters.from);
    if (!Number.isNaN(fromMs)) filtered = filtered.filter((r) => Date.parse(r.incurred_at) >= fromMs);
  }
  if (filters?.to) {
    const toMs = Date.parse(filters.to);
    if (!Number.isNaN(toMs)) filtered = filtered.filter((r) => Date.parse(r.incurred_at) <= toMs);
  }
  if (filters?.status) {
    filtered = filtered.filter((r) => r.status === filters.status);
  }

  let collectedTotal = 0n;
  let receivableTotal = 0n;
  let waivedTotal = 0n;

  const grouped = new Map<
    PlatformFeeType,
    { collected: bigint; receivable: bigint; count: number }
  >();

  for (const row of filtered) {
    const amount = BigInt(row.amount);
    const bucket = grouped.get(row.fee_type) ?? { collected: 0n, receivable: 0n, count: 0 };
    bucket.count++;
    if (row.status === "COLLECTED") {
      collectedTotal += amount;
      bucket.collected += amount;
    } else if (row.status === "RECEIVABLE") {
      receivableTotal += amount;
      bucket.receivable += amount;
    } else if (row.status === "WAIVED") {
      waivedTotal += amount;
    }
    grouped.set(row.fee_type, bucket);
  }

  // Chỉ hiển thị các loại phí thực sự có dữ liệu (count > 0)
  const byType = ([...grouped.entries()] as [PlatformFeeType, { collected: bigint; receivable: bigint; count: number }][])
    .filter(([, bucket]) => bucket.count > 0)
    .map(([feeType, bucket]) => ({
      feeType,
      label: FEE_TYPE_LABELS[feeType],
      collectedAmount: bucket.collected.toString(),
      receivableAmount: bucket.receivable.toString(),
      count: bucket.count,
    }));

  const depositHeld = deposits.reduce(
    (sum, d) => sum + (HELD_STATUSES.has(d.status) ? BigInt(d.paid_amount) : 0n),
    0n,
  );
  const rentCollected = payments.reduce(
    (sum, p) => sum + (p.kind === "RENT" && FUNDED_STATUSES.has(p.status) ? BigInt(p.paid_amount) : 0n),
    0n,
  );

  const entries: PlatformFeeEntryDto[] = filtered.map((row) => ({
    id: row.id,
    contractId: row.contract_id,
    roomLabel: row.contract ? (displayText(row.contract.room_label) ?? "Phòng thuê") : null,
    paymentId: row.payment_id,
    feeType: row.fee_type,
    label: row.label,
    amount: row.amount,
    status: row.status,
    incurredAt: row.incurred_at,
    collectedAt: row.collected_at,
    isSimulated: row.is_simulated,
    note: row.note,
  }));

  return {
    generatedAt: new Date().toISOString(),
    summary: {
      collectedTotal: collectedTotal.toString(),
      receivableTotal: receivableTotal.toString(),
      waivedTotal: waivedTotal.toString(),
      entryCount: filtered.length,
    },
    byType,
    excludedPassThrough: {
      depositHeld: depositHeld.toString(),
      rentCollected: rentCollected.toString(),
    },
    entries,
  };
}
