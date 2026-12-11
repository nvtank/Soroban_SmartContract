import crypto from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  AdminReconciliationOverviewDto,
  BankCsvValidationError,
  BankStatementBatchDto,
  ReconciliationCandidateDto,
  ReconciliationItemDto,
  ReconciliationMatchStatus,
  ReconciliationPreviewDto,
  ReconciliationPreviewRowDto,
  ReconciliationResolutionStatus,
} from "./dto";
import { ApiError } from "@/lib/api/http";
import { displayText, read, readAll, shortName } from "./read";

export type ParsedBankRow = {
  rowNumber: number;
  bankTxId: string;
  referenceCode: string;
  amount: bigint;
  direction: "CREDIT" | "DEBIT";
  txTime: string;
  bankStatus: "SUCCESS" | "PENDING" | "FAILED" | "REVERSED";
  description: string;
  rowFingerprint: string;
};

export type ParsedBankCsv = {
  fileHash: string;
  validRows: ParsedBankRow[];
  validationErrors: BankCsvValidationError[];
  bankCreditTotal: bigint;
  bankDebitTotal: bigint;
  statementDate: string | null;
};

type PaymentDbRow = {
  id: string;
  contract_id: string;
  order_code: string;
  kind: "DEPOSIT" | "RENT";
  expected_amount: string;
  paid_amount: string;
  status: "PENDING" | "CONFIRMED" | "FAILED" | "UNDERPAID" | "OVERPAID" | "EXPIRED";
  created_at: string;
  room: { room_label: string } | null;
};

const HEADER_ALIASES: Record<string, string> = {
  bank_tx_id: "bank_tx_id",
  ma_giao_dich: "bank_tx_id",
  ma_gd: "bank_tx_id",
  tx_id: "bank_tx_id",
  reference_code: "reference_code",
  order_code: "reference_code",
  ma_tham_chieu: "reference_code",
  ref: "reference_code",
  amount: "amount",
  so_tien: "amount",
  amount_vnd: "amount",
  direction: "direction",
  loai: "direction",
  chieu: "direction",
  tx_time: "tx_time",
  thoi_gian: "tx_time",
  timestamp: "tx_time",
  date: "tx_time",
  status: "bank_status",
  bank_status: "bank_status",
  trang_thai: "bank_status",
  description: "description",
  noi_dung: "description",
  mo_ta: "description",
};

const VALID_DIRECTIONS = new Set(["CREDIT", "DEBIT"]);
const VALID_STATUSES = new Set(["SUCCESS", "PENDING", "FAILED", "REVERSED"]);
const FUNDED_PAYMENT_STATUSES = new Set(["CONFIRMED", "OVERPAID", "UNDERPAID"]);

const MATCH_STATUSES: ReconciliationMatchStatus[] = [
  "MATCHED",
  "AMOUNT_MISMATCH",
  "MISSING_IN_RENTFLOW",
  "MISSING_IN_BANK",
  "DUPLICATE",
  "AMBIGUOUS",
];

function normalizeHeader(raw: string): string {
  return raw
    .replace(/^\uFEFF/, "")
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");
}

function splitCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        current += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      result.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

function parseStrictVndInteger(raw: string): bigint | null {
  const cleaned = raw.replace(/[\s,_]/g, "");
  if (!/^\d+$/.test(cleaned)) return null;
  try {
    return BigInt(cleaned);
  } catch {
    return null;
  }
}

function normalizeDirection(raw: string): "CREDIT" | "DEBIT" | null {
  const upper = raw.trim().toUpperCase();
  if (VALID_DIRECTIONS.has(upper)) return upper as "CREDIT" | "DEBIT";
  if (upper === "IN" || upper === "VAO" || upper === "THU") return "CREDIT";
  if (upper === "OUT" || upper === "RA" || upper === "CHI" || upper === "HOAN") return "DEBIT";
  return null;
}

function normalizeBankStatus(raw: string): "SUCCESS" | "PENDING" | "FAILED" | "REVERSED" | null {
  const upper = raw.trim().toUpperCase();
  if (VALID_STATUSES.has(upper)) return upper as "SUCCESS" | "PENDING" | "FAILED" | "REVERSED";
  if (upper === "COMPLETED" || upper === "SETTLED" || upper === "THANH_CONG") return "SUCCESS";
  return null;
}

function parseIsoTimestamp(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const parsed = Date.parse(trimmed);
  if (Number.isNaN(parsed)) return null;
  return new Date(parsed).toISOString();
}

function extractOrderCode(referenceCode: string): string {
  const trimmed = referenceCode.trim();
  const rfMatch = trimmed.match(/RF[-_]?(\d{6,})/i);
  if (rfMatch) return rfMatch[1];
  const digits = trimmed.match(/\b(\d{6,})\b/);
  return digits ? digits[1] : trimmed;
}

export function computeCsvFileHash(csvContent: string): string {
  const normalized = csvContent.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").trim();
  return crypto.createHash("sha256").update(normalized).digest("hex");
}

export function parseBankStatementCsv(csvContent: string): ParsedBankCsv {
  const normalized = csvContent.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").trim();
  const fileHash = computeCsvFileHash(normalized);
  const lines = normalized
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  if (lines.length < 2) {
    return {
      fileHash,
      validRows: [],
      validationErrors: [
        {
          rowNumber: 1,
          field: "file",
          message: "Tệp CSV cần có ít nhất 1 dòng tiêu đề và 1 dòng giao dịch.",
        },
      ],
      bankCreditTotal: 0n,
      bankDebitTotal: 0n,
      statementDate: null,
    };
  }

  const rawHeaders = splitCsvLine(lines[0]);
  const mappedHeaders = rawHeaders.map((h) => HEADER_ALIASES[normalizeHeader(h)] ?? normalizeHeader(h));
  const required = ["bank_tx_id", "reference_code", "amount", "direction", "tx_time", "bank_status"];
  const missing = required.filter((col) => !mappedHeaders.includes(col));
  if (missing.length > 0) {
    return {
      fileHash,
      validRows: [],
      validationErrors: [
        {
          rowNumber: 1,
          field: "header",
          message: `Thiếu cột bắt buộc trong tiêu đề CSV: ${missing.join(", ")}.`,
        },
      ],
      bankCreditTotal: 0n,
      bankDebitTotal: 0n,
      statementDate: null,
    };
  }

  const indexOf = (col: string) => mappedHeaders.indexOf(col);
  const validRows: ParsedBankRow[] = [];
  const validationErrors: BankCsvValidationError[] = [];
  let bankCreditTotal = 0n;
  let bankDebitTotal = 0n;
  let latestTimeMs = 0;

  for (let i = 1; i < lines.length; i++) {
    const rowNumber = i + 1;
    const cols = splitCsvLine(lines[i]);
    const get = (col: string) => {
      const idx = indexOf(col);
      return idx >= 0 ? (cols[idx] ?? "").trim() : "";
    };

    const bankTxId = get("bank_tx_id");
    const referenceCode = get("reference_code");
    const rawAmount = get("amount");
    const rawDirection = get("direction");
    const rawTime = get("tx_time");
    const rawStatus = get("bank_status");
    const description = get("description");

    let rowHasError = false;
    if (!bankTxId) {
      validationErrors.push({ rowNumber, field: "bank_tx_id", message: "Thiếu mã giao dịch ngân hàng." });
      rowHasError = true;
    }
    if (!referenceCode) {
      validationErrors.push({ rowNumber, field: "reference_code", message: "Thiếu mã tham chiếu." });
      rowHasError = true;
    }
    const amount = parseStrictVndInteger(rawAmount);
    if (amount === null) {
      validationErrors.push({
        rowNumber,
        field: "amount",
        message: "Số tiền phải là số nguyên VND không âm (không dùng số thập phân).",
      });
      rowHasError = true;
    }
    const direction = normalizeDirection(rawDirection);
    if (!direction) {
      validationErrors.push({
        rowNumber,
        field: "direction",
        message: "Chiều giao dịch phải là CREDIT (tiền vào) hoặc DEBIT (tiền ra).",
      });
      rowHasError = true;
    }
    const txTime = parseIsoTimestamp(rawTime);
    if (!txTime) {
      validationErrors.push({
        rowNumber,
        field: "tx_time",
        message: "Thời gian giao dịch không hợp lệ (dùng định dạng ISO-8601).",
      });
      rowHasError = true;
    }
    const bankStatus = normalizeBankStatus(rawStatus);
    if (!bankStatus) {
      validationErrors.push({
        rowNumber,
        field: "bank_status",
        message: "Trạng thái phải thuộc SUCCESS, PENDING, FAILED hoặc REVERSED.",
      });
      rowHasError = true;
    }

    if (rowHasError || amount === null || !direction || !txTime || !bankStatus) continue;

    const fingerprintInput = `${bankTxId}|${referenceCode}|${amount.toString()}|${direction}|${txTime}|${bankStatus}`;
    const rowFingerprint = crypto.createHash("sha256").update(fingerprintInput).digest("hex");

    if (bankStatus === "SUCCESS") {
      if (direction === "CREDIT") bankCreditTotal += amount;
      else bankDebitTotal += amount;
    }
    const ms = Date.parse(txTime);
    if (ms > latestTimeMs) latestTimeMs = ms;

    validRows.push({
      rowNumber,
      bankTxId,
      referenceCode,
      amount,
      direction,
      txTime,
      bankStatus,
      description,
      rowFingerprint,
    });
  }

  return {
    fileHash,
    validRows,
    validationErrors,
    bankCreditTotal,
    bankDebitTotal,
    statementDate: latestTimeMs > 0 ? new Date(latestTimeMs).toISOString().slice(0, 10) : null,
  };
}

function emptySummary(): Record<ReconciliationMatchStatus, number> {
  return {
    MATCHED: 0,
    AMOUNT_MISMATCH: 0,
    MISSING_IN_RENTFLOW: 0,
    MISSING_IN_BANK: 0,
    DUPLICATE: 0,
    AMBIGUOUS: 0,
  };
}

function toCandidate(p: PaymentDbRow): ReconciliationCandidateDto {
  return {
    paymentId: p.id,
    contractId: p.contract_id,
    roomLabel: displayText(p.room?.room_label ?? null) ?? "Phòng thuê",
    orderCode: p.order_code,
    kind: p.kind,
    expectedAmount: p.expected_amount,
    paidAmount: p.paid_amount,
    status: p.status,
    createdAt: p.created_at,
  };
}

const AMBIGUOUS_WINDOW_MS = 48 * 60 * 60 * 1000;

export function matchStatementRowsWithPayments(
  parsedRows: ParsedBankRow[],
  payments: PaymentDbRow[],
  existingBankTxIds: Set<string> = new Set(),
): {
  rows: ReconciliationPreviewRowDto[];
  summary: Record<ReconciliationMatchStatus, number>;
} {
  const byOrderCode = new Map<string, PaymentDbRow>();
  for (const payment of payments) {
    byOrderCode.set(payment.order_code, payment);
  }

  const matchedPaymentIds = new Set<string>();
  const seenTxIds = new Set<string>();
  const seenRefAmountKeys = new Set<string>();
  const previewRows: ReconciliationPreviewRowDto[] = [];
  const summary = emptySummary();

  for (const row of parsedRows) {
    const normalizedRef = extractOrderCode(row.referenceCode);
    const refAmountKey = `${normalizedRef}|${row.amount.toString()}|${row.direction}`;
    const isDupInCsv = seenTxIds.has(row.bankTxId) || seenRefAmountKeys.has(refAmountKey);
    const isDupInDb = existingBankTxIds.has(row.bankTxId);

    seenTxIds.add(row.bankTxId);
    seenRefAmountKeys.add(refAmountKey);

    const exactPayment = byOrderCode.get(normalizedRef) ?? null;

    if (isDupInCsv || isDupInDb) {
      summary.DUPLICATE++;
      previewRows.push({
        rowNumber: row.rowNumber,
        bankTxId: row.bankTxId,
        referenceCode: row.referenceCode,
        direction: row.direction,
        bankAmount: row.amount.toString(),
        systemAmount: exactPayment ? exactPayment.paid_amount : null,
        amountDiff: exactPayment ? (row.amount - BigInt(exactPayment.paid_amount)).toString() : row.amount.toString(),
        bankTime: row.txTime,
        systemTime: exactPayment?.created_at ?? null,
        bankStatus: row.bankStatus,
        systemStatus: exactPayment?.status ?? null,
        matchStatus: "DUPLICATE",
        discrepancyReason: isDupInCsv
          ? `Trùng giao dịch trong cùng tệp sao kê (mã GD ${row.bankTxId} hoặc cùng mã tham chiếu ${row.referenceCode}).`
          : `Mã giao dịch ngân hàng ${row.bankTxId} đã tồn tại ở đợt sao kê trước.`,
        paymentId: exactPayment?.id ?? null,
        contractId: exactPayment?.contract_id ?? null,
        roomLabel: exactPayment ? (displayText(exactPayment.room?.room_label ?? null) ?? "Phòng thuê") : null,
        candidates: [],
      });
      continue;
    }

    if (exactPayment) {
      matchedPaymentIds.add(exactPayment.id);
      const sysPaid = BigInt(exactPayment.paid_amount);
      const sysExpected = BigInt(exactPayment.expected_amount);
      const compareTarget = FUNDED_PAYMENT_STATUSES.has(exactPayment.status) ? sysPaid : sysExpected;
      const diff = row.amount - compareTarget;
      const statusConsistent =
        (row.bankStatus === "SUCCESS" && FUNDED_PAYMENT_STATUSES.has(exactPayment.status)) ||
        (row.bankStatus === "FAILED" && (exactPayment.status === "FAILED" || exactPayment.status === "EXPIRED")) ||
        (row.bankStatus === "PENDING" && exactPayment.status === "PENDING");

      const timeDiffHours = Math.abs(Date.parse(row.txTime) - Date.parse(exactPayment.created_at)) / 3_600_000;

      if (diff === 0n && statusConsistent && timeDiffHours <= 72) {
        summary.MATCHED++;
        previewRows.push({
          rowNumber: row.rowNumber,
          bankTxId: row.bankTxId,
          referenceCode: row.referenceCode,
          direction: row.direction,
          bankAmount: row.amount.toString(),
          systemAmount: compareTarget.toString(),
          amountDiff: "0",
          bankTime: row.txTime,
          systemTime: exactPayment.created_at,
          bankStatus: row.bankStatus,
          systemStatus: exactPayment.status,
          matchStatus: "MATCHED",
          discrepancyReason: "Khớp mã tham chiếu, số tiền VND, thời gian và trạng thái.",
          paymentId: exactPayment.id,
          contractId: exactPayment.contract_id,
          roomLabel: displayText(exactPayment.room?.room_label ?? null) ?? "Phòng thuê",
          candidates: [],
        });
      } else {
        summary.AMOUNT_MISMATCH++;
        const reasons: string[] = [];
        if (diff !== 0n) {
          reasons.push(
            `Sai lệch số tiền: sao kê ${row.amount.toLocaleString("vi-VN")} đ vs RentFlow ${compareTarget.toLocaleString("vi-VN")} đ (chênh ${diff > 0n ? "+" : ""}${diff.toLocaleString("vi-VN")} đ).`,
          );
        }
        if (!statusConsistent) {
          reasons.push(`Lệch trạng thái: sao kê ${row.bankStatus} vs RentFlow ${exactPayment.status}.`);
        }
        if (timeDiffHours > 72) {
          reasons.push(`Chênh lệch thời gian giao dịch lớn (${Math.round(timeDiffHours)} giờ).`);
        }
        previewRows.push({
          rowNumber: row.rowNumber,
          bankTxId: row.bankTxId,
          referenceCode: row.referenceCode,
          direction: row.direction,
          bankAmount: row.amount.toString(),
          systemAmount: compareTarget.toString(),
          amountDiff: diff.toString(),
          bankTime: row.txTime,
          systemTime: exactPayment.created_at,
          bankStatus: row.bankStatus,
          systemStatus: exactPayment.status,
          matchStatus: "AMOUNT_MISMATCH",
          discrepancyReason: reasons.join(" "),
          paymentId: exactPayment.id,
          contractId: exactPayment.contract_id,
          roomLabel: displayText(exactPayment.room?.room_label ?? null) ?? "Phòng thuê",
          candidates: [],
        });
      }
      continue;
    }

    // Không khớp mã tham chiếu: kiểm tra case MƠ HỒ (cùng số tiền trong cửa sổ thời gian) -> KHÔNG tự ghép!
    const bankMs = Date.parse(row.txTime);
    const candidates = payments.filter((p) => {
      if (matchedPaymentIds.has(p.id)) return false;
      const pAmount = FUNDED_PAYMENT_STATUSES.has(p.status) ? BigInt(p.paid_amount) : BigInt(p.expected_amount);
      if (pAmount !== row.amount) return false;
      return Math.abs(bankMs - Date.parse(p.created_at)) <= AMBIGUOUS_WINDOW_MS;
    });

    if (candidates.length > 0) {
      summary.AMBIGUOUS++;
      previewRows.push({
        rowNumber: row.rowNumber,
        bankTxId: row.bankTxId,
        referenceCode: row.referenceCode,
        direction: row.direction,
        bankAmount: row.amount.toString(),
        systemAmount: null,
        amountDiff: row.amount.toString(),
        bankTime: row.txTime,
        systemTime: null,
        bankStatus: row.bankStatus,
        systemStatus: null,
        matchStatus: "AMBIGUOUS",
        discrepancyReason: `Trường hợp mơ hồ: không khớp mã tham chiếu "${row.referenceCode}" nhưng có ${candidates.length} giao dịch RentFlow cùng số tiền ${row.amount.toLocaleString("vi-VN")} đ trong 48 giờ. Hệ thống không tự ghép; cần quản trị viên kiểm tra và ghi nhận lý do thủ công.`,
        paymentId: null,
        contractId: null,
        roomLabel: null,
        candidates: candidates.map(toCandidate),
      });
    } else {
      summary.MISSING_IN_RENTFLOW++;
      previewRows.push({
        rowNumber: row.rowNumber,
        bankTxId: row.bankTxId,
        referenceCode: row.referenceCode,
        direction: row.direction,
        bankAmount: row.amount.toString(),
        systemAmount: null,
        amountDiff: row.amount.toString(),
        bankTime: row.txTime,
        systemTime: null,
        bankStatus: row.bankStatus,
        systemStatus: null,
        matchStatus: "MISSING_IN_RENTFLOW",
        discrepancyReason: `Có trên sao kê ngân hàng mô phỏng (${row.bankTxId}, mã ${row.referenceCode}) nhưng không tìm thấy giao dịch tương ứng trên RentFlow.`,
        paymentId: null,
        contractId: null,
        roomLabel: null,
        candidates: [],
      });
    }
  }

  // Các giao dịch RentFlow đã ghi nhận tiền (CONFIRMED / OVERPAID / UNDERPAID) nhưng thiếu trên sao kê ngân hàng
  for (const payment of payments) {
    if (matchedPaymentIds.has(payment.id)) continue;
    if (!FUNDED_PAYMENT_STATUSES.has(payment.status)) continue;
    summary.MISSING_IN_BANK++;
    const sysPaid = BigInt(payment.paid_amount);
    previewRows.push({
      rowNumber: null,
      bankTxId: null,
      referenceCode: payment.order_code,
      direction: "CREDIT",
      bankAmount: null,
      systemAmount: sysPaid.toString(),
      amountDiff: (-sysPaid).toString(),
      bankTime: null,
      systemTime: payment.created_at,
      bankStatus: null,
      systemStatus: payment.status,
      matchStatus: "MISSING_IN_BANK",
      discrepancyReason: `RentFlow đã ghi nhận ${sysPaid.toLocaleString("vi-VN")} đ (mã tham chiếu ${payment.order_code}) nhưng chưa xuất hiện trong tệp sao kê ngân hàng mô phỏng.`,
      paymentId: payment.id,
      contractId: payment.contract_id,
      roomLabel: displayText(payment.room?.room_label ?? null) ?? "Phòng thuê",
      candidates: [],
    });
  }

  return { rows: previewRows, summary };
}

async function fetchAllPaymentsForRecon(db: SupabaseClient): Promise<PaymentDbRow[]> {
  return readAll<PaymentDbRow>((from, to) =>
    db
      .from("payments")
      .select(
        "id,contract_id,order_code::text,kind,expected_amount::text,paid_amount::text,status,created_at,room:rental_contracts(room_label)",
      )
      .order("created_at", { ascending: false })
      .order("id")
      .range(from, to),
  );
}

export async function previewBankStatementCsv(
  db: SupabaseClient,
  input: { fileName: string; csvContent: string },
): Promise<ReconciliationPreviewDto> {
  const parsed = parseBankStatementCsv(input.csvContent);
  const existingBatch = read<{ id: string } | null>(
    await db
      .from("bank_statement_batches")
      .select("id")
      .eq("file_hash", parsed.fileHash)
      .maybeSingle(),
  );

  const [payments, existingRows] = await Promise.all([
    fetchAllPaymentsForRecon(db),
    readAll<{ bank_tx_id: string }>((from, to) =>
      db.from("bank_statement_rows").select("bank_tx_id").order("id").range(from, to),
    ),
  ]);

  const existingTxIds = existingBatch
    ? new Set<string>()
    : new Set(existingRows.map((r) => r.bank_tx_id));
  const matched = matchStatementRowsWithPayments(parsed.validRows, payments, existingTxIds);

  return {
    fileName: input.fileName,
    fileHash: parsed.fileHash,
    alreadyImported: Boolean(existingBatch),
    existingBatchId: existingBatch?.id ?? null,
    validRowCount: parsed.validRows.length,
    validationErrors: parsed.validationErrors,
    summary: matched.summary,
    bankCreditTotal: parsed.bankCreditTotal.toString(),
    bankDebitTotal: parsed.bankDebitTotal.toString(),
    rows: matched.rows,
  };
}

export async function importBankStatementCsv(
  db: SupabaseClient,
  actorId: string,
  input: {
    fileName: string;
    csvContent: string;
    bankName?: string;
    openingBalance?: string;
    closingBalance?: string;
  },
): Promise<{ alreadyImported: boolean; batchId: string; summary: Record<ReconciliationMatchStatus, number> }> {
  const parsed = parseBankStatementCsv(input.csvContent);
  if (parsed.validationErrors.length > 0 || parsed.validRows.length === 0) {
    throw new ApiError(
      "VALIDATION_ERROR",
      { validationErrors: parsed.validationErrors },
      "Tệp sao kê CSV có lỗi định dạng. Vui lòng kiểm tra trước khi lưu.",
    );
  }

  // Idempotency: nếu đã nhập đúng file này (cùng SHA-256), KHÔNG tạo thêm bản ghi nào!
  const existingBatch = read<{ id: string } | null>(
    await db
      .from("bank_statement_batches")
      .select("id")
      .eq("file_hash", parsed.fileHash)
      .maybeSingle(),
  );

  if (existingBatch) {
    const existingItems = await readAll<{ match_status: ReconciliationMatchStatus }>((from, to) =>
      db
        .from("reconciliation_items")
        .select("match_status")
        .eq("batch_id", existingBatch.id)
        .order("id")
        .range(from, to),
    );
    const summary = emptySummary();
    for (const item of existingItems) summary[item.match_status]++;
    return { alreadyImported: true, batchId: existingBatch.id, summary };
  }

  const [payments, existingRows] = await Promise.all([
    fetchAllPaymentsForRecon(db),
    readAll<{ bank_tx_id: string; row_fingerprint: string }>((from, to) =>
      db.from("bank_statement_rows").select("bank_tx_id,row_fingerprint").order("id").range(from, to),
    ),
  ]);

  const existingTxIds = new Set(existingRows.map((r) => r.bank_tx_id));
  const existingFingerprints = new Set(existingRows.map((r) => r.row_fingerprint));
  const matched = matchStatementRowsWithPayments(parsed.validRows, payments, existingTxIds);

  const openingBalance = input.openingBalance ? BigInt(input.openingBalance) : 0n;
  const computedClosing = openingBalance + parsed.bankCreditTotal - parsed.bankDebitTotal;
  const closingBalance = input.closingBalance ? BigInt(input.closingBalance) : computedClosing;

  const discrepancyCount =
    matched.summary.AMOUNT_MISMATCH +
    matched.summary.MISSING_IN_RENTFLOW +
    matched.summary.MISSING_IN_BANK +
    matched.summary.DUPLICATE +
    matched.summary.AMBIGUOUS;

  const batch = read<{ id: string }>(
    await db
      .from("bank_statement_batches")
      .insert({
        file_name: input.fileName.slice(0, 120),
        file_hash: parsed.fileHash,
        bank_name: (input.bankName?.trim() || "Ngân hàng mô phỏng (CSV)").slice(0, 100),
        statement_date: parsed.statementDate,
        opening_balance: openingBalance.toString(),
        closing_balance: closingBalance.toString(),
        total_rows: parsed.validRows.length,
        matched_count: matched.summary.MATCHED,
        discrepancy_count: discrepancyCount,
        is_simulated: true,
        uploaded_by: actorId,
      })
      .select("id")
      .single(),
  );

  // Chèn các dòng sao kê chưa từng có (chặn trùng row_fingerprint)
  const insertedRowIdsByRowNumber = new Map<number, string>();
  const rowsToInsert = parsed.validRows.filter((row) => !existingFingerprints.has(row.rowFingerprint));
  if (rowsToInsert.length > 0) {
    // Khử trùng nội bộ cùng fingerprint trong chính file trước khi insert
    const uniqueByFp: ParsedBankRow[] = [];
    const seenFp = new Set<string>();
    for (const row of rowsToInsert) {
      if (seenFp.has(row.rowFingerprint)) continue;
      seenFp.add(row.rowFingerprint);
      uniqueByFp.push(row);
    }

    const inserted = read<{ id: string; row_number: number }[]>(
      await db
        .from("bank_statement_rows")
        .insert(
          uniqueByFp.map((row) => ({
            batch_id: batch.id,
            row_number: row.rowNumber,
            bank_tx_id: row.bankTxId,
            reference_code: row.referenceCode,
            amount: row.amount.toString(),
            direction: row.direction,
            tx_time: row.txTime,
            bank_status: row.bankStatus,
            description: row.description.slice(0, 300),
            row_fingerprint: row.rowFingerprint,
          })),
        )
        .select("id,row_number"),
    );
    for (const r of inserted) insertedRowIdsByRowNumber.set(r.row_number, r.id);
  }

  // Lưu toàn bộ kết quả đối soát
  if (matched.rows.length > 0) {
    read(
      await db.from("reconciliation_items").insert(
        matched.rows.map((item) => ({
          batch_id: batch.id,
          statement_row_id: item.rowNumber ? (insertedRowIdsByRowNumber.get(item.rowNumber) ?? null) : null,
          payment_id: item.paymentId,
          contract_id: item.contractId,
          reference_code: item.referenceCode,
          match_status: item.matchStatus,
          bank_amount: item.bankAmount,
          system_amount: item.systemAmount,
          amount_diff: item.amountDiff,
          bank_time: item.bankTime,
          system_time: item.systemTime,
          bank_status: item.bankStatus,
          system_status: item.systemStatus,
          discrepancy_reason: item.discrepancyReason,
          candidate_payment_ids: item.candidates.map((c) => c.paymentId),
          resolution_status: item.matchStatus === "MATCHED" ? "NOTED_DISCREPANCY" : "PENDING",
          resolution_note: item.matchStatus === "MATCHED" ? "Khớp tự động qua mã tham chiếu và số tiền." : null,
        })),
      ),
    );
  }

  read(
    await db.from("audit_logs").insert({
      actor_id: actorId,
      action: "ADMIN_RECONCILIATION_IMPORT",
      entity: "bank_statement_batches",
      entity_id: batch.id,
      meta: {
        fileName: input.fileName.slice(0, 120),
        fileHash: parsed.fileHash,
        totalRows: parsed.validRows.length,
        matched: matched.summary.MATCHED,
        discrepancies: discrepancyCount,
      },
    }),
  );

  return { alreadyImported: false, batchId: batch.id, summary: matched.summary };
}

export async function resolveReconciliationItem(
  db: SupabaseClient,
  actorId: string,
  itemId: string,
  input: {
    resolutionStatus: Exclude<ReconciliationResolutionStatus, "PENDING">;
    resolutionNote: string;
    linkedPaymentId?: string | null;
  },
): Promise<{ id: string; resolutionStatus: ReconciliationResolutionStatus }> {
  const existing = read<{
    id: string;
    batch_id: string;
    match_status: ReconciliationMatchStatus;
    payment_id: string | null;
    candidate_payment_ids: string[] | null;
  } | null>(
    await db
      .from("reconciliation_items")
      .select("id,batch_id,match_status,payment_id,candidate_payment_ids")
      .eq("id", itemId)
      .maybeSingle(),
  );

  if (!existing) throw new ApiError("NOT_FOUND");

  const note = input.resolutionNote.trim();
  if (note.length < 5) {
    throw new ApiError("VALIDATION_ERROR", undefined, "Lý do xử lý thủ công cần tối thiểu 5 ký tự.");
  }

  let linkedPaymentId = existing.payment_id;
  let linkedContractId: string | undefined;

  if (input.resolutionStatus === "MANUALLY_MATCHED" && input.linkedPaymentId) {
    const candidates = Array.isArray(existing.candidate_payment_ids) ? existing.candidate_payment_ids : [];
    if (existing.match_status === "AMBIGUOUS" && candidates.length > 0 && !candidates.includes(input.linkedPaymentId)) {
      throw new ApiError("VALIDATION_ERROR", undefined, "Giao dịch ghép thủ công phải nằm trong danh sách ứng viên.");
    }
    const payment = read<{ id: string; contract_id: string } | null>(
      await db.from("payments").select("id,contract_id").eq("id", input.linkedPaymentId).maybeSingle(),
    );
    if (!payment) throw new ApiError("NOT_FOUND", undefined, "Không tìm thấy giao dịch RentFlow để liên kết đối soát.");
    linkedPaymentId = payment.id;
    linkedContractId = payment.contract_id;
  }

  // NGUYÊN TẮC BẮT BUỘC: Thao tác xử lý đối soát CHỈ cập nhật bản ghi đối soát và audit_logs.
  // Tuyệt đối KHÔNG sửa trạng thái payments, KHÔNG đánh dấu đã nhận tiền, KHÔNG kích hoạt giải ngân.
  const now = new Date().toISOString();
  const updatePayload: Record<string, unknown> = {
    resolution_status: input.resolutionStatus,
    resolution_note: note,
    resolved_by: actorId,
    resolved_at: now,
    updated_at: now,
  };
  if (linkedPaymentId !== existing.payment_id) {
    updatePayload.payment_id = linkedPaymentId;
  }
  if (linkedContractId) {
    updatePayload.contract_id = linkedContractId;
  }

  read(await db.from("reconciliation_items").update(updatePayload).eq("id", itemId));

  read(
    await db.from("audit_logs").insert({
      actor_id: actorId,
      action: "ADMIN_RECONCILIATION_RESOLVE",
      entity: "reconciliation_items",
      entity_id: itemId,
      meta: {
        batchId: existing.batch_id,
        matchStatus: existing.match_status,
        resolutionStatus: input.resolutionStatus,
        linkedPaymentId,
        note: note.slice(0, 200),
      },
    }),
  );

  return { id: itemId, resolutionStatus: input.resolutionStatus };
}

type BatchDbRow = {
  id: string;
  file_name: string;
  file_hash: string;
  bank_name: string;
  statement_date: string | null;
  opening_balance: string;
  closing_balance: string;
  total_rows: number;
  matched_count: number;
  discrepancy_count: number;
  is_simulated: boolean;
  created_at: string;
  uploader: { full_name: string | null; role: string } | null;
};

type ItemDbRow = {
  id: string;
  batch_id: string;
  statement_row_id: string | null;
  payment_id: string | null;
  contract_id: string | null;
  reference_code: string | null;
  match_status: ReconciliationMatchStatus;
  bank_amount: string | null;
  system_amount: string | null;
  amount_diff: string;
  bank_time: string | null;
  system_time: string | null;
  bank_status: string | null;
  system_status: string | null;
  discrepancy_reason: string;
  candidate_payment_ids: string[] | null;
  resolution_status: ReconciliationResolutionStatus;
  resolution_note: string | null;
  resolved_at: string | null;
  created_at: string;
  batch: { file_name: string } | null;
  statement_row: { bank_tx_id: string } | null;
  contract: { room_label: string } | null;
  resolver: { full_name: string | null; role: string } | null;
};

export async function getReconciliationOverview(
  db: SupabaseClient,
  filters?: { batchId?: string; matchStatus?: string; resolutionStatus?: string },
): Promise<AdminReconciliationOverviewDto> {
  const [batches, allItems, payments] = await Promise.all([
    readAll<BatchDbRow>((from, to) =>
      db
        .from("bank_statement_batches")
        .select(
          "id,file_name,file_hash,bank_name,statement_date,opening_balance::text,closing_balance::text,total_rows,matched_count,discrepancy_count,is_simulated,created_at,uploader:profiles!uploaded_by(full_name,role)",
        )
        .order("created_at", { ascending: false })
        .order("id")
        .range(from, to),
    ),
    readAll<ItemDbRow>((from, to) =>
      db
        .from("reconciliation_items")
        .select(
          "id,batch_id,statement_row_id,payment_id,contract_id,reference_code,match_status,bank_amount::text,system_amount::text,amount_diff::text,bank_time,system_time,bank_status,system_status,discrepancy_reason,candidate_payment_ids,resolution_status,resolution_note,resolved_at,created_at,batch:bank_statement_batches(file_name),statement_row:bank_statement_rows(bank_tx_id),contract:rental_contracts(room_label),resolver:profiles!resolved_by(full_name,role)",
        )
        .order("created_at", { ascending: false })
        .order("id")
        .range(from, to),
    ),
    fetchAllPaymentsForRecon(db),
  ]);

  const paymentMap = new Map(payments.map((p) => [p.id, p]));
  const scopedItems = filters?.batchId
    ? allItems.filter((item) => item.batch_id === filters.batchId)
    : allItems;

  const summary = {
    ...emptySummary(),
    totalItems: scopedItems.length,
    pendingReview: 0,
    resolvedManual: 0,
  };
  for (const item of scopedItems) {
    if (MATCH_STATUSES.includes(item.match_status)) summary[item.match_status]++;
    if (item.match_status !== "MATCHED") {
      if (item.resolution_status === "PENDING") summary.pendingReview++;
      else summary.resolvedManual++;
    }
  }

  let filtered = scopedItems;
  if (filters?.matchStatus) {
    filtered = filtered.filter((item) => item.match_status === filters.matchStatus);
  }
  if (filters?.resolutionStatus) {
    filtered = filtered.filter((item) => item.resolution_status === filters.resolutionStatus);
  }

  const batchDtos: BankStatementBatchDto[] = batches.map((b) => ({
    id: b.id,
    fileName: b.file_name,
    fileHash: b.file_hash,
    bankName: b.bank_name,
    statementDate: b.statement_date,
    openingBalance: b.opening_balance,
    closingBalance: b.closing_balance,
    totalRows: b.total_rows,
    matchedCount: b.matched_count,
    discrepancyCount: b.discrepancy_count,
    isSimulated: b.is_simulated,
    uploadedByLabel:
      b.uploader?.role === "ADMIN_DEMO" ? "Quản trị viên" : shortName(b.uploader?.full_name ?? null),
    createdAt: b.created_at,
  }));

  const itemDtos: ReconciliationItemDto[] = filtered.map((item) => {
    const candidateIds = Array.isArray(item.candidate_payment_ids) ? item.candidate_payment_ids : [];
    const candidates = candidateIds
      .map((cid) => paymentMap.get(cid))
      .filter((p): p is PaymentDbRow => Boolean(p))
      .map(toCandidate);

    return {
      id: item.id,
      batchId: item.batch_id,
      batchFileName: item.batch?.file_name ?? "Sao kê CSV",
      bankTxId: item.statement_row?.bank_tx_id ?? null,
      referenceCode: item.reference_code,
      paymentId: item.payment_id,
      contractId: item.contract_id,
      roomLabel: item.contract ? (displayText(item.contract.room_label) ?? "Phòng thuê") : null,
      matchStatus: item.match_status,
      bankAmount: item.bank_amount,
      systemAmount: item.system_amount,
      amountDiff: item.amount_diff,
      bankTime: item.bank_time,
      systemTime: item.system_time,
      bankStatus: item.bank_status,
      systemStatus: item.system_status,
      discrepancyReason: item.discrepancy_reason,
      candidates,
      resolutionStatus: item.resolution_status,
      resolutionNote: item.resolution_note,
      resolvedByLabel:
        item.resolver?.role === "ADMIN_DEMO"
          ? "Quản trị viên"
          : shortName(item.resolver?.full_name ?? null),
      resolvedAt: item.resolved_at,
      createdAt: item.created_at,
    };
  });

  return {
    summary,
    batches: batchDtos,
    items: itemDtos,
  };
}
