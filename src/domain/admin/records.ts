import type { SupabaseClient } from "@supabase/supabase-js";
import type { AccountStatus, AdminScope, KycStatus, UserRole } from "@/domain/dto";
import { ApiError } from "@/lib/api/http";
import { getExplorerTxUrl } from "@/lib/stellar/explorer";
import type {
  AdminContractDetailDto,
  AdminContractRow,
  AdminOnchainRow,
  AdminPaymentRow,
  AdminRecoveryRow,
  AdminRefundSummaryRow,
  AdminUserDetailDto,
  AdminUserRow,
} from "./dto";
import { recentEvents } from "./events";
import { computeDaysUntil } from "./properties";
import {
  bounds,
  displayText,
  fullDisplayName,
  ilikeAny,
  isId,
  like,
  maskPhone,
  pageOf,
  read,
  readAll,
  type AdminQuery,
} from "./read";
import { countIn, dailyPoints, dailyStart, dayKey } from "./series";

type Count = { count: number }[];
type Name = { full_name: string | null; phone?: string | null } | null;

type UserRecord = {
  id: string;
  role: UserRole;
  full_name: string | null;
  phone: string | null;
  account_status?: AccountStatus;
  kyc_status?: KycStatus;
  kyc_note?: string | null;
  admin_scope?: AdminScope;
  locked_reason?: string | null;
  locked_at?: string | null;
  created_at: string;
  last_active_at: string | null;
  landlord: Count;
  tenant: Count;
  passkeys: Count;
  wallet: { stellar_public_key: string } | null;
};

const userFields = `id,role,full_name,phone,account_status,kyc_status,kyc_note,admin_scope,locked_reason,locked_at,created_at,last_active_at,
  landlord:rental_contracts!landlord_id(count),tenant:rental_contracts!tenant_id(count),
  passkeys:passkey_credentials(count),wallet:custody_wallets(stellar_public_key)`;

function userRow(row: UserRecord): AdminUserRow {
  const key = row.wallet?.stellar_public_key;
  return {
    id: row.id,
    fullName: displayText(row.full_name),
    phoneMasked: maskPhone(row.phone),
    role: row.role,
    accountStatus: row.account_status ?? "ACTIVE",
    kycStatus: row.kyc_status ?? "UNVERIFIED",
    kycNote: displayText(row.kyc_note ?? null),
    adminScope: row.admin_scope ?? (row.role === "ADMIN_DEMO" ? "OPERATOR" : "NONE"),
    lockedReason: displayText(row.locked_reason ?? null),
    lockedAt: row.locked_at ?? null,
    createdAt: row.created_at,
    lastActiveAt: row.last_active_at,
    contractCount: (row.landlord[0]?.count ?? 0) + (row.tenant[0]?.count ?? 0),
    hasPasskey: (row.passkeys[0]?.count ?? 0) > 0,
    walletPublicKey: key && /^G[A-Z2-7]{55}$/.test(key) ? key : null,
  };
}

export async function listUsers(db: SupabaseClient, query: AdminQuery) {
  let rows = db.from("profiles").select(userFields, { count: "exact" });
  if (query.role) rows = rows.eq("role", query.role);
  if (query.kyc) rows = rows.eq("kyc_status", query.kyc);
  if (query.accountStatus) rows = rows.eq("account_status", query.accountStatus);
  if (query.q) {
    rows = isId(query.q)
      ? rows.eq("id", query.q)
      : rows.or(ilikeAny(["full_name", "phone"], query.q));
  }
  const sorted =
    query.sort === "active" || query.sort === "lastActive"
      ? rows.order("last_active_at", { ascending: false, nullsFirst: false })
      : query.sort === "name"
        ? rows.order("full_name", { nullsFirst: false })
        : rows.order("created_at", { ascending: query.sort === "oldest" });
  const result = await sorted.order("id").range(...bounds(query));
  return pageOf(read<UserRecord[]>(result).map(userRow), result, query);
}

type ContractRecord = {
  id: string;
  landlord_id?: string;
  tenant_id?: string | null;
  tenant_phone_invited?: string | null;
  room_label: string;
  status: AdminContractRow["status"];
  deposit: { status: AdminContractRow["depositStatus"] } | null;
  dispute: { status: AdminContractRow["disputeStatus"] } | null;
  landlord: Name;
  tenant: Name;
  rent_amount: string;
  deposit_amount: string;
  start_date?: string;
  end_date?: string;
  created_at: string;
  overdue: Count;
  confirmed: Count;
  chain: Count;
};

const contractFields = `id,landlord_id,tenant_id,tenant_phone_invited,room_label,status,rent_amount::text,deposit_amount::text,start_date,end_date,created_at,
  deposit:deposits(status),dispute:disputes(status),landlord:profiles!landlord_id(full_name,phone),tenant:profiles!tenant_id(full_name,phone),
  overdue:rent_periods(count),confirmed:onchain_txs(count),chain:onchain_txs(count)`;

const roomLabel = (value: string | null) => displayText(value) ?? "Phòng thuê";

function contractRow(row: ContractRecord): AdminContractRow {
  const daysUntilEnd = row.status === "ACTIVE" ? computeDaysUntil(row.end_date ?? null) : null;
  const isExpiringSoon = daysUntilEnd !== null && daysUntilEnd >= 0 && daysUntilEnd <= 30;
  return {
    id: row.id,
    roomLabel: roomLabel(row.room_label),
    status: row.status,
    depositStatus: row.deposit?.status ?? "UNPAID",
    disputeStatus: row.dispute?.status ?? "NONE",
    landlordId: row.landlord_id,
    landlordLabel: fullDisplayName(row.landlord?.full_name ?? null) ?? "Chủ nhà",
    landlordPhoneMasked: row.landlord?.phone ? maskPhone(row.landlord.phone) : undefined,
    tenantId: row.tenant_id ?? null,
    tenantLabel: fullDisplayName(row.tenant?.full_name ?? null),
    tenantPhoneMasked: row.tenant?.phone ? maskPhone(row.tenant.phone) : null,
    tenantPhoneInvitedMasked: row.tenant_phone_invited ? maskPhone(row.tenant_phone_invited) : null,
    rentAmount: row.rent_amount,
    depositAmount: row.deposit_amount,
    overduePeriods: row.overdue[0]?.count ?? 0,
    onchain: { confirmed: row.confirmed[0]?.count ?? 0, total: row.chain[0]?.count ?? 0 },
    startDate: row.start_date,
    endDate: row.end_date,
    daysUntilEnd,
    isExpiringSoon,
    createdAt: row.created_at,
  };
}

function contractQuery(db: SupabaseClient, count?: "exact") {
  return db
    .from("rental_contracts")
    .select(contractFields, { count })
    .eq("overdue.status", "OVERDUE")
    .eq("confirmed.status", "CONFIRMED");
}

async function matchingProfiles(db: SupabaseClient, query: string) {
  return (
    await readAll<{ id: string }>((from, to) =>
      db.from("profiles").select("id").or(ilikeAny(["full_name", "phone"], query)).order("id").range(from, to),
    )
  ).map((profile) => profile.id);
}

export async function listContracts(db: SupabaseClient, query: AdminQuery) {
  let rows = contractQuery(db, "exact");
  if (query.status) rows = rows.eq("status", query.status);
  if (query.expiring === "soon") {
    const today = new Date().toISOString().slice(0, 10);
    const in30Days = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);
    rows = rows.eq("status", "ACTIVE").gte("end_date", today).lte("end_date", in30Days);
  }
  if (query.q) {
    const profileIds = await matchingProfiles(db, query.q);
    const filters = [ilikeAny(["room_label"], query.q)];
    if (isId(query.q)) filters.push(`id.eq.${query.q}`);
    if (profileIds.length) {
      const joined = profileIds.join(",");
      filters.push(`landlord_id.in.(${joined})`, `tenant_id.in.(${joined})`);
    }
    rows = rows.or(filters.join(","));
  }
  rows =
    query.sort === "room" || query.sort === "name"
      ? rows.order("room_label")
      : rows.order("created_at", { ascending: query.sort === "oldest" });
  const result = await rows.order("id").range(...bounds(query));
  return pageOf(read<ContractRecord[]>(result).map(contractRow), result, query);
}

type Room = { room_label: string } | null;
type PaymentRecord = {
  id: string;
  contract_id: string;
  order_code: string;
  room: Room;
  kind: AdminPaymentRow["kind"];
  period_no: number | null;
  business_amount?: string;
  expected_amount: string;
  paid_amount: string;
  status: AdminPaymentRow["status"];
  provider: string;
  is_simulated: boolean;
  settled_at?: string | null;
  created_at: string;
};

const paymentFields = `id,contract_id,order_code::text,kind,period_no,business_amount::text,expected_amount::text,
  paid_amount::text,status,provider,is_simulated,settled_at,created_at,room:rental_contracts(room_label)`;
export const fundedStatuses = new Set(["CONFIRMED", "UNDERPAID", "OVERPAID"]);

async function paymentRows(db: SupabaseClient, rows: PaymentRecord[]): Promise<AdminPaymentRow[]> {
  const codes = rows
    .filter((payment) => fundedStatuses.has(payment.status))
    .map((payment) => payment.order_code);
  const dates = new Map<string, string>();
  const counts = new Map<string, number>();
  for (let offset = 0; offset < codes.length; offset += 100) {
    const events = await readAll<{ order_code: string; created_at: string }>((from, to) =>
      db
        .from("payment_events")
        .select("order_code::text,created_at")
        .in("order_code", codes.slice(offset, offset + 100))
        .order("created_at", { ascending: false })
        .order("id")
        .range(from, to),
    );
    for (const event of events) {
      if (!dates.has(event.order_code)) dates.set(event.order_code, event.created_at);
      counts.set(event.order_code, (counts.get(event.order_code) ?? 0) + 1);
    }
  }
  return rows.map((row) => ({
    id: row.id,
    contractId: row.contract_id,
    roomLabel: roomLabel(row.room?.room_label ?? null),
    orderCode: row.order_code,
    kind: row.kind,
    periodNo: row.period_no,
    businessAmount: row.business_amount ?? row.expected_amount,
    expectedAmount: row.expected_amount,
    paidAmount: row.paid_amount,
    status: row.status,
    provider: row.provider === "PAYOS" ? "PAYOS" : "SIMULATED",
    isSimulated: row.is_simulated,
    eventCount: counts.get(row.order_code) ?? 0,
    createdAt: row.created_at,
    settledAt: dates.get(row.order_code) ?? row.settled_at ?? null,
  }));
}

type OnchainRecord = {
  id: string;
  contract_id: string | null;
  room: Room;
  action: string;
  status: AdminOnchainRow["status"];
  tx_hash: string | null;
  retry_count: number;
  created_at: string;
  updated_at: string;
};

const onchainFields =
  "id,contract_id,action,status,tx_hash,retry_count,created_at,updated_at,room:rental_contracts(room_label)";
const onchainActions = new Set([
  "create_contract",
  "tenant_confirm",
  "record_deposit_paid",
  "record_rent_paid",
  "request_refund",
  "approve_refund",
  "propose_deduction",
  "respond_deduction",
  "open_dispute",
  "resolve_dispute",
  "mark_overdue",
  "extend_due",
]);

function onchainRow(row: OnchainRecord): AdminOnchainRow {
  const hash = row.tx_hash && /^[0-9a-f]{64}$/i.test(row.tx_hash) ? row.tx_hash : null;
  return {
    id: row.id,
    contractId: row.contract_id,
    roomLabel: displayText(row.room?.room_label ?? null),
    action: onchainActions.has(row.action) ? row.action : "other",
    status: row.status,
    txHash: hash,
    explorerUrl: hash ? getExplorerTxUrl(hash) : null,
    retryCount: row.retry_count,
    error: row.status === "FAILED" ? "Giao dịch trên chuỗi thất bại." : null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function matchingRooms(db: SupabaseClient, query: string) {
  return (
    await readAll<{ id: string }>((from, to) =>
      db.from("rental_contracts").select("id").ilike("room_label", like(query)).order("id").range(from, to),
    )
  ).map((room) => room.id);
}

export async function listPayments(db: SupabaseClient, query: AdminQuery) {
  let rows = db.from("payments").select(paymentFields, { count: "exact" });
  if (query.status) rows = rows.eq("status", query.status);
  if (query.kind && (query.kind === "DEPOSIT" || query.kind === "RENT")) rows = rows.eq("kind", query.kind);
  if (query.q) {
    const rooms = await matchingRooms(db, query.q);
    const filters = [ilikeAny(["provider", "kind"], query.q)];
    if (/^\d{4,}$/.test(query.q)) filters.push(`order_code.eq.${query.q}`);
    if (isId(query.q)) filters.push(`id.eq.${query.q}`, `contract_id.eq.${query.q}`);
    if (rooms.length) filters.push(`contract_id.in.(${rooms.join(",")})`);
    rows = rows.or(filters.join(","));
  }
  const result = await rows
    .order("created_at", { ascending: false })
    .order("id")
    .range(...bounds(query));
  return pageOf(await paymentRows(db, read<PaymentRecord[]>(result)), result, query);
}

type DepositRefundDbRow = {
  contract_id: string;
  status: AdminRefundSummaryRow["depositStatus"];
  paid_amount: string;
  refund_amount: string;
  deducted_amount: string;
  landlord_refund_amount: string | null;
  tenant_refund_amount: string | null;
  created_at: string;
  contract: {
    landlord_id?: string;
    tenant_id?: string | null;
    room_label: string;
    landlord: Name;
    tenant: Name;
  } | null;
};

export async function listRefunds(db: SupabaseClient): Promise<AdminRefundSummaryRow[]> {
  const rows = await readAll<DepositRefundDbRow>((from, to) =>
    db
      .from("deposits")
      .select(
        "contract_id,status,paid_amount::text,refund_amount::text,deducted_amount::text,landlord_refund_amount::text,tenant_refund_amount::text,created_at,contract:rental_contracts(landlord_id,tenant_id,room_label,landlord:profiles!landlord_id(full_name),tenant:profiles!tenant_id(full_name))",
      )
      .in("status", ["PENDING_REFUND", "PENDING_DISPUTE", "REFUNDED", "DEDUCTED"])
      .order("created_at", { ascending: false })
      .order("contract_id")
      .range(from, to),
  );

  return rows.map((r) => ({
    contractId: r.contract_id,
    roomLabel: roomLabel(r.contract?.room_label ?? null),
    landlordId: r.contract?.landlord_id,
    landlordLabel: fullDisplayName(r.contract?.landlord?.full_name ?? null) ?? "Chủ nhà",
    tenantId: r.contract?.tenant_id ?? null,
    tenantLabel: fullDisplayName(r.contract?.tenant?.full_name ?? null),
    depositStatus: r.status,
    paidAmount: r.paid_amount,
    refundAmount: r.refund_amount,
    deductedAmount: r.deducted_amount,
    landlordRefundAmount: r.landlord_refund_amount,
    tenantRefundAmount: r.tenant_refund_amount,
    createdAt: r.created_at,
  }));
}

export async function listOnchain(db: SupabaseClient, query: AdminQuery) {
  let rows = db.from("onchain_txs").select(onchainFields, { count: "exact" });
  if (query.status) rows = rows.eq("status", query.status);
  if (query.q) {
    const rooms = await matchingRooms(db, query.q);
    const filters = [ilikeAny(["action", "tx_hash"], query.q)];
    if (isId(query.q)) filters.push(`id.eq.${query.q}`, `contract_id.eq.${query.q}`);
    if (rooms.length) filters.push(`contract_id.in.(${rooms.join(",")})`);
    rows = rows.or(filters.join(","));
  }
  const result = await rows
    .order("created_at", { ascending: false })
    .order("id")
    .range(...bounds(query));
  return pageOf(read<OnchainRecord[]>(result).map(onchainRow), result, query);
}

export async function getOnchain(db: SupabaseClient, id: string) {
  const row = read<OnchainRecord | null>(
    await db.from("onchain_txs").select(onchainFields).eq("id", id).maybeSingle(),
  );
  if (!row) throw new ApiError("NOT_FOUND");
  return onchainRow(row);
}

type PeriodRecord = {
  period_no: number;
  due_date: string;
  amount_due: string;
  amount_paid: string;
  late_fee: string;
  status: AdminContractDetailDto["periods"][number]["status"];
};

export async function getContract(db: SupabaseClient, id: string): Promise<AdminContractDetailDto> {
  const row = read<ContractRecord | null>(await contractQuery(db).eq("id", id).maybeSingle());
  if (!row) throw new ApiError("NOT_FOUND");
  const [periods, payments, txs, events] = await Promise.all([
    readAll<PeriodRecord>((from, to) =>
      db
        .from("rent_periods")
        .select("period_no,due_date,amount_due::text,amount_paid::text,late_fee::text,status")
        .eq("contract_id", id)
        .order("period_no")
        .range(from, to),
    ),
    readAll<PaymentRecord>((from, to) =>
      db
        .from("payments")
        .select(paymentFields)
        .eq("contract_id", id)
        .order("created_at", { ascending: false })
        .order("id")
        .range(from, to),
    ),
    readAll<OnchainRecord>((from, to) =>
      db
        .from("onchain_txs")
        .select(onchainFields)
        .eq("contract_id", id)
        .order("created_at", { ascending: false })
        .order("id")
        .range(from, to),
    ),
    recentEvents(db, { contract: id }),
  ]);
  return {
    ...contractRow(row),
    periods: periods.map((period) => ({
      periodNo: period.period_no,
      dueDate: period.due_date,
      amountDue: period.amount_due,
      amountPaid: period.amount_paid,
      lateFee: period.late_fee,
      status: period.status,
    })),
    payments: await paymentRows(db, payments),
    onchainTxs: txs.map(onchainRow),
    events,
  };
}

export async function getUser(db: SupabaseClient, id: string): Promise<AdminUserDetailDto> {
  const row = read<UserRecord | null>(
    await db.from("profiles").select(userFields).eq("id", id).maybeSingle(),
  );
  if (!row) throw new ApiError("NOT_FOUND");
  const now = new Date();
  const [contracts, recent, activity] = await Promise.all([
    readAll<ContractRecord>((from, to) =>
      contractQuery(db)
        .or(`landlord_id.eq.${id},tenant_id.eq.${id}`)
        .order("created_at", { ascending: false })
        .order("id")
        .range(from, to),
    ),
    recentEvents(db, { actor: id }),
    readAll<{ created_at: string }>((from, to) =>
      db
        .from("audit_logs")
        .select("created_at")
        .eq("actor_id", id)
        .gte("created_at", dailyStart(now))
        .order("created_at")
        .order("id")
        .range(from, to),
    ),
  ]);
  const counts = new Map<string, number>();
  for (const event of activity) countIn(counts, dayKey(event.created_at));
  return {
    ...userRow(row),
    contracts: contracts.map(contractRow),
    recentEvents: recent,
    activityByDay: dailyPoints(now, counts),
  };
}

type RecoveryRecord = {
  id: string;
  user_id: string;
  phone: string | null;
  status: string;
  created_at: string;
  user: Name;
};

export async function listRecovery(db: SupabaseClient): Promise<AdminRecoveryRow[]> {
  const rows = await readAll<RecoveryRecord>((from, to) =>
    db
      .from("recovery_requests")
      .select("id,user_id,phone,status,created_at,user:profiles!user_id(full_name)")
      .order("created_at", { ascending: false })
      .order("id")
      .range(from, to),
  );
  return rows.map((row) => ({
    id: row.id,
    userId: row.user_id,
    userLabel: fullDisplayName(row.user?.full_name ?? null) ?? "Người dùng",
    phoneMasked: maskPhone(row.phone),
    status: row.status,
    createdAt: row.created_at,
  }));
}
