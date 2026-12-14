"use client";

import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  History,
  Radar,
  RefreshCw,
  ShieldCheck,
  X,
} from "lucide-react";
import type {
  AdminRiskOverviewDto,
  RiskAlertDto,
  RiskAlertStatus,
  RiskSeverity,
} from "@/domain/admin/dto";
import { adminApi } from "@/lib/admin/api-client";
import { AdminPageHeader } from "@/components/admin/shell/AdminPageHeader";
import { useAdminLiveSync } from "@/components/admin/shared/AdminLiveSyncProvider";
import { formatDateTime } from "@/components/admin/data/formatters";

const SEVERITY_META: Record<RiskSeverity, { label: string; className: string }> = {
  CRITICAL: { label: "Nghiêm trọng", className: "border-brick/45 bg-brick/15 text-brick-ink" },
  HIGH: { label: "Cao", className: "border-brick/35 bg-brick/10 text-brick-ink" },
  MEDIUM: { label: "Trung bình", className: "border-amber/40 bg-amber/20 text-amber-ink" },
  LOW: { label: "Thấp", className: "border-line bg-surface text-ink/75" },
};

const STATUS_META: Record<RiskAlertStatus, { label: string; className: string }> = {
  OPEN: { label: "Mở · Chờ xử lý", className: "border-brick/35 bg-brick/10 text-brick-ink" },
  INVESTIGATING: { label: "Đang kiểm tra", className: "border-amber/40 bg-amber/20 text-amber-ink" },
  RESOLVED: { label: "Đã xử lý", className: "border-primary/35 bg-primary/12 text-primary-strong" },
  DISMISSED: { label: "Đóng (không bất thường)", className: "border-line bg-surface text-ink/70" },
};

export function RiskMonitoringView() {
  const { syncVersion } = useAdminLiveSync();
  const searchParams = useSearchParams();
  const [data, setData] = useState<AdminRiskOverviewDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [statusFilter, setStatusFilter] = useState<string>(searchParams.get("status") ?? "");
  const [severityFilter, setSeverityFilter] = useState<string>(searchParams.get("severity") ?? "");
  const [ruleFilter, setRuleFilter] = useState<string>(searchParams.get("ruleCode") ?? "");

  const [selected, setSelected] = useState<RiskAlertDto | null>(null);
  const [nextStatus, setNextStatus] = useState<RiskAlertStatus>("INVESTIGATING");
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const dialogTitleId = useId();

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await adminApi.risk({
        status: statusFilter || undefined,
        severity: severityFilter || undefined,
        ruleCode: ruleFilter || undefined,
      });
      setData(res);
      setSelected((prev) => (prev ? res.items.find((i) => i.id === prev.id) ?? null : null));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể tải danh sách cảnh báo giao dịch.");
    } finally {
      setLoading(false);
    }
  }, [ruleFilter, severityFilter, statusFilter]);

  useEffect(() => {
    let active = true;
    adminApi
      .risk({
        status: statusFilter || undefined,
        severity: severityFilter || undefined,
        ruleCode: ruleFilter || undefined,
      })
      .then((res) => {
        if (active) {
          setData(res);
          setError(null);
          setSelected((prev) => (prev ? res.items.find((i) => i.id === prev.id) ?? null : null));
        }
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : "Không thể tải danh sách cảnh báo giao dịch.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [ruleFilter, severityFilter, statusFilter, syncVersion]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (selected && !dialog.open) {
      dialog.showModal();
    } else if (!selected && dialog.open) {
      dialog.close();
    }
  }, [selected]);

  async function runScan() {
    setScanning(true);
    setNotice(null);
    setError(null);
    try {
      const res = await adminApi.scanRisk();
      setNotice(
        `Đã rà soát theo 5 quy tắc ngưỡng cố định: phát hiện ${res.evaluated} dấu hiệu, tạo mới ${res.created} cảnh báo.`,
      );
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể chạy quét quy tắc.");
    } finally {
      setScanning(false);
    }
  }

  function openDetail(alert: RiskAlertDto) {
    setSelected(alert);
    setNextStatus(alert.status === "OPEN" ? "INVESTIGATING" : alert.status);
    setReason("");
    setSaveError(null);
  }

  async function submitStatusUpdate(e: FormEvent) {
    e.preventDefault();
    if (!selected) return;
    if (reason.trim().length < 5) {
      setSaveError("Vui lòng nhập lý do cập nhật tối thiểu 5 ký tự.");
      return;
    }
    setSaving(true);
    setSaveError(null);
    try {
      await adminApi.updateRiskAlert(selected.id, {
        status: nextStatus,
        reason: reason.trim(),
      });
      setNotice(`Đã cập nhật cảnh báo sang trạng thái "${STATUS_META[nextStatus].label}" và lưu lịch sử kiểm toán.`);
      setReason("");
      await load();
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : "Không thể cập nhật trạng thái cảnh báo.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-7xl space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <AdminPageHeader
        title="Giám sát giao dịch & Cảnh báo"
        description="Phát hiện trùng lặp, sai lệch số tiền lớn hoặc tần suất giao dịch bất thường theo quy tắc có ngưỡng rõ ràng. Lưu đầy đủ lịch sử người xử lý, thời điểm và lý do."
        actions={
          <div data-admin-tour="risk-actions" className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void runScan()}
              disabled={scanning}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-primary-strong px-4 py-2 text-sm font-semibold text-white hover:bg-primary disabled:opacity-60"
            >
              <Radar className={`h-4 w-4 ${scanning ? "animate-spin" : ""}`} aria-hidden="true" />
              {scanning ? "Đang quét quy tắc…" : "Chạy quét quy tắc"}
            </button>
            <button
              type="button"
              onClick={() => void load()}
              disabled={loading}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-line bg-paper px-4 py-2 text-sm font-semibold text-ink hover:bg-surface disabled:opacity-60"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} aria-hidden="true" />
              Làm mới
            </button>
          </div>
        }
      />

      {/* Nguyên tắc minh bạch - Không dùng AI */}
      <div className="flex items-start gap-3 rounded-2xl border border-primary/25 bg-primary/8 px-4 py-3 text-xs leading-relaxed text-primary-strong">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <p>
          <strong>Không dùng AI tự kết luận gian lận:</strong> Toàn bộ cảnh báo sinh ra từ bộ 5 quy tắc số học minh
          bạch có ngưỡng công khai bên dưới. Cảnh báo chỉ mang tính hỗ trợ rà soát vận hành; quản trị viên là người
          kiểm tra và chịu trách nhiệm ghi nhận trạng thái.
        </p>
      </div>

      {notice && (
        <p role="status" className="rounded-2xl bg-primary/10 px-4 py-3 text-sm font-medium text-primary-strong">
          {notice}
        </p>
      )}
      {error && (
        <p role="alert" className="rounded-2xl bg-brick/10 px-4 py-3 text-sm font-medium text-brick-ink">
          {error}
        </p>
      )}

      {/* KPI tổng hợp */}
      {data && (
        <section data-admin-tour="risk-summary" aria-label="Tóm tắt cảnh báo" className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          <div className="rounded-2xl border border-line bg-paper p-4">
            <p className="text-xs font-semibold text-ink/60">Tổng cảnh báo</p>
            <p className="tabular mt-1 text-2xl font-bold text-ink">{data.summary.total}</p>
          </div>
          <div className="rounded-2xl border border-brick/30 bg-brick/6 p-4">
            <p className="text-xs font-semibold text-brick-ink">Đang mở</p>
            <p className="tabular mt-1 text-2xl font-bold text-brick-ink">{data.summary.open}</p>
          </div>
          <div className="rounded-2xl border border-amber/35 bg-amber/10 p-4">
            <p className="text-xs font-semibold text-amber-ink">Đang kiểm tra</p>
            <p className="tabular mt-1 text-2xl font-bold text-amber-ink">{data.summary.investigating}</p>
          </div>
          <div className="rounded-2xl border border-primary/30 bg-primary/8 p-4">
            <p className="text-xs font-semibold text-primary-strong">Đã xử lý</p>
            <p className="tabular mt-1 text-2xl font-bold text-primary-strong">{data.summary.resolved}</p>
          </div>
          <div className="rounded-2xl border border-line bg-paper p-4">
            <p className="text-xs font-semibold text-ink/60">Mức Cao / Nghiêm trọng đang mở</p>
            <p className="tabular mt-1 text-2xl font-bold text-brick-ink">{data.summary.highCriticalOpen}</p>
          </div>
        </section>
      )}

      {/* Danh mục quy tắc minh bạch */}
      {data && (
        <details className="rounded-2xl border border-line bg-paper p-4">
          <summary className="cursor-pointer text-sm font-bold text-ink">
            Xem 5 quy tắc và ngưỡng kích hoạt đang áp dụng ({data.rules.length} quy tắc)
          </summary>
          <div className="mt-3 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {data.rules.map((rule) => (
              <div key={rule.code} className="rounded-xl border border-line bg-surface/55 p-3 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-ink">{rule.name}</span>
                  <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${SEVERITY_META[rule.severity].className}`}>
                    {SEVERITY_META[rule.severity].label}
                  </span>
                </div>
                <p className="mt-1 font-mono text-[11px] text-ink/60">{rule.code}</p>
                <p className="mt-1.5 font-semibold text-ink/85">Ngưỡng: {rule.thresholdDesc}</p>
                <p className="mt-1 text-ink/65">{rule.description}</p>
              </div>
            ))}
          </div>
        </details>
      )}

      {/* Bộ lọc */}
      <div
        data-admin-tour="risk-filters"
        className="grid min-w-0 gap-3 rounded-2xl border border-line bg-paper p-3.5 sm:flex sm:flex-wrap sm:items-center"
      >
        <label className="flex min-w-0 flex-col gap-1 text-xs font-semibold text-ink/70 sm:flex-row sm:items-center sm:gap-2">
          <span className="shrink-0">Trạng thái</span>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="w-full max-w-full min-w-0 rounded-xl border border-line bg-surface/60 px-3 py-2 text-xs font-medium text-ink sm:w-auto"
          >
            <option value="">Tất cả trạng thái</option>
            {(Object.keys(STATUS_META) as RiskAlertStatus[]).map((s) => (
              <option key={s} value={s}>
                {STATUS_META[s].label}
              </option>
            ))}
          </select>
        </label>

        <label className="flex min-w-0 flex-col gap-1 text-xs font-semibold text-ink/70 sm:flex-row sm:items-center sm:gap-2">
          <span className="shrink-0">Mức độ</span>
          <select
            value={severityFilter}
            onChange={(e) => setSeverityFilter(e.target.value)}
            className="w-full max-w-full min-w-0 rounded-xl border border-line bg-surface/60 px-3 py-2 text-xs font-medium text-ink sm:w-auto"
          >
            <option value="">Tất cả mức độ</option>
            {(Object.keys(SEVERITY_META) as RiskSeverity[]).map((s) => (
              <option key={s} value={s}>
                {SEVERITY_META[s].label}
              </option>
            ))}
          </select>
        </label>

        <label className="flex min-w-0 flex-col gap-1 text-xs font-semibold text-ink/70 sm:flex-row sm:items-center sm:gap-2">
          <span className="shrink-0">Quy tắc</span>
          <select
            value={ruleFilter}
            onChange={(e) => setRuleFilter(e.target.value)}
            className="w-full max-w-full min-w-0 rounded-xl border border-line bg-surface/60 px-3 py-2 text-xs font-medium text-ink sm:w-auto"
          >
            <option value="">Tất cả quy tắc</option>
            {(data?.rules ?? []).map((r) => (
              <option key={r.code} value={r.code}>
                {r.name}
              </option>
            ))}
          </select>
        </label>
      </div>

      {/* Bảng cảnh báo */}
      <section data-admin-tour="risk-table" aria-labelledby="risk-list-heading" className="space-y-3">
        <h2 id="risk-list-heading" className="text-base font-bold text-ink">
          Danh sách cảnh báo giao dịch ({data?.items.length ?? 0})
        </h2>

        {loading && !data ? (
          <div className="h-48 animate-pulse rounded-2xl border border-line bg-surface/60" />
        ) : !data || data.items.length === 0 ? (
          <div className="rounded-2xl border border-line bg-paper p-8 text-center text-sm text-ink/65">
            Không có cảnh báo nào phù hợp bộ lọc hiện tại.
          </div>
        ) : (
          <div className="overflow-x-auto rounded-2xl border border-line bg-paper shadow-[0_10px_30px_-24px_rgb(20_33_61/0.22)]">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-line bg-surface/60 text-xs font-bold text-ink/65 uppercase">
                  <th className="px-4 py-3">Mức độ / Trạng thái</th>
                  <th className="px-4 py-3">Quy tắc &amp; Ngưỡng</th>
                  <th className="px-4 py-3">Phòng / Mã tham chiếu</th>
                  <th className="px-4 py-3">Lý do cảnh báo</th>
                  <th className="px-4 py-3">Cập nhật gần nhất</th>
                  <th className="px-4 py-3 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {data.items.map((alert) => (
                  <tr key={alert.id} className="hover:bg-surface/45">
                    <td className="px-4 py-3.5 align-top whitespace-nowrap">
                      <span
                        className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-bold ${SEVERITY_META[alert.severity].className}`}
                      >
                        {SEVERITY_META[alert.severity].label}
                      </span>
                      <div className="mt-1.5">
                        <span
                          className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-semibold ${STATUS_META[alert.status].className}`}
                        >
                          {STATUS_META[alert.status].label}
                        </span>
                      </div>
                    </td>
                    <td className="px-4 py-3.5 align-top">
                      <p className="text-xs font-bold text-ink">{alert.ruleName}</p>
                      <p className="mt-0.5 font-mono text-[11px] text-ink/55">{alert.ruleCode}</p>
                      <p className="mt-1 text-[11px] text-ink/70">{alert.thresholdDesc}</p>
                    </td>
                    <td className="px-4 py-3.5 align-top text-xs">
                      {alert.contractId && alert.roomLabel ? (
                        <Link
                          href={`/admin/hop-dong/${alert.contractId}`}
                          className="font-bold text-primary-strong hover:underline"
                        >
                          {alert.roomLabel}
                        </Link>
                      ) : (
                        <span className="text-ink/55">—</span>
                      )}
                      {alert.orderCode && (
                        <div className="mt-0.5 font-mono text-[11px] text-ink/70">Mã: {alert.orderCode}</div>
                      )}
                      <div className="mt-0.5 text-[11px] text-ink/55">{formatDateTime(alert.detectedAt)}</div>
                    </td>
                    <td className="max-w-md px-4 py-3.5 align-top text-xs leading-relaxed text-ink/85">
                      <p>{alert.reasonDetail}</p>
                      {alert.latestNote && (
                        <p className="mt-1.5 rounded-xl bg-surface px-2.5 py-1.5 text-[11px] text-ink/75">
                          <strong>Ghi chú xử lý:</strong> {alert.latestNote}
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-3.5 align-top text-xs text-ink/70 whitespace-nowrap">
                      <div>{alert.resolvedByLabel ?? `${alert.histories.length} bản ghi lịch sử`}</div>
                      <div className="text-[11px] text-ink/55">{formatDateTime(alert.updatedAt)}</div>
                    </td>
                    <td className="px-4 py-3.5 text-right align-top whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => openDetail(alert)}
                        className="cursor-pointer rounded-full border border-primary/40 bg-paper px-3 py-1.5 text-xs font-semibold text-primary-strong hover:bg-primary/10"
                      >
                        Chi tiết &amp; Xử lý
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Modal chi tiết cảnh báo & cập nhật trạng thái + lịch sử */}
      <dialog
        ref={dialogRef}
        aria-labelledby={dialogTitleId}
        onCancel={(e) => {
          e.preventDefault();
          if (!saving) setSelected(null);
        }}
        className="m-auto max-h-[90dvh] w-full max-w-2xl overflow-y-auto rounded-3xl border border-line bg-paper p-0 text-ink shadow-soft backdrop:bg-ink/45"
      >
        {selected && (
          <div className="space-y-5 p-6">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-bold ${SEVERITY_META[selected.severity].className}`}
                  >
                    {SEVERITY_META[selected.severity].label}
                  </span>
                  <span
                    className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-semibold ${STATUS_META[selected.status].className}`}
                  >
                    {STATUS_META[selected.status].label}
                  </span>
                </div>
                <h2 id={dialogTitleId} className="mt-2 text-lg font-bold text-ink">
                  {selected.ruleName}
                </h2>
                <p className="mt-0.5 text-xs text-ink/60">
                  Ngưỡng kích hoạt: {selected.thresholdDesc}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelected(null)}
                disabled={saving}
                aria-label="Đóng chi tiết cảnh báo"
                className="grid size-9 cursor-pointer place-items-center rounded-xl hover:bg-surface"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="space-y-2 rounded-2xl border border-line bg-surface/55 p-4 text-xs">
              <p className="font-bold text-ink">Lý do phát hiện theo quy tắc</p>
              <p className="leading-relaxed text-ink/85">{selected.reasonDetail}</p>
              {Object.keys(selected.evidence).length > 0 && (
                <pre className="mt-2 overflow-x-auto rounded-xl bg-white p-3 font-mono text-[11px] text-ink/80">
                  {JSON.stringify(selected.evidence, null, 2)}
                </pre>
              )}
              {selected.contractId && (
                <div className="pt-1">
                  <Link
                    href={`/admin/hop-dong/${selected.contractId}`}
                    className="font-semibold text-primary-strong hover:underline"
                  >
                    Mở hợp đồng liên quan ({selected.roomLabel ?? selected.contractId}) →
                  </Link>
                </div>
              )}
            </div>

            {/* Form cập nhật trạng thái xử lý */}
            <form onSubmit={submitStatusUpdate} className="space-y-3 rounded-2xl border border-line bg-white p-4">
              <h3 className="text-sm font-bold text-ink">Cập nhật trạng thái xử lý</h3>
              <label className="block text-xs font-semibold text-ink">
                Trạng thái mới
                <select
                  value={nextStatus}
                  onChange={(e) => setNextStatus(e.target.value as RiskAlertStatus)}
                  className="mt-1.5 w-full rounded-xl border border-line bg-paper px-3 py-2 text-sm text-ink"
                >
                  {(Object.keys(STATUS_META) as RiskAlertStatus[]).map((s) => (
                    <option key={s} value={s}>
                      {STATUS_META[s].label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-xs font-semibold text-ink">
                Lý do &amp; kết luận rà soát <span className="text-brick-ink">*</span>
                <textarea
                  required
                  minLength={5}
                  rows={3}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Ghi rõ kết quả đối chiếu biên lai, liên hệ các bên hoặc căn cứ đóng cảnh báo..."
                  className="mt-1.5 w-full rounded-xl border border-line bg-paper p-3 text-sm text-ink focus:border-primary focus:outline-none"
                />
              </label>
              {saveError && (
                <p role="alert" className="flex items-center gap-1.5 rounded-xl bg-brick/10 px-3 py-2 text-xs text-brick-ink">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  {saveError}
                </p>
              )}
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setSelected(null)}
                  disabled={saving}
                  className="cursor-pointer rounded-full border border-line px-4 py-2 text-xs font-semibold text-ink hover:bg-surface"
                >
                  Đóng
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="cursor-pointer rounded-full bg-primary-strong px-4 py-2 text-xs font-semibold text-white hover:bg-primary disabled:opacity-60"
                >
                  {saving ? "Đang lưu…" : "Lưu trạng thái & Lịch sử"}
                </button>
              </div>
            </form>

            {/* Lịch sử ai xử lý, khi nào, lý do */}
            <div className="space-y-2">
              <h3 className="flex items-center gap-1.5 text-sm font-bold text-ink">
                <History className="h-4 w-4 text-primary-strong" aria-hidden="true" />
                Lịch sử xử lý ({selected.histories.length})
              </h3>
              <ol className="space-y-2 border-l-2 border-line pl-4">
                {selected.histories.map((h) => (
                  <li key={h.id} className="rounded-xl border border-line bg-surface/40 p-3 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-ink">{h.actorLabel ?? "Hệ thống"}</span>
                      <time className="tabular text-[11px] text-ink/55">{formatDateTime(h.createdAt)}</time>
                    </div>
                    <p className="mt-1 font-mono text-[11px] text-primary-strong">
                      {h.fromStatus ? `${h.fromStatus} → ` : ""}
                      {h.toStatus}
                    </p>
                    <p className="mt-1 text-ink/80">{h.reason}</p>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        )}
      </dialog>
    </div>
  );
}
