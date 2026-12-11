import type { SupabaseClient } from "@supabase/supabase-js";
import { getExplorerTxUrl } from "@/lib/stellar/explorer";
import { checkStellarHealth } from "@/lib/stellar/health";
import type { AdminFeePoolDto, FeePoolLedgerRowDto, FeePoolSourceOrigin } from "./dto";
import { displayText, readAll } from "./read";

const STROOPS_PER_XLM = 10_000_000n;
const DEFAULT_ESTIMATED_SOROBAN_FEE_STROOPS = 120_000n; // 0.012 XLM tham chiếu khi tx_hash chưa lưu phí cụ thể

export function formatStroopsToXlm(stroops: bigint): string {
  const negative = stroops < 0n;
  const abs = negative ? -stroops : stroops;
  const whole = abs / STROOPS_PER_XLM;
  const frac = (abs % STROOPS_PER_XLM).toString().padStart(7, "0").replace(/0+$/, "");
  return `${negative ? "-" : ""}${whole.toString()}${frac ? `.${frac}` : ""}`;
}

type FeePoolDbRow = {
  id: string;
  entry_type: "TOP_UP" | "TX_FEE_SPENT";
  amount_stroops: string;
  tx_hash: string | null;
  contract_id: string | null;
  fee_source: string;
  tx_status: "CONFIRMED" | "FAILED" | "RECORDED";
  action: string;
  source_origin: FeePoolSourceOrigin;
  occurred_at: string;
  note: string | null;
};

type OnchainTxDbRow = {
  id: string;
  contract_id: string | null;
  action: string;
  status: string;
  tx_hash: string | null;
  created_at: string;
  updated_at: string;
  room: { room_label: string } | null;
};

function validTxHash(hash: string | null): string | null {
  return hash && /^[0-9a-f]{64}$/i.test(hash) ? hash : null;
}

/**
 * Dữ liệu Quỹ phí XLM (Fee Pool) trên Stellar Testnet.
 * - Dùng dữ liệu thật đã xác minh từ bảng onchain_txs + kiểm tra số dư RPC (khi kết nối được).
 * - Các mục nạp/phí từ fee_pool_ledger luôn gắn rõ nhãn nguồn (TESTNET_VERIFIED / DEMO_FIXTURE).
 * - TUYỆT ĐỐI không dựng tx_hash giả như bằng chứng Testnet thật.
 */
export async function getFeePoolOverview(db: SupabaseClient): Promise<AdminFeePoolDto> {
  const [stellarStatus, ledgerRows, onchainRows] = await Promise.all([
    checkStellarHealth().catch(() => null),
    readAll<FeePoolDbRow>((from, to) =>
      db
        .from("fee_pool_ledger")
        .select(
          "id,entry_type,amount_stroops::text,tx_hash,contract_id,fee_source,tx_status,action,source_origin,occurred_at,note",
        )
        .order("occurred_at", { ascending: false })
        .order("id")
        .range(from, to),
    ),
    readAll<OnchainTxDbRow>((from, to) =>
      db
        .from("onchain_txs")
        .select("id,contract_id,action,status,tx_hash,created_at,updated_at,room:rental_contracts(room_label)")
        .order("created_at", { ascending: false })
        .order("id")
        .range(from, to),
    ),
  ]);

  const envContractId = process.env.STELLAR_CONTRACT_ID ?? null;
  const rawContractId = stellarStatus?.contract.contractId || envContractId;
  const contractId = rawContractId && /^C[A-Z2-7]{55}$/.test(rawContractId) ? rawContractId : null;

  const platformPubkey = stellarStatus?.balances.platform.publicKey || null;
  const oraclePubkey = stellarStatus?.balances.oracle.publicKey || null;
  const defaultFeeSource = platformPubkey
    ? `Platform Fee-Bump (${platformPubkey.slice(0, 6)}…${platformPubkey.slice(-4)})`
    : "Platform Fee-Bump (CAP-15)";

  // Gắn nhãn tx từ fee_pool_ledger
  const ledgerHashSet = new Set<string>();
  const ledgerMapped: FeePoolLedgerRowDto[] = ledgerRows.map((r) => {
    const hash = validTxHash(r.tx_hash);
    if (hash) ledgerHashSet.add(hash);
    const stroops = BigInt(r.amount_stroops);
    return {
      id: r.id,
      entryType: r.entry_type,
      amountStroops: stroops.toString(),
      amountXlm: formatStroopsToXlm(stroops),
      txHash: hash,
      explorerUrl: hash && r.source_origin !== "DEMO_FIXTURE" ? getExplorerTxUrl(hash) : null,
      contractId: r.contract_id || contractId,
      action: r.action,
      roomLabel: null,
      txStatus: r.tx_status,
      feeSource: r.fee_source,
      sourceOrigin: r.source_origin,
      occurredAt: r.occurred_at,
      note: r.note,
    };
  });

  // Bổ sung các giao dịch Stellar Testnet thật đã xác minh từ bảng onchain_txs (không trùng hash)
  const verifiedOnchainMapped: FeePoolLedgerRowDto[] = [];
  for (const tx of onchainRows) {
    const hash = validTxHash(tx.tx_hash);
    if (!hash || ledgerHashSet.has(hash)) continue;
    if (tx.status !== "CONFIRMED" && tx.status !== "FAILED") continue;
    const stroops = DEFAULT_ESTIMATED_SOROBAN_FEE_STROOPS;
    verifiedOnchainMapped.push({
      id: `onchain-${tx.id}`,
      entryType: "TX_FEE_SPENT",
      amountStroops: stroops.toString(),
      amountXlm: formatStroopsToXlm(stroops),
      txHash: hash,
      explorerUrl: getExplorerTxUrl(hash),
      contractId,
      action: tx.action,
      roomLabel: displayText(tx.room?.room_label ?? null),
      txStatus: tx.status === "CONFIRMED" ? "CONFIRMED" : "FAILED",
      feeSource: defaultFeeSource,
      sourceOrigin: "TESTNET_VERIFIED",
      occurredAt: tx.updated_at || tx.created_at,
      note: "Giao dịch Soroban xác nhận trên Stellar Testnet (phí ước tính theo chuẩn Fee-Bump CAP-15).",
    });
  }

  const allEntries = [...ledgerMapped, ...verifiedOnchainMapped].sort(
    (a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt),
  );

  let totalTopUpStroops = 0n;
  let totalSpentStroops = 0n;
  let verifiedTxCount = 0;
  let fixtureCount = 0;

  for (const entry of allEntries) {
    const stroops = BigInt(entry.amountStroops);
    if (entry.entryType === "TOP_UP") totalTopUpStroops += stroops;
    else totalSpentStroops += stroops;
    if (entry.sourceOrigin === "TESTNET_VERIFIED" || entry.sourceOrigin === "TESTNET_RPC_LIVE") {
      verifiedTxCount++;
    } else {
      fixtureCount++;
    }
  }

  const transactions = allEntries.filter((e) => e.entryType === "TX_FEE_SPENT");

  return {
    checkedAt: new Date().toISOString(),
    contractId,
    contractExplorerUrl: contractId
      ? `https://stellar.expert/explorer/testnet/contract/${encodeURIComponent(contractId)}`
      : null,
    network: "Stellar Testnet",
    platformPublicKey: platformPubkey,
    oraclePublicKey: oraclePubkey,
    platformBalanceXlm: stellarStatus?.balances.platform.balanceXlm ?? null,
    oracleBalanceXlm: stellarStatus?.balances.oracle.balanceXlm ?? null,
    minThresholdXlm: stellarStatus?.balances.platform.minThresholdXlm ?? 10,
    lowBalance: Boolean(stellarStatus?.balances.platform.isLow || stellarStatus?.balances.oracle.isLow),
    rpcOk: Boolean(stellarStatus?.rpc.ok),
    latestLedger: stellarStatus?.rpc.latestLedger ?? null,
    totals: {
      totalTopUpStroops: totalTopUpStroops.toString(),
      totalTopUpXlm: formatStroopsToXlm(totalTopUpStroops),
      totalSpentStroops: totalSpentStroops.toString(),
      totalSpentXlm: formatStroopsToXlm(totalSpentStroops),
      verifiedTxCount,
      fixtureCount,
    },
    history: allEntries,
    transactions,
  };
}
