"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, Eye, Landmark, RefreshCw, ShieldCheck } from "lucide-react";
import type { AdminEscrowOverviewDto } from "@/domain/admin/dto";
import { adminApi, formatVnd } from "@/lib/admin/api-client";
import { AdminPageHeader } from "@/components/admin/shell/AdminPageHeader";
import { AdminStatusPill } from "@/components/admin/table";
import { MockBadge } from "@/components/shared";
import { useAdminLiveSync } from "@/components/admin/shared/AdminLiveSyncProvider";
import { formatDateTime } from "@/components/admin/data/formatters";

const RECON_LABELS: Record<string, { label: string; className: string }> = {
  MATCHED: { label: "Đã khớp", className: "bg-primary/10 text-primary-strong" },
  AMOUNT_MISMATCH: { label: "Sai tiền", className: "bg-brick/10 text-brick-ink" },
  MISSING_IN_RENTFLOW: { label: "Thiếu ở RentFlow", className: "bg-amber/20 text-amber-ink" },
  MISSING_IN_BANK: { label: "Thiếu ở sao kê NH", className: "bg-amber/20 text-amber-ink" },
  DUPLICATE: { label: "Trùng", className: "bg-brick/15 text-brick-ink" },
  AMBIGUOUS: { label: "Mơ hồ", className: "bg-surface text-ink" },
  UNCHECKED: { label: "Chưa đối soát", className: "bg-surface text-ink/65" },
};

export function EscrowTrackingView() {
  const { syncVersion } = useAdminLiveSync();
  const [data, setData] = useState<AdminEscrowOverviewDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<"contracts" | "movements">("contracts");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await adminApi.escrow());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể tải dữ liệu tiền lưu ký.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    adminApi
      .escrow()
      .then((res) => {
        if (active) {
          setData(res);
          setError(null);
        }
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : "Không thể tải dữ liệu tiền lưu ký.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [syncVersion]);

  const b = data?.balances;

  return (
    <div className="mx-auto w-full max-w-7xl space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <AdminPageHeader
        title="Theo dõi tiền lưu ký (mô phỏng)"
        description="Phân biệt rõ số dư theo sao kê ngân hàng mô phỏng, số RentFlow ghi nhận và khoản chưa đối soát. Drill-down từ số tổng xuống từng hợp đồng, giao dịch và biên lai."
        badge={<MockBadge label="Lưu ký mô phỏng · Chỉ xem" />}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/admin/doi-soat"
              className="inline-flex items-center gap-1.5 rounded-full border border-primary/35 bg-primary/8 px-3.5 py-2 text-xs font-semibold text-primary-strong hover:bg-primary/15"
            >
              Mở đối soát ngân hàng
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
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

      {/* Khẳng định chỉ xem & trung thực mô phỏng */}
      <div
        data-admin-tour="escrow-notice"
        className="flex items-start gap-3 rounded-2xl border border-amber/35 bg-amber/12 px-4 py-3 text-xs leading-relaxed text-amber-ink"
      >
        <Eye className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <p>
          <strong>Chế độ chỉ theo dõi (Read-Only):</strong> Quản trị viên không có chức năng tự chuyển, rút hay giải
          ngân tiền lưu ký. Tiền cọc chỉ được tất toán khi hai bên Chủ nhà và Người thuê cùng xác nhận đúng luật hợp
          đồng. Ngân hàng/VietQR là <strong>mô phỏng</strong>; payOS là cổng tạo mã thanh toán,{" "}
          <strong>không</strong> phải tài khoản escrow.
        </p>
      </div>

      {error && (
        <div role="alert" className="rounded-2xl border border-brick/30 bg-brick/8 p-4 text-sm text-brick-ink">
          {error}
        </div>
      )}

      {loading && !data ? (
        <div className="grid gap-4 sm:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-28 animate-pulse rounded-3xl border border-line bg-surface/60" />
          ))}
        </div>
      ) : null}

      {b && (
        <>
          {/* 3 cột đối chiếu số dư trọng tâm */}
          <section
            data-admin-tour="escrow-three-way"
            aria-label="Đối chiếu 3 nguồn số dư lưu ký"
            className="grid gap-4 lg:grid-cols-3"
          >
            <article className="rounded-3xl border border-primary/35 bg-primary/8 p-5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-bold tracking-wide text-primary-strong uppercase">
                  1. Số dư theo sao kê mô phỏng
                </p>
                <Landmark className="h-4 w-4 text-primary-strong" aria-hidden="true" />
              </div>
              <p className="tabular mt-2 text-2xl font-bold text-ink">{formatVnd(b.bankStatementBalance)}</p>
              <p className="mt-1.5 text-xs text-ink/70">
                {data.latestStatement
                  ? `${data.latestStatement.fileName} · nhập ${formatDateTime(data.latestStatement.importedAt)}`
                  : "Chưa nhập tệp sao kê ngân hàng mô phỏng nào."}
              </p>
            </article>

            <article className="rounded-3xl border border-line bg-paper p-5 shadow-[0_10px_30px_-24px_rgb(20_33_61/0.22)]">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-bold tracking-wide text-ink/70 uppercase">
                  2. Số RentFlow ghi nhận
                </p>
                <ShieldCheck className="h-4 w-4 text-primary-strong" aria-hidden="true" />
              </div>
              <p className="tabular mt-2 text-2xl font-bold text-ink">{formatVnd(b.rentflowRecordedBalance)}</p>
              <p className="mt-1.5 text-xs text-ink/65">
                Cọc đang bảo chứng {formatVnd(b.depositHeld)} + tiền nộp thừa {formatVnd(b.overpaidSurplus)}
              </p>
            </article>

            <article
              className={`rounded-3xl border p-5 ${
                b.unreconciledAmount !== "0" || b.balanceVariance !== "0"
                  ? "border-brick/35 bg-brick/6"
                  : "border-line bg-paper"
              }`}
            >
              <p className="text-xs font-bold tracking-wide text-brick-ink uppercase">
                3. Khoản chưa đối soát &amp; Chênh lệch
              </p>
              <p className="tabular mt-2 text-2xl font-bold text-brick-ink">{formatVnd(b.unreconciledAmount)}</p>
              <p className="mt-1.5 text-xs text-ink/75">
                Chênh sao kê vs RentFlow:{" "}
                <strong className="tabular">{formatVnd(b.balanceVariance)}</strong> ·{" "}
                <Link href="/admin/doi-soat?resolutionStatus=PENDING" className="font-semibold text-primary-strong hover:underline">
                  Rà soát ngay →
                </Link>
              </p>
            </article>
          </section>

          {/* Chỉ số chi tiết dòng tiền lưu ký */}
          <section
            data-admin-tour="escrow-breakdown"
            aria-label="Chi tiết dòng tiền lưu ký"
            className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6"
          >
            <div className="rounded-2xl border border-line bg-paper p-4">
              <p className="text-xs font-semibold text-ink/60">Tiền cọc đang giữ</p>
              <p className="tabular mt-1 text-lg font-bold text-ink">{formatVnd(b.depositHeld)}</p>
              <p className="mt-0.5 text-[11px] text-ink/55">
                Tranh chấp: {formatVnd(b.depositPendingDispute)}
              </p>
            </div>
            <div className="rounded-2xl border border-line bg-paper p-4">
              <p className="text-xs font-semibold text-ink/60">Tiền thuê đi qua</p>
              <p className="tabular mt-1 text-lg font-bold text-ink">{formatVnd(b.rentPassThrough)}</p>
              <p className="mt-0.5 text-[11px] text-ink/55">Không tính vào doanh thu</p>
            </div>
            <div className="rounded-2xl border border-line bg-paper p-4">
              <p className="text-xs font-semibold text-ink/60">Tổng tiền vào (mô phỏng)</p>
              <p className="tabular mt-1 text-lg font-bold text-primary-strong">{formatVnd(b.totalInflow)}</p>
            </div>
            <div className="rounded-2xl border border-line bg-paper p-4">
              <p className="text-xs font-semibold text-ink/60">Tổng tiền ra (mô phỏng)</p>
              <p className="tabular mt-1 text-lg font-bold text-ink">{formatVnd(b.totalOutflow)}</p>
            </div>
            <div className="rounded-2xl border border-line bg-paper p-4">
              <p className="text-xs font-semibold text-ink/60">Khoản đang chờ</p>
              <p className="tabular mt-1 text-lg font-bold text-amber-ink">{formatVnd(b.pendingInflow)}</p>
              <p className="mt-0.5 text-[11px] text-ink/55">
                Chờ hoàn cọc: {formatVnd(b.depositPendingRefund)}
              </p>
            </div>
            <div className="rounded-2xl border border-line bg-paper p-4">
              <p className="text-xs font-semibold text-ink/60">Nghĩa vụ hoàn trả</p>
              <p className="tabular mt-1 text-lg font-bold text-brick-ink">{formatVnd(b.refundObligation)}</p>
              <p className="mt-0.5 text-[11px] text-ink/55">Cọc giữ + nộp thừa</p>
            </div>
          </section>

          {/* Chuyển tab drill-down */}
          <div data-admin-tour="escrow-drilldown" className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setTab("contracts")}
              className={`cursor-pointer rounded-full px-4 py-2 text-xs font-semibold transition-colors ${
                tab === "contracts"
                  ? "bg-primary-strong text-white"
                  : "border border-line bg-paper text-ink hover:bg-surface"
              }`}
            >
              Drill-down theo hợp đồng ({data.contracts.length})
            </button>
            <button
              type="button"
              onClick={() => setTab("movements")}
              className={`cursor-pointer rounded-full px-4 py-2 text-xs font-semibold transition-colors ${
                tab === "movements"
                  ? "bg-primary-strong text-white"
                  : "border border-line bg-paper text-ink hover:bg-surface"
              }`}
            >
              Drill-down theo giao dịch &amp; biên lai ({data.movements.length})
            </button>
          </div>

          {tab === "contracts" ? (
            <div className="overflow-x-auto rounded-2xl border border-line bg-paper shadow-[0_10px_30px_-24px_rgb(20_33_61/0.22)]">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-line bg-surface/60 text-xs font-bold text-ink/65 uppercase">
                    <th className="px-4 py-3">Phòng / Hợp đồng</th>
                    <th className="px-4 py-3">Trạng thái cọc</th>
                    <th className="px-4 py-3 text-right">Cọc đang giữ</th>
                    <th className="px-4 py-3 text-right">Tiền thuê thu qua</th>
                    <th className="px-4 py-3 text-right">Đang chờ</th>
                    <th className="px-4 py-3 text-right">Nghĩa vụ hoàn trả</th>
                    <th className="px-4 py-3 text-center">Chưa đối soát</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {data.contracts.map((c) => (
                    <tr key={c.contractId} className="hover:bg-surface/45">
                      <td className="px-4 py-3">
                        <Link
                          href={`/admin/hop-dong/${c.contractId}`}
                          className="font-bold text-ink hover:text-primary-strong hover:underline"
                        >
                          {c.roomLabel}
                        </Link>
                        <div className="text-xs text-ink/60">
                          {c.landlordId ? (
                            <Link href={`/admin/nguoi-dung/${c.landlordId}`} className="hover:text-primary-strong hover:underline">
                              {c.landlordLabel}
                            </Link>
                          ) : (
                            c.landlordLabel
                          )}{" "}
                          ·{" "}
                          {c.tenantId && c.tenantLabel ? (
                            <Link href={`/admin/nguoi-dung/${c.tenantId}`} className="hover:text-primary-strong hover:underline">
                              {c.tenantLabel}
                            </Link>
                          ) : (
                            c.tenantLabel ?? "Chưa xác nhận"
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <AdminStatusPill kind="deposit" status={c.depositStatus} />
                      </td>
                      <td className="tabular px-4 py-3 text-right text-xs font-bold whitespace-nowrap">
                        {formatVnd(c.depositHeld)}
                      </td>
                      <td className="tabular px-4 py-3 text-right text-xs font-semibold whitespace-nowrap">
                        {formatVnd(c.rentCollected)}
                      </td>
                      <td className="tabular px-4 py-3 text-right text-xs text-amber-ink whitespace-nowrap">
                        {formatVnd(c.pendingAmount)}
                      </td>
                      <td className="tabular px-4 py-3 text-right text-xs font-bold text-brick-ink whitespace-nowrap">
                        {formatVnd(c.refundObligation)}
                      </td>
                      <td className="px-4 py-3 text-center">
                        {c.unreconciledCount > 0 ? (
                          <Link
                            href="/admin/doi-soat?resolutionStatus=PENDING"
                            className="inline-flex rounded-full bg-brick/12 px-2.5 py-0.5 text-xs font-bold text-brick-ink hover:underline"
                          >
                            {c.unreconciledCount} mục
                          </Link>
                        ) : (
                          <span className="text-xs text-ink/50">0</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="overflow-x-auto rounded-2xl border border-line bg-paper shadow-[0_10px_30px_-24px_rgb(20_33_61/0.22)]">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-line bg-surface/60 text-xs font-bold text-ink/65 uppercase">
                    <th className="px-4 py-3">Biên lai / Mã tham chiếu</th>
                    <th className="px-4 py-3">Phòng / Hợp đồng</th>
                    <th className="px-4 py-3">Loại</th>
                    <th className="px-4 py-3 text-right">Dự kiến</th>
                    <th className="px-4 py-3 text-right">Thực trả (mô phỏng)</th>
                    <th className="px-4 py-3">Trạng thái</th>
                    <th className="px-4 py-3">Đối soát</th>
                    <th className="px-4 py-3">Thời điểm</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {data.movements.map((m) => {
                    const recon = RECON_LABELS[m.reconciliationStatus] ?? RECON_LABELS.UNCHECKED;
                    return (
                      <tr key={m.paymentId} className="hover:bg-surface/45">
                        <td className="px-4 py-3 font-mono text-xs font-semibold text-ink">{m.orderCode}</td>
                        <td className="px-4 py-3">
                          <Link
                            href={`/admin/hop-dong/${m.contractId}`}
                            className="text-xs font-bold text-primary-strong hover:underline"
                          >
                            {m.roomLabel}
                          </Link>
                        </td>
                        <td className="px-4 py-3">
                          <AdminStatusPill kind="paymentKind" value={m.kind} />
                        </td>
                        <td className="tabular px-4 py-3 text-right text-xs whitespace-nowrap">
                          {formatVnd(m.expectedAmount)}
                        </td>
                        <td className="tabular px-4 py-3 text-right text-xs font-bold whitespace-nowrap">
                          {formatVnd(m.paidAmount)}
                        </td>
                        <td className="px-4 py-3">
                          <AdminStatusPill kind="payment" status={m.status} />
                        </td>
                        <td className="px-4 py-3">
                          <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${recon.className}`}>
                            {recon.label}
                          </span>
                        </td>
                        <td className="tabular px-4 py-3 text-xs text-ink/65 whitespace-nowrap">
                          {formatDateTime(m.occurredAt)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
}
