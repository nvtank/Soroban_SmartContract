"use client";

import { useCallback, useEffect, useState } from "react";
import { Download, FileBarChart2, RefreshCw } from "lucide-react";
import type { AdminReportsSummaryDto } from "@/domain/admin/dto";
import { adminApi, formatVnd } from "@/lib/admin/api-client";
import { AdminPageHeader } from "@/components/admin/shell/AdminPageHeader";
import { MockBadge } from "@/components/shared";
import { useAdminLiveSync } from "@/components/admin/shared/AdminLiveSyncProvider";

export function ReportsView() {
  const { syncVersion } = useAdminLiveSync();
  const [data, setData] = useState<AdminReportsSummaryDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(
        await adminApi.reports({
          from: fromDate || undefined,
          to: toDate || undefined,
        }),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể tải tổng hợp báo cáo.");
    } finally {
      setLoading(false);
    }
  }, [fromDate, toDate]);

  useEffect(() => {
    let active = true;
    adminApi
      .reports({
        from: fromDate || undefined,
        to: toDate || undefined,
      })
      .then((res) => {
        if (active) {
          setData(res);
          setError(null);
        }
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : "Không thể tải tổng hợp báo cáo.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [fromDate, toDate, syncVersion]);

  return (
    <div className="mx-auto w-full max-w-7xl space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <AdminPageHeader
        title="Báo cáo & Xuất CSV"
        description="Bộ lọc theo khoảng thời gian, số tổng đối chiếu trực tiếp từ dữ liệu nguồn và xuất CSV theo quyền quản trị (đã che PII và chống CSV formula injection)."
        badge={<MockBadge label="Số tiền mô phỏng · Có audit xuất file" />}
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

      {/* Bộ lọc thời gian */}
      <div
        data-admin-tour="reports-range"
        className="flex flex-wrap items-end gap-3 rounded-2xl border border-line bg-paper p-4"
      >
        <label className="text-xs font-semibold text-ink/75">
          Từ ngày
          <input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="mt-1 block rounded-xl border border-line bg-surface/55 px-3 py-2 text-xs text-ink"
          />
        </label>
        <label className="text-xs font-semibold text-ink/75">
          Đến ngày
          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="mt-1 block rounded-xl border border-line bg-surface/55 px-3 py-2 text-xs text-ink"
          />
        </label>
        {(fromDate || toDate) && (
          <button
            type="button"
            onClick={() => {
              setFromDate("");
              setToDate("");
            }}
            className="cursor-pointer rounded-full border border-line px-3.5 py-2 text-xs font-semibold text-ink hover:bg-surface"
          >
            Xóa khoảng ngày
          </button>
        )}
      </div>

      {error && (
        <div role="alert" className="rounded-2xl border border-brick/30 bg-brick/8 p-4 text-sm text-brick-ink">
          {error}
        </div>
      )}

      {data && (
        <>
          {/* Khối số tổng khớp dữ liệu nguồn */}
          <section
            data-admin-tour="reports-summary"
            aria-label="Số tổng khớp dữ liệu nguồn"
            className="grid grid-cols-2 gap-3 sm:grid-cols-4"
          >
            <div className="rounded-2xl border border-line bg-paper p-4">
              <p className="text-xs font-semibold text-ink/60">Người dùng / Phòng / Hợp đồng</p>
              <p className="tabular mt-1 text-lg font-bold text-ink">
                {data.totals.users} / {data.totals.properties} / {data.totals.contracts}
              </p>
            </div>
            <div className="rounded-2xl border border-line bg-paper p-4">
              <p className="text-xs font-semibold text-ink/60">Giao dịch ghi nhận (mô phỏng)</p>
              <p className="tabular mt-1 text-lg font-bold text-ink">
                {formatVnd(data.totals.paymentsFundedAmount)}
              </p>
              <p className="text-[11px] text-ink/55">{data.totals.paymentsCount} giao dịch</p>
            </div>
            <div className="rounded-2xl border border-line bg-paper p-4">
              <p className="text-xs font-semibold text-ink/60">Lưu ký cọc / Doanh thu phí đã thu</p>
              <p className="tabular mt-1 text-sm font-bold text-ink">
                Cọc: {formatVnd(data.totals.escrowHeldAmount)}
              </p>
              <p className="tabular text-xs font-bold text-primary-strong">
                Phí: {formatVnd(data.totals.revenueCollected)}
              </p>
            </div>
            <div className="rounded-2xl border border-line bg-paper p-4">
              <p className="text-xs font-semibold text-ink/60">Sai lệch đối soát / Cảnh báo mở</p>
              <p className="tabular mt-1 text-lg font-bold text-brick-ink">
                {data.totals.reconciliationDiscrepancies} / {data.totals.riskOpenAlerts}
              </p>
            </div>
          </section>

          {/* 8 bộ báo cáo CSV */}
          <section
            data-admin-tour="reports-export"
            aria-labelledby="csv-datasets-heading"
            className="space-y-3"
          >
            <h2 id="csv-datasets-heading" className="text-base font-bold text-ink">
              Xuất dữ liệu CSV theo phân hệ (8 tập dữ liệu)
            </h2>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {data.datasets.map((ds) => (
                <article
                  key={ds.key}
                  className="flex flex-col justify-between rounded-3xl border border-line bg-paper p-5 shadow-[0_10px_30px_-24px_rgb(20_33_61/0.22)]"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <FileBarChart2 className="h-5 w-5 text-primary-strong" aria-hidden="true" />
                      <span className="tabular rounded-full bg-surface px-2.5 py-0.5 text-[11px] font-bold text-ink/75">
                        {ds.rowCount} dòng
                      </span>
                    </div>
                    <h3 className="mt-3 text-sm font-bold text-ink">{ds.label}</h3>
                    <p className="mt-1 text-xs leading-relaxed text-ink/65">{ds.description}</p>
                    <p className="tabular mt-2.5 text-xs font-bold text-primary-strong">{ds.headlineMetric}</p>
                  </div>
                  <div className="mt-4 pt-3 border-t border-line">
                    <a
                      href={adminApi.reportExportUrl(ds.key, {
                        from: fromDate || undefined,
                        to: toDate || undefined,
                      })}
                      download
                      className="inline-flex w-full items-center justify-center gap-1.5 rounded-full bg-primary-strong px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-primary"
                    >
                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                      Xuất CSV
                    </a>
                  </div>
                </article>
              ))}
            </div>
          </section>
        </>
      )}
    </div>
  );
}
