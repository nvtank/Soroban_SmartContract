"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  CheckCircle2,
  FileSpreadsheet,
  FileUp,
  Info,
  RefreshCw,
  ShieldAlert,
  X,
} from "lucide-react";
import type {
  AdminReconciliationOverviewDto,
  ReconciliationItemDto,
  ReconciliationMatchStatus,
  ReconciliationPreviewDto,
  ReconciliationResolutionStatus,
} from "@/domain/admin/dto";
import { adminApi, formatVnd } from "@/lib/admin/api-client";
import { AdminPageHeader } from "@/components/admin/shell/AdminPageHeader";
import { MockBadge } from "@/components/shared";
import { useAdminLiveSync } from "@/components/admin/shared/AdminLiveSyncProvider";
import { formatDateTime } from "@/components/admin/data/formatters";

const MATCH_META: Record<
  ReconciliationMatchStatus,
  { label: string; className: string }
> = {
  MATCHED: { label: "Khớp", className: "border-primary/30 bg-primary/10 text-primary-strong" },
  AMOUNT_MISMATCH: { label: "Sai tiền / Lệch trạng thái", className: "border-brick/35 bg-brick/12 text-brick-ink" },
  MISSING_IN_RENTFLOW: { label: "Thiếu ở RentFlow", className: "border-amber/40 bg-amber/20 text-amber-ink" },
  MISSING_IN_BANK: { label: "Thiếu ở sao kê NH", className: "border-amber/40 bg-amber/20 text-amber-ink" },
  DUPLICATE: { label: "Trùng giao dịch", className: "border-brick/40 bg-brick/15 text-brick-ink" },
  AMBIGUOUS: { label: "Mơ hồ (không tự ghép)", className: "border-ink/25 bg-surface text-ink" },
};

const RESOLUTION_LABELS: Record<ReconciliationResolutionStatus, string> = {
  PENDING: "Chờ rà soát",
  MANUALLY_MATCHED: "Đã ghi nhận đối chiếu thủ công",
  NOTED_DISCREPANCY: "Đã ghi nhận sai lệch",
  ESCALATED: "Chuyển kiểm tra thêm",
  IGNORED: "Bỏ qua có lý do",
};

export function ReconciliationView() {
  const { syncVersion } = useAdminLiveSync();
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const [data, setData] = useState<AdminReconciliationOverviewDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const matchFilter = searchParams.get("matchStatus") ?? "";
  const resolutionFilter = searchParams.get("resolutionStatus") ?? "";
  const batchFilter = searchParams.get("batchId") ?? "";

  const updateFilterParam = useCallback(
    (key: "matchStatus" | "resolutionStatus" | "batchId", value: string) => {
      const next = new URLSearchParams(searchParams.toString());
      if (!value) next.delete(key);
      else next.set(key, value);
      const q = next.toString();
      router.replace(q ? `${pathname}?${q}` : pathname, { scroll: false });
    },
    [pathname, router, searchParams],
  );

  const setMatchFilter = (v: string) => updateFilterParam("matchStatus", v);
  const setResolutionFilter = (v: string) => updateFilterParam("resolutionStatus", v);
  const setBatchFilter = (v: string) => updateFilterParam("batchId", v);

  // Import CSV state
  const [fileName, setFileName] = useState("sao-ke-ngan-hang-mo-phong.csv");
  const [bankName, setBankName] = useState("Ngân hàng mô phỏng RentFlow (CSV)");
  const [csvContent, setCsvContent] = useState("");
  const [preview, setPreview] = useState<ReconciliationPreviewDto | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importNotice, setImportNotice] = useState<{ tone: "ok" | "warn" | "err"; text: string } | null>(null);

  // Manual resolution modal state
  const [selectedItem, setSelectedItem] = useState<ReconciliationItemDto | null>(null);
  const [resolutionStatus, setResolutionStatus] =
    useState<Exclude<ReconciliationResolutionStatus, "PENDING">>("NOTED_DISCREPANCY");
  const [linkedPaymentId, setLinkedPaymentId] = useState<string>("");
  const [resolutionNote, setResolutionNote] = useState("");
  const [resolving, setResolving] = useState(false);
  const [resolveError, setResolveError] = useState<string | null>(null);
  const resolveDialogRef = useRef<HTMLDialogElement>(null);
  const resolveTitleId = useId();

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await adminApi.reconciliation({
        batchId: batchFilter || undefined,
        matchStatus: matchFilter || undefined,
        resolutionStatus: resolutionFilter || undefined,
      });
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể tải dữ liệu đối soát ngân hàng.");
    } finally {
      setLoading(false);
    }
  }, [batchFilter, matchFilter, resolutionFilter]);

  useEffect(() => {
    let active = true;
    adminApi
      .reconciliation({
        batchId: batchFilter || undefined,
        matchStatus: matchFilter || undefined,
        resolutionStatus: resolutionFilter || undefined,
      })
      .then((res) => {
        if (active) {
          setData(res);
          setError(null);
        }
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof Error ? err.message : "Không thể tải dữ liệu đối soát ngân hàng.");
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [batchFilter, matchFilter, resolutionFilter, syncVersion]);

  useEffect(() => {
    const dialog = resolveDialogRef.current;
    if (!dialog) return;
    if (selectedItem && !dialog.open) {
      dialog.showModal();
    } else if (!selectedItem && dialog.open) {
      dialog.close();
    }
  }, [selectedItem]);

  async function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileName(file.name);
    const text = await file.text();
    setCsvContent(text);
    setPreview(null);
    setImportNotice(null);
  }

  async function loadSampleCsv() {
    setImportNotice(null);
    setPreview(null);
    try {
      const paymentsPage = await adminApi.payments({ pageSize: 20 });
      const funded = paymentsPage.items.filter(
        (p) => p.status === "CONFIRMED" || p.status === "OVERPAID" || p.status === "UNDERPAID",
      );
      const now = new Date().toISOString();
      const first = funded[0];
      const second = funded[1];
      const third = funded[2];
      const rows: string[] = [
        "bank_tx_id,reference_code,amount,direction,tx_time,status,description",
      ];

      if (first?.orderCode) {
        rows.push(
          `FT-SIM-MATCH-01,${first.orderCode},${first.paidAmount},CREDIT,${first.createdAt},SUCCESS,Khớp cọc/thuê ${first.roomLabel}`,
        );
      }
      if (second?.orderCode) {
        const wrongAmt = (BigInt(second.paidAmount) + 600_000n).toString();
        rows.push(
          `FT-SIM-DIFF-02,${second.orderCode},${wrongAmt},CREDIT,${second.createdAt},SUCCESS,Sai tiền (+600k) so với RentFlow`,
        );
        rows.push(
          `FT-SIM-DIFF-02,${second.orderCode},${wrongAmt},CREDIT,${second.createdAt},SUCCESS,Dòng sao kê bị trùng mã GD`,
        );
      }
      if (third?.orderCode) {
        rows.push(
          `FT-SIM-AMB-03,NO-REF-TRANSFER,${third.paidAmount},CREDIT,${third.createdAt},SUCCESS,Chuyển khoản thiếu mã tham chiếu (case mơ hồ)`,
        );
      }
      rows.push(
        `FT-SIM-EXTRA-04,999888777,4200000,CREDIT,${now},SUCCESS,Tiền vào sao kê nhưng thiếu giao dịch trên RentFlow`,
      );

      setFileName(`sao-ke-demo-${now.slice(0, 10)}.csv`);
      setCsvContent(rows.join("\n"));
    } catch {
      const now = new Date().toISOString();
      setFileName(`sao-ke-demo-${now.slice(0, 10)}.csv`);
      setCsvContent(
        [
          "bank_tx_id,reference_code,amount,direction,tx_time,status,description",
          `FT-SIM-01,880000001,6000000,CREDIT,${now},SUCCESS,Nộp cọc phòng 402`,
          `FT-SIM-02,880000002,3500000,CREDIT,${now},SUCCESS,Nộp tiền thuê sai lệch`,
          `FT-SIM-02,880000002,3500000,CREDIT,${now},SUCCESS,Dòng trùng giao dịch`,
          `FT-SIM-03,999888777,4200000,CREDIT,${now},SUCCESS,Giao dịch thiếu phía RentFlow`,
        ].join("\n"),
      );
    }
  }

  async function runPreview() {
    if (!csvContent.trim()) {
      setImportNotice({ tone: "err", text: "Vui lòng chọn tệp CSV hoặc dán nội dung sao kê trước khi xem trước." });
      return;
    }
    setPreviewing(true);
    setImportNotice(null);
    try {
      const res = await adminApi.previewReconciliation({ fileName, csvContent });
      setPreview(res);
      if (res.alreadyImported) {
        setImportNotice({
          tone: "warn",
          text: "Tệp CSV này (cùng SHA-256) đã được nhập trước đó. Hệ thống chặn nhập trùng và sẽ không sinh thêm bản ghi.",
        });
      } else if (res.validationErrors.length > 0) {
        setImportNotice({
          tone: "err",
          text: `Phát hiện ${res.validationErrors.length} lỗi định dạng trong tệp CSV. Cần sửa trước khi lưu.`,
        });
      }
    } catch (err) {
      setImportNotice({
        tone: "err",
        text: err instanceof Error ? err.message : "Không thể kiểm tra tệp sao kê.",
      });
    } finally {
      setPreviewing(false);
    }
  }

  async function confirmImport() {
    if (!preview || preview.validationErrors.length > 0) return;
    setImporting(true);
    setImportNotice(null);
    try {
      const res = await adminApi.importReconciliation({
        fileName,
        csvContent,
        bankName,
      });
      if (res.alreadyImported) {
        setImportNotice({
          tone: "warn",
          text: "Tệp sao kê này đã tồn tại (idempotent) — không sinh thêm bản ghi mới.",
        });
      } else {
        setImportNotice({
          tone: "ok",
          text: `Đã lưu đợt đối soát thành công: ${res.summary.MATCHED} khớp, ${
            res.summary.AMOUNT_MISMATCH +
            res.summary.MISSING_IN_RENTFLOW +
            res.summary.MISSING_IN_BANK +
            res.summary.DUPLICATE +
            res.summary.AMBIGUOUS
          } sai lệch/cần rà soát. Đã ghi nhật ký kiểm toán.`,
        });
        setPreview(null);
      }
      await load();
    } catch (err) {
      setImportNotice({
        tone: "err",
        text: err instanceof Error ? err.message : "Không thể lưu đợt đối soát.",
      });
    } finally {
      setImporting(false);
    }
  }

  function openResolveModal(item: ReconciliationItemDto) {
    setSelectedItem(item);
    setResolutionStatus(
      item.matchStatus === "AMBIGUOUS" && item.candidates.length > 0
        ? "MANUALLY_MATCHED"
        : "NOTED_DISCREPANCY",
    );
    setLinkedPaymentId(item.candidates[0]?.paymentId ?? item.paymentId ?? "");
    setResolutionNote(item.resolutionNote ?? "");
    setResolveError(null);
  }

  async function submitResolution(e: FormEvent) {
    e.preventDefault();
    if (!selectedItem) return;
    if (resolutionNote.trim().length < 5) {
      setResolveError("Lý do xử lý thủ công cần tối thiểu 5 ký tự.");
      return;
    }
    setResolving(true);
    setResolveError(null);
    try {
      await adminApi.resolveReconciliation(selectedItem.id, {
        resolutionStatus,
        resolutionNote: resolutionNote.trim(),
        linkedPaymentId:
          resolutionStatus === "MANUALLY_MATCHED" && linkedPaymentId ? linkedPaymentId : null,
      });
      setSelectedItem(null);
      setImportNotice({
        tone: "ok",
        text: "Đã lưu ghi nhận xử lý thủ công và nhật ký kiểm toán (ADMIN_RECONCILIATION_RESOLVE).",
      });
      if (resolutionFilter === "PENDING") {
        setResolutionFilter("");
      } else {
        await load();
      }
    } catch (err) {
      setResolveError(err instanceof Error ? err.message : "Không thể lưu ghi nhận xử lý thủ công.");
    } finally {
      setResolving(false);
    }
  }

  const summary = data?.summary;
  const filteredSummaryCards = useMemo(
    () =>
      summary
        ? [
            { key: "MATCHED", label: "Khớp hoàn toàn", count: summary.MATCHED, tone: "text-primary-strong" },
            { key: "AMOUNT_MISMATCH", label: "Sai tiền / Trạng thái", count: summary.AMOUNT_MISMATCH, tone: "text-brick-ink" },
            { key: "MISSING_IN_RENTFLOW", label: "Thiếu ở RentFlow", count: summary.MISSING_IN_RENTFLOW, tone: "text-amber-ink" },
            { key: "MISSING_IN_BANK", label: "Thiếu ở sao kê NH", count: summary.MISSING_IN_BANK, tone: "text-amber-ink" },
            { key: "DUPLICATE", label: "Trùng giao dịch", count: summary.DUPLICATE, tone: "text-brick-ink" },
            { key: "AMBIGUOUS", label: "Mơ hồ (chờ rà soát)", count: summary.AMBIGUOUS, tone: "text-ink" },
          ]
        : [],
    [summary],
  );

  return (
    <div className="mx-auto w-full max-w-7xl space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <AdminPageHeader
        title="Đối soát ngân hàng (CSV mô phỏng)"
        description="Nhập sao kê CSV mô phỏng, kiểm tra định dạng và xem trước kết quả đối chiếu trước khi lưu. Case mơ hồ không tự ghép; mọi xử lý thủ công được lưu nhật ký kiểm toán."
        badge={<MockBadge label="Sao kê mô phỏng" />}
        actions={
          <button
            type="button"
            onClick={() => void load()}
            disabled={loading}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-line bg-paper px-4 py-2 text-sm font-semibold text-ink hover:bg-surface disabled:opacity-60"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} aria-hidden="true" />
            Làm mới
          </button>
        }
      />

      {/* Nguyên tắc an toàn tài chính */}
      <div className="flex items-start gap-3 rounded-2xl border border-amber/35 bg-amber/12 px-4 py-3 text-xs leading-relaxed text-amber-ink">
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <p>
          <strong>Nguyên tắc kiểm soát:</strong> Dữ liệu sao kê ngân hàng trong bản demo là <strong>mô phỏng</strong>{" "}
          (không kết nối ngân hàng thật; payOS không phải tài khoản escrow). Thao tác đối soát{" "}
          <strong>không</strong> tự đánh dấu đã nhận tiền và <strong>không</strong> kích hoạt giải ngân.
        </p>
      </div>

      {/* Khu vực nhập & xem trước CSV */}
      <section
        data-admin-tour="recon-upload"
        aria-labelledby="recon-import-heading"
        className="min-w-0 space-y-4 overflow-hidden rounded-3xl border border-line bg-paper p-5 shadow-[0_10px_30px_-24px_rgb(20_33_61/0.22)]"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 id="recon-import-heading" className="flex items-center gap-2 text-base font-bold text-ink">
              <FileUp className="h-4 w-4 text-primary-strong" aria-hidden="true" />
              Nhập sao kê CSV mô phỏng
            </h2>
            <p className="mt-1 text-xs break-words text-ink/65">
              Cột bắt buộc:{" "}
              <code className="break-all">
                bank_tx_id, reference_code, amount, direction, tx_time, status, description
              </code>
              . Số tiền dùng số nguyên VND. Nhập lại cùng tệp (trùng SHA-256) sẽ không tạo bản ghi trùng.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadSampleCsv()}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-primary/35 bg-primary/8 px-3.5 py-2 text-xs font-semibold text-primary-strong hover:bg-primary/15"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden="true" />
            Tạo mẫu CSV đối soát thử nghiệm
          </button>
        </div>

        <div className="grid min-w-0 gap-3 sm:grid-cols-3">
          <label className="block min-w-0 text-xs font-semibold text-ink/80">
            Chọn tệp CSV từ máy
            <input
              type="file"
              accept=".csv,text/csv"
              onChange={(e) => void handleFileChange(e)}
              className="mt-1.5 block w-full max-w-full min-w-0 cursor-pointer rounded-xl border border-line bg-white px-3 py-2 text-xs text-ink file:mr-2 file:rounded-lg file:border-0 file:bg-surface file:px-2.5 file:py-1 file:text-xs file:font-semibold"
            />
          </label>
          <label className="block text-xs font-semibold text-ink/80">
            Tên tệp sao kê
            <input
              type="text"
              value={fileName}
              onChange={(e) => setFileName(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-line bg-white px-3 py-2 text-sm text-ink focus:border-primary focus:outline-none"
            />
          </label>
          <label className="block text-xs font-semibold text-ink/80">
            Ngân hàng nguồn (mô phỏng)
            <input
              type="text"
              value={bankName}
              onChange={(e) => setBankName(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-line bg-white px-3 py-2 text-sm text-ink focus:border-primary focus:outline-none"
            />
          </label>
        </div>

        <label className="block text-xs font-semibold text-ink/80">
          Nội dung CSV (xem trực tiếp hoặc dán dữ liệu)
          <textarea
            rows={5}
            value={csvContent}
            onChange={(e) => {
              setCsvContent(e.target.value);
              setPreview(null);
            }}
            placeholder="bank_tx_id,reference_code,amount,direction,tx_time,status,description"
            className="mt-1.5 w-full rounded-2xl border border-line bg-white p-3 font-mono text-xs text-ink focus:border-primary focus:outline-none"
          />
        </label>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => void runPreview()}
            disabled={previewing || !csvContent.trim()}
            className="cursor-pointer rounded-full bg-ink px-4 py-2 text-sm font-semibold text-paper hover:bg-primary-strong disabled:opacity-50"
          >
            {previewing ? "Đang kiểm tra…" : "Kiểm tra & Xem trước đối soát"}
          </button>
          {preview && preview.validationErrors.length === 0 && (
            <button
              type="button"
              onClick={() => void confirmImport()}
              disabled={importing}
              className="cursor-pointer rounded-full bg-primary-strong px-4 py-2 text-sm font-semibold text-white hover:bg-primary disabled:opacity-50"
            >
              {importing
                ? "Đang lưu…"
                : preview.alreadyImported
                  ? "Thử lưu lại (kiểm tra chống trùng)"
                  : "Xác nhận lưu đợt đối soát"}
            </button>
          )}
        </div>

        {importNotice && (
          <p
            role={importNotice.tone === "err" ? "alert" : "status"}
            className={`rounded-2xl px-4 py-3 text-sm font-medium ${
              importNotice.tone === "ok"
                ? "bg-primary/10 text-primary-strong"
                : importNotice.tone === "warn"
                  ? "bg-amber/20 text-amber-ink"
                  : "bg-brick/10 text-brick-ink"
            }`}
          >
            {importNotice.text}
          </p>
        )}

        {/* Kết quả xem trước */}
        {preview && (
          <div className="space-y-3 rounded-2xl border border-primary/25 bg-surface/50 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-ink">
                Kết quả xem trước ({preview.validRowCount} dòng hợp lệ · SHA-256:{" "}
                <code className="font-mono text-xs">{preview.fileHash.slice(0, 12)}…</code>)
              </h3>
              <span className="tabular text-xs font-semibold text-ink/70">
                Tổng tiền vào sao kê: {formatVnd(preview.bankCreditTotal)}
              </span>
            </div>

            {preview.validationErrors.length > 0 && (
              <ul className="space-y-1 rounded-xl border border-brick/30 bg-brick/8 p-3 text-xs text-brick-ink">
                {preview.validationErrors.map((err, idx) => (
                  <li key={idx}>
                    Dòng {err.rowNumber} ({err.field}): {err.message}
                  </li>
                ))}
              </ul>
            )}

            <div className="flex flex-wrap gap-2 text-xs">
              {(Object.keys(MATCH_META) as ReconciliationMatchStatus[]).map((status) => (
                <span
                  key={status}
                  className={`rounded-full border px-2.5 py-1 font-semibold ${MATCH_META[status].className}`}
                >
                  {MATCH_META[status].label}: {preview.summary[status]}
                </span>
              ))}
            </div>

            {preview.rows.length > 0 && (
              <div className="overflow-x-auto rounded-xl border border-line bg-paper">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-line bg-surface/65 font-bold text-ink/70 uppercase">
                      <th className="px-3 py-2">Trạng thái đối chiếu</th>
                      <th className="px-3 py-2">Mã GD NH / Tham chiếu</th>
                      <th className="px-3 py-2 text-right">Sao kê (VND)</th>
                      <th className="px-3 py-2 text-right">RentFlow (VND)</th>
                      <th className="px-3 py-2 text-right">Chênh lệch</th>
                      <th className="px-3 py-2">Chi tiết</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {preview.rows.map((row, idx) => (
                      <tr key={idx}>
                        <td className="px-3 py-2 whitespace-nowrap">
                          <span
                            className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-semibold ${MATCH_META[row.matchStatus].className}`}
                          >
                            {MATCH_META[row.matchStatus].label}
                          </span>
                        </td>
                        <td className="px-3 py-2 font-mono">
                          <div>{row.bankTxId ?? "—"}</div>
                          <div className="text-[11px] text-ink/60">{row.referenceCode ?? "—"}</div>
                        </td>
                        <td className="tabular px-3 py-2 text-right font-semibold">
                          {row.bankAmount ? formatVnd(row.bankAmount) : "—"}
                        </td>
                        <td className="tabular px-3 py-2 text-right font-semibold">
                          {row.systemAmount ? formatVnd(row.systemAmount) : "—"}
                        </td>
                        <td className="tabular px-3 py-2 text-right font-semibold">
                          {formatVnd(row.amountDiff)}
                        </td>
                        <td className="max-w-sm px-3 py-2 text-ink/75">{row.discrepancyReason}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </section>

      {error && (
        <div role="alert" className="rounded-2xl border border-brick/30 bg-brick/8 p-4 text-sm text-brick-ink">
          {error}
        </div>
      )}

      {/* Thẻ tổng hợp kết quả đã lưu */}
      {summary && (
        <section aria-label="Tổng hợp đối soát" className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {filteredSummaryCards.map((card) => (
            <button
              key={card.key}
              type="button"
              onClick={() => setMatchFilter(matchFilter === card.key ? "" : card.key)}
              className={`cursor-pointer rounded-2xl border p-4 text-left transition-colors ${
                matchFilter === card.key
                  ? "border-primary bg-primary/10"
                  : "border-line bg-paper hover:border-primary/40"
              }`}
            >
              <p className="text-xs font-semibold text-ink/65">{card.label}</p>
              <p className={`tabular mt-1 text-2xl font-bold ${card.tone}`}>{card.count}</p>
            </button>
          ))}
        </section>
      )}

      {/* Bộ lọc danh sách kết quả */}
      <div
        data-admin-tour="recon-filters"
        className="grid min-w-0 gap-3 rounded-2xl border border-line bg-paper p-3.5 sm:flex sm:flex-wrap sm:items-center"
      >
        <label className="flex min-w-0 flex-col gap-1 text-xs font-semibold text-ink/70 sm:flex-row sm:items-center sm:gap-2">
          <span className="shrink-0">Đợt sao kê</span>
          <select
            value={batchFilter}
            onChange={(e) => setBatchFilter(e.target.value)}
            className="w-full max-w-full min-w-0 truncate rounded-xl border border-line bg-surface/60 px-3 py-2 text-xs font-medium text-ink sm:w-auto sm:max-w-xs"
          >
            <option value="">Tất cả đợt ({data?.batches.length ?? 0})</option>
            {(data?.batches ?? []).map((b) => (
              <option key={b.id} value={b.id}>
                {b.fileName} ({b.totalRows} dòng)
              </option>
            ))}
          </select>
        </label>

        <label className="flex min-w-0 flex-col gap-1 text-xs font-semibold text-ink/70 sm:flex-row sm:items-center sm:gap-2">
          <span className="shrink-0">Kết quả đối chiếu</span>
          <select
            value={matchFilter}
            onChange={(e) => setMatchFilter(e.target.value)}
            className="w-full max-w-full min-w-0 rounded-xl border border-line bg-surface/60 px-3 py-2 text-xs font-medium text-ink sm:w-auto"
          >
            <option value="">Tất cả trạng thái</option>
            {(Object.keys(MATCH_META) as ReconciliationMatchStatus[]).map((k) => (
              <option key={k} value={k}>
                {MATCH_META[k].label}
              </option>
            ))}
          </select>
        </label>

        <label className="flex min-w-0 flex-col gap-1 text-xs font-semibold text-ink/70 sm:flex-row sm:items-center sm:gap-2">
          <span className="shrink-0">Xử lý thủ công</span>
          <select
            value={resolutionFilter}
            onChange={(e) => setResolutionFilter(e.target.value)}
            className="w-full max-w-full min-w-0 rounded-xl border border-line bg-surface/60 px-3 py-2 text-xs font-medium text-ink sm:w-auto"
          >
            <option value="">Tất cả</option>
            {(Object.keys(RESOLUTION_LABELS) as ReconciliationResolutionStatus[]).map((k) => (
              <option key={k} value={k}>
                {RESOLUTION_LABELS[k]}
              </option>
            ))}
          </select>
        </label>
      </div>

      {/* Bảng chi tiết đối soát */}
      <section data-admin-tour="recon-table" aria-labelledby="recon-items-heading" className="min-w-0 space-y-3">
        <h2 id="recon-items-heading" className="text-base font-bold text-ink">
          Danh sách dòng đối soát ({data?.items.length ?? 0})
        </h2>

        {loading && !data ? (
          <div className="h-48 animate-pulse rounded-2xl border border-line bg-surface/60" />
        ) : !data || data.items.length === 0 ? (
          <div className="rounded-2xl border border-line bg-paper p-8 text-center text-sm text-ink/65">
            Chưa có bản ghi đối soát nào khớp bộ lọc. Hãy nhập sao kê CSV mô phỏng ở khung trên.
          </div>
        ) : (
          <div className="w-full max-w-full overflow-x-auto rounded-2xl border border-line bg-paper shadow-[0_10px_30px_-24px_rgb(20_33_61/0.22)]">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-line bg-surface/60 text-xs font-bold text-ink/65 uppercase">
                  <th className="px-4 py-3">Kết quả</th>
                  <th className="px-4 py-3">Mã tham chiếu / Phòng</th>
                  <th className="px-4 py-3 text-right">Sao kê (mô phỏng)</th>
                  <th className="px-4 py-3 text-right">RentFlow</th>
                  <th className="px-4 py-3 text-right">Chênh lệch</th>
                  <th className="px-4 py-3">Lý do / Ghi nhận thủ công</th>
                  <th className="px-4 py-3 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {data.items.map((item) => (
                  <tr key={item.id} className="hover:bg-surface/45">
                    <td className="px-4 py-3.5 align-top whitespace-nowrap">
                      <span
                        className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-semibold ${MATCH_META[item.matchStatus].className}`}
                      >
                        {MATCH_META[item.matchStatus].label}
                      </span>
                      <div className="mt-1 text-[11px] font-medium text-ink/60">
                        {RESOLUTION_LABELS[item.resolutionStatus]}
                      </div>
                    </td>
                    <td className="px-4 py-3.5 align-top">
                      <div className="font-mono text-xs font-semibold text-ink">
                        {item.referenceCode ?? "—"}
                      </div>
                      {item.bankTxId && (
                        <div className="font-mono text-[11px] text-ink/60">NH: {item.bankTxId}</div>
                      )}
                      {item.contractId && item.roomLabel ? (
                        <Link
                          href={`/admin/hop-dong/${item.contractId}`}
                          className="mt-0.5 inline-block text-xs font-semibold text-primary-strong hover:underline"
                        >
                          {item.roomLabel}
                        </Link>
                      ) : null}
                      <div className="mt-0.5 text-[11px] text-ink/55">
                        {formatDateTime(item.bankTime ?? item.systemTime ?? item.createdAt)}
                      </div>
                    </td>
                    <td className="tabular px-4 py-3.5 text-right align-top text-xs font-semibold whitespace-nowrap">
                      {item.bankAmount ? formatVnd(item.bankAmount) : "—"}
                      {item.bankStatus && (
                        <div className="text-[11px] font-normal text-ink/60">{item.bankStatus}</div>
                      )}
                    </td>
                    <td className="tabular px-4 py-3.5 text-right align-top text-xs font-semibold whitespace-nowrap">
                      {item.systemAmount ? formatVnd(item.systemAmount) : "—"}
                      {item.systemStatus && (
                        <div className="text-[11px] font-normal text-ink/60">{item.systemStatus}</div>
                      )}
                    </td>
                    <td className="tabular px-4 py-3.5 text-right align-top text-xs font-bold whitespace-nowrap">
                      <span className={item.amountDiff === "0" ? "text-primary-strong" : "text-brick-ink"}>
                        {formatVnd(item.amountDiff)}
                      </span>
                    </td>
                    <td className="max-w-md px-4 py-3.5 align-top text-xs leading-relaxed text-ink/80">
                      <p>{item.discrepancyReason}</p>
                      {item.matchStatus === "AMBIGUOUS" && item.candidates.length > 0 && (
                        <div className="mt-1.5 rounded-xl border border-line bg-surface/70 p-2 text-[11px]">
                          <p className="font-semibold text-ink">Ứng viên chưa tự ghép:</p>
                          {item.candidates.map((c) => (
                            <p key={c.paymentId} className="font-mono text-ink/75">
                              • {c.orderCode} · {c.roomLabel} · {formatVnd(c.paidAmount)} ({c.status})
                            </p>
                          ))}
                        </div>
                      )}
                      {item.resolutionNote && item.matchStatus !== "MATCHED" && (
                        <p className="mt-1.5 rounded-xl bg-primary/8 px-2.5 py-1.5 text-[11px] text-primary-strong">
                          <strong>Ghi nhận thủ công:</strong> {item.resolutionNote}
                          {item.resolvedByLabel ? ` · ${item.resolvedByLabel}` : ""}
                          {item.resolvedAt ? ` (${formatDateTime(item.resolvedAt)})` : ""}
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-3.5 text-right align-top whitespace-nowrap">
                      {item.matchStatus !== "MATCHED" ? (
                        <button
                          type="button"
                          onClick={() => openResolveModal(item)}
                          className="cursor-pointer rounded-full border border-primary/40 bg-paper px-3 py-1.5 text-xs font-semibold text-primary-strong hover:bg-primary/10"
                        >
                          {item.resolutionStatus === "PENDING" ? "Xử lý thủ công" : "Cập nhật lý do"}
                        </button>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-primary-strong">
                          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                          Đã khớp
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Lịch sử các đợt sao kê đã nhập */}
      {data && data.batches.length > 0 && (
        <section data-admin-tour="recon-batches" aria-labelledby="recon-batches-heading" className="space-y-3">
          <h2 id="recon-batches-heading" className="text-base font-bold text-ink">
            Lịch sử tệp sao kê đã nhập ({data.batches.length})
          </h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {data.batches.map((b) => (
              <article key={b.id} className="rounded-2xl border border-line bg-paper p-4 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <p className="font-bold text-ink">{b.fileName}</p>
                  <span className="rounded-full bg-surface px-2 py-0.5 font-mono text-[10px] text-ink/70">
                    {b.fileHash.slice(0, 8)}
                  </span>
                </div>
                <p className="mt-1 text-ink/65">{b.bankName}</p>
                <dl className="mt-3 grid grid-cols-2 gap-2 border-t border-line pt-2.5">
                  <div>
                    <dt className="text-ink/55">Số dư cuối kỳ (mô phỏng)</dt>
                    <dd className="tabular font-bold text-ink">{formatVnd(b.closingBalance)}</dd>
                  </div>
                  <div>
                    <dt className="text-ink/55">Khớp / Sai lệch</dt>
                    <dd className="tabular font-bold text-ink">
                      <span className="text-primary-strong">{b.matchedCount}</span> /{" "}
                      <span className="text-brick-ink">{b.discrepancyCount}</span>
                    </dd>
                  </div>
                </dl>
                <p className="mt-2 text-[11px] text-ink/55">
                  Nhập lúc {formatDateTime(b.createdAt)} · {b.uploadedByLabel ?? "Quản trị viên"}
                </p>
              </article>
            ))}
          </div>
        </section>
      )}

      {/* Modal xử lý thủ công có audit */}
      <dialog
        ref={resolveDialogRef}
        aria-labelledby={resolveTitleId}
        onCancel={(e) => {
          e.preventDefault();
          if (!resolving) setSelectedItem(null);
        }}
        className="m-auto w-full max-w-lg rounded-3xl border border-line bg-paper p-0 text-ink shadow-soft backdrop:bg-ink/45"
      >
        {selectedItem && (
          <form onSubmit={submitResolution} className="space-y-4 p-6">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id={resolveTitleId} className="text-lg font-bold text-ink">
                  Ghi nhận xử lý đối soát thủ công
                </h2>
                <p className="mt-1 text-xs text-ink/65">
                  Mã tham chiếu: <code className="font-mono">{selectedItem.referenceCode ?? "—"}</code> ·{" "}
                  {MATCH_META[selectedItem.matchStatus].label}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedItem(null)}
                disabled={resolving}
                aria-label="Đóng hộp thoại"
                className="grid size-9 cursor-pointer place-items-center rounded-xl hover:bg-surface"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="flex items-start gap-2 rounded-2xl border border-line bg-surface/70 p-3 text-xs text-ink/75">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-primary-strong" aria-hidden="true" />
              <p>
                Thao tác này chỉ lưu kết quả rà soát đối soát và nhật ký kiểm toán (`ADMIN_RECONCILIATION_RESOLVE`),
                không thay đổi trạng thái thanh toán của khách hàng và không kích hoạt giải ngân.
              </p>
            </div>

            <label className="block text-xs font-semibold text-ink">
              Hướng xử lý ghi nhận
              <select
                value={resolutionStatus}
                onChange={(e) =>
                  setResolutionStatus(e.target.value as Exclude<ReconciliationResolutionStatus, "PENDING">)
                }
                className="mt-1.5 w-full rounded-xl border border-line bg-white px-3 py-2.5 text-sm text-ink"
              >
                <option value="MANUALLY_MATCHED">Đã đối chiếu thủ công (ghép tham chiếu kiểm toán)</option>
                <option value="NOTED_DISCREPANCY">Đã ghi nhận sai lệch &amp; chuyển bộ phận nghiệp vụ</option>
                <option value="ESCALATED">Đánh dấu leo thang kiểm tra</option>
                <option value="IGNORED">Bỏ qua có lý do (ví dụ dòng trùng/test)</option>
              </select>
            </label>

            {resolutionStatus === "MANUALLY_MATCHED" && selectedItem.candidates.length > 0 && (
              <label className="block text-xs font-semibold text-ink">
                Chọn giao dịch RentFlow để liên kết tham chiếu (chỉ phục vụ kiểm toán)
                <select
                  value={linkedPaymentId}
                  onChange={(e) => setLinkedPaymentId(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-line bg-white px-3 py-2.5 text-sm text-ink"
                >
                  <option value="">-- Không liên kết cụ thể --</option>
                  {selectedItem.candidates.map((c) => (
                    <option key={c.paymentId} value={c.paymentId}>
                      {c.orderCode} · {c.roomLabel} · {formatVnd(c.paidAmount)} ({c.status})
                    </option>
                  ))}
                </select>
              </label>
            )}

            <label className="block text-xs font-semibold text-ink">
              Lý do xử lý thủ công <span className="text-brick-ink">*</span>
              <textarea
                required
                minLength={5}
                rows={3}
                value={resolutionNote}
                onChange={(e) => setResolutionNote(e.target.value)}
                placeholder="Ghi rõ căn cứ đối chiếu, biên lai kiểm tra hoặc bước xử lý tiếp theo..."
                className="mt-1.5 w-full rounded-xl border border-line bg-white p-3 text-sm text-ink focus:border-primary focus:outline-none"
              />
            </label>

            {resolveError && (
              <p role="alert" className="flex items-center gap-1.5 rounded-xl bg-brick/10 px-3 py-2 text-xs text-brick-ink">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                {resolveError}
              </p>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setSelectedItem(null)}
                disabled={resolving}
                className="cursor-pointer rounded-full border border-line px-4 py-2 text-xs font-semibold text-ink hover:bg-surface"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={resolving}
                className="cursor-pointer rounded-full bg-primary-strong px-4 py-2 text-xs font-semibold text-white hover:bg-primary disabled:opacity-60"
              >
                {resolving ? "Đang lưu…" : "Lưu ghi nhận & Audit"}
              </button>
            </div>
          </form>
        )}
      </dialog>
    </div>
  );
}
