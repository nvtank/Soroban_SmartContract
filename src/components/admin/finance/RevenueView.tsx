"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { BadgeDollarSign, Info, RefreshCw } from "lucide-react";
import type { AdminRevenueDto } from "@/domain/admin/dto";
import { adminApi, formatVnd } from "@/lib/admin/api-client";
import { AdminPageHeader } from "@/components/admin/shell/AdminPageHeader";
import { MockBadge } from "@/components/shared";
import { useAdminLiveSync } from "@/components/admin/shared/AdminLiveSyncProvider";
import { formatDateTime } from "@/components/admin/data/formatters";

const STATUS_BADGE: Record<string, { label: string; className: string }> = {
  COLLECTED: { label: "Đã thu", className: "border-primary/30 bg-primary/10 text-primary-strong" },
  RECEIVABLE: { label: "Phải thu", className: "border-amber/40 bg-amber/18 text-amber-ink" },
  WAIVED: { label: "Miễn phí", className: "border-line bg-surface text-ink/70" },
};

export function RevenueView() {
  const { syncVersion } = useAdminLiveSync();
  const [data, setData] = useState<AdminRevenueDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await adminApi.revenue({
        status: statusFilter || undefined,
        from: fromDate ? `${fromDate}T00:00:00.000Z` : undefined,
        to: toDate ? `${toDate}T23:59:59.999Z` : undefined,
      });
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể tải dữ liệu doanh thu phí.");
    } finally {
      setLoading(false);
    }
  }, [fromDate, statusFilter, toDate]);

  useEffect(() => {
    let active = true;
    adminApi
      .revenue({
        status: statusFilter || undefined,
        from: fromDate ? `${fromDate}T00:00:00.000Z` : undefined,
        to: toDate ? `${toDate}T23:59:59.999Z` : undefined,
      })
      .then((res) => {
        if (active) {
          setData(res);
          setError(null);
        }
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : "Không thể tải dữ liệu doanh thu phí.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [fromDate, statusFilter, toDate, syncVersion]);

  return (
    <div className="mx-auto w-full max-w-7xl space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <AdminPageHeader
        title="Doanh thu phí RentFlow"
        description="Chỉ ghi nhận phần phí dịch vụ nền tảng RentFlow thực sự được hưởng, tách rõ khoản đã thu và phải thu. Tuyệt đối không cộng tiền thuê hoặc tiền cọc bảo chứng vào doanh thu."
        badge={<MockBadge label="Số liệu phí mô phỏng" />}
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

      {/* Khối tách bạch dòng tiền hộ (tiền thuê/cọc) khỏi doanh thu */}
      <div
        data-admin-tour="revenue-separation"
        className="flex items-start gap-3 rounded-2xl border border-primary/25 bg-primary/8 px-4 py-3 text-xs leading-relaxed text-primary-strong"
      >
        <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <p>
          <strong>Nguyên tắc ghi nhận doanh thu:</strong> Tiền thuê nhà và tiền cọc bảo chứng là dòng tiền hộ/lưu ký
          thuộc quyền của Chủ nhà và Người thuê, <strong>không</strong> được cộng vào doanh thu RentFlow. Các mục phí
          giao dịch hoặc gói thuê bao chỉ hiển thị khi có bản ghi phát sinh thực tế trong sổ phí.
        </p>
      </div>

      {/* Bộ lọc thời gian & trạng thái */}
      <div className="flex flex-wrap items-end gap-3 rounded-2xl border border-line bg-paper p-4">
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
        <label className="text-xs font-semibold text-ink/75">
          Trạng thái thu
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="mt-1 block rounded-xl border border-line bg-surface/55 px-3 py-2 text-xs text-ink"
          >
            <option value="">Tất cả</option>
            <option value="COLLECTED">Đã thu</option>
            <option value="RECEIVABLE">Phải thu</option>
            <option value="WAIVED">Miễn phí</option>
          </select>
        </label>
        {(fromDate || toDate || statusFilter) && (
          <button
            type="button"
            onClick={() => {
              setFromDate("");
              setToDate("");
              setStatusFilter("");
            }}
            className="cursor-pointer rounded-full border border-line px-3.5 py-2 text-xs font-semibold text-ink hover:bg-surface"
          >
            Xóa lọc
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
          {/* Thẻ doanh thu & dòng tiền loại trừ */}
          <section
            data-admin-tour="revenue-summary"
            aria-label="Tổng hợp doanh thu phí"
            className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4"
          >
            <article className="rounded-3xl border border-primary/35 bg-primary/8 p-5">
              <div className="flex items-center justify-between">
                <p className="text-xs font-bold text-primary-strong uppercase">Phí đã thu (Doanh thu)</p>
                <BadgeDollarSign className="h-4 w-4 text-primary-strong" aria-hidden="true" />
              </div>
              <p className="tabular mt-2 text-2xl font-bold text-ink">{formatVnd(data.summary.collectedTotal)}</p>
              <p className="mt-1 text-xs text-ink/65">Chỉ tính phí RentFlow thực hưởng</p>
            </article>

            <article className="rounded-3xl border border-amber/40 bg-amber/12 p-5">
              <p className="text-xs font-bold text-amber-ink uppercase">Phí phải thu</p>
              <p className="tabular mt-2 text-2xl font-bold text-ink">{formatVnd(data.summary.receivableTotal)}</p>
              <p className="mt-1 text-xs text-ink/65">Chờ ghi nhận thu phí dịch vụ</p>
            </article>

            <article className="rounded-3xl border border-line bg-surface/65 p-5">
              <p className="text-xs font-bold text-ink/65 uppercase">Tiền cọc lưu ký (Loại trừ)</p>
              <p className="tabular mt-2 text-xl font-bold text-ink/75">
                {formatVnd(data.excludedPassThrough.depositHeld)}
              </p>
              <p className="mt-1 text-xs text-ink/60">
                KHÔNG cộng vào doanh thu ·{" "}
                <Link href="/admin/luu-ky" className="font-semibold text-primary-strong hover:underline">
                  Xem lưu ký
                </Link>
              </p>
            </article>

            <article className="rounded-3xl border border-line bg-surface/65 p-5">
              <p className="text-xs font-bold text-ink/65 uppercase">Tiền thuê thu hộ (Loại trừ)</p>
              <p className="tabular mt-2 text-xl font-bold text-ink/75">
                {formatVnd(data.excludedPassThrough.rentCollected)}
              </p>
              <p className="mt-1 text-xs text-ink/60">KHÔNG cộng vào doanh thu nền tảng</p>
            </article>
          </section>

          {/* Phân loại theo nguồn phí thực tế có dữ liệu */}
          {data.byType.length > 0 && (
            <section data-admin-tour="revenue-breakdown" aria-labelledby="revenue-type-heading" className="space-y-3">
              <h2 id="revenue-type-heading" className="text-base font-bold text-ink">
                Cơ cấu phí có phát sinh dữ liệu
              </h2>
              <div className="grid gap-3 sm:grid-cols-3">
                {data.byType.map((t) => (
                  <article key={t.feeType} className="rounded-2xl border border-line bg-paper p-4 text-xs">
                    <p className="font-bold text-ink">{t.label}</p>
                    <p className="mt-0.5 text-ink/55">{t.count} khoản ghi nhận</p>
                    <dl className="mt-3 grid grid-cols-2 gap-2 border-t border-line pt-2.5">
                      <div>
                        <dt className="text-ink/55">Đã thu</dt>
                        <dd className="tabular font-bold text-primary-strong">{formatVnd(t.collectedAmount)}</dd>
                      </div>
                      <div>
                        <dt className="text-ink/55">Phải thu</dt>
                        <dd className="tabular font-bold text-amber-ink">{formatVnd(t.receivableAmount)}</dd>
                      </div>
                    </dl>
                  </article>
                ))}
              </div>
            </section>
          )}

          {/* Bảng sổ phí chi tiết */}
          <section data-admin-tour="revenue-ledger" aria-labelledby="revenue-entries-heading" className="space-y-3">
            <h2 id="revenue-entries-heading" className="text-base font-bold text-ink">
              Sổ chi tiết phí nền tảng ({data.entries.length})
            </h2>

            {data.entries.length === 0 ? (
              <div className="rounded-2xl border border-line bg-paper p-8 text-center text-sm text-ink/65">
                Chưa có bản ghi doanh thu phí nền tảng trong khoảng lọc hiện tại.
              </div>
            ) : (
              <div className="overflow-x-auto rounded-2xl border border-line bg-paper shadow-[0_10px_30px_-24px_rgb(20_33_61/0.22)]">
                <table className="w-full border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-line bg-surface/60 text-xs font-bold text-ink/65 uppercase">
                      <th className="px-4 py-3">Khoản phí</th>
                      <th className="px-4 py-3">Hợp đồng liên quan</th>
                      <th className="px-4 py-3 text-right">Số tiền (VND mô phỏng)</th>
                      <th className="px-4 py-3">Trạng thái</th>
                      <th className="px-4 py-3">Phát sinh / Thu</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {data.entries.map((entry) => {
                      const badge = STATUS_BADGE[entry.status] ?? STATUS_BADGE.RECEIVABLE;
                      return (
                        <tr key={entry.id} className="hover:bg-surface/45">
                          <td className="px-4 py-3">
                            <p className="text-xs font-bold text-ink">{entry.label}</p>
                            {entry.note && <p className="mt-0.5 text-[11px] text-ink/60">{entry.note}</p>}
                          </td>
                          <td className="px-4 py-3 text-xs">
                            {entry.contractId && entry.roomLabel ? (
                              <Link
                                href={`/admin/hop-dong/${entry.contractId}`}
                                className="font-semibold text-primary-strong hover:underline"
                              >
                                {entry.roomLabel}
                              </Link>
                            ) : (
                              <span className="text-ink/50">—</span>
                            )}
                          </td>
                          <td className="tabular px-4 py-3 text-right text-xs font-bold text-ink whitespace-nowrap">
                            {formatVnd(entry.amount)}
                          </td>
                          <td className="px-4 py-3">
                            <span className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-semibold ${badge.className}`}>
                              {badge.label}
                            </span>
                          </td>
                          <td className="tabular px-4 py-3 text-xs text-ink/70 whitespace-nowrap">
                            <div>Phát sinh: {formatDateTime(entry.incurredAt)}</div>
                            {entry.collectedAt && (
                              <div className="text-[11px] text-primary-strong">
                                Thu: {formatDateTime(entry.collectedAt)}
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
