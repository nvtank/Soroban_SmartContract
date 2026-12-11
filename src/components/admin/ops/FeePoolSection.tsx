"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, ExternalLink, Fuel, RefreshCw } from "lucide-react";
import type { AdminFeePoolDto, FeePoolSourceOrigin } from "@/domain/admin/dto";
import { adminApi } from "@/lib/admin/api-client";
import { formatDateTime, truncateMiddle } from "@/components/admin/data/formatters";
import { cardClass } from "./ops-ui";

const SOURCE_LABELS: Record<FeePoolSourceOrigin, { label: string; className: string }> = {
  TESTNET_VERIFIED: {
    label: "Testnet đã xác minh",
    className: "border-primary/35 bg-primary/10 text-primary-strong",
  },
  TESTNET_RPC_LIVE: {
    label: "Stellar RPC trực tiếp",
    className: "border-primary/35 bg-primary/10 text-primary-strong",
  },
  DEMO_FIXTURE: {
    label: "Fixture ghi rõ nguồn",
    className: "border-dashed border-amber-ink/40 bg-amber/15 text-amber-ink",
  },
};

export function FeePoolSection() {
  const [data, setData] = useState<AdminFeePoolDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await adminApi.feePool());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể tải thông tin Fee Pool XLM.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    adminApi
      .feePool()
      .then((res) => {
        if (active) {
          setData(res);
          setError(null);
        }
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : "Không thể tải thông tin Fee Pool XLM.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <section
      id="fee-pool"
      aria-labelledby="fee-pool-heading"
      className={`${cardClass} space-y-5 p-4 sm:p-6`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Fuel className="h-5 w-5 text-primary-strong" aria-hidden="true" />
            <h2 id="fee-pool-heading" className="text-lg font-bold text-ink">
              Fee Pool XLM (Stellar Testnet · CAP-15 Fee-Bump)
            </h2>
          </div>
          <p className="mt-1 text-xs leading-relaxed text-ink/70">
            Quỹ XLM nền tảng trả phí giao dịch Soroban thay cho người dùng. Phân tách rõ bằng chứng{" "}
            <strong>Stellar Testnet thật đã xác minh</strong> và mục <strong>fixture ghi rõ nguồn</strong> (không
            dựng hash giả).
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-line bg-paper px-3.5 py-2 text-xs font-semibold text-ink hover:bg-surface disabled:opacity-60"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} aria-hidden="true" />
          Làm mới quỹ phí
        </button>
      </div>

      {error && (
        <p role="alert" className="rounded-xl bg-brick/10 px-4 py-3 text-xs text-brick-ink">
          {error}
        </p>
      )}

      {data && (
        <>
          {data.lowBalance && (
            <div
              role="status"
              className="flex items-start gap-2.5 rounded-2xl border border-amber/40 bg-amber/15 px-4 py-3 text-xs font-semibold text-amber-ink"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <p>
                Cảnh báo số dư thấp: Số dư ví Fee Pool (nền tảng hoặc oracle) dưới ngưỡng {data.minThresholdXlm} XLM
                Testnet hoặc chưa thể đọc trực tiếp từ RPC. Cần kiểm tra trước khi chạy tải lớn.
              </p>
            </div>
          )}

          <div data-admin-tour="feepool-summary" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="rounded-2xl border border-line bg-paper p-4">
              <p className="text-xs font-semibold text-ink/60">Số dư ví nền tảng</p>
              <p className="tabular mt-1 text-xl font-bold text-ink">
                {data.platformBalanceXlm !== null ? `${data.platformBalanceXlm.toLocaleString("vi-VN")} XLM` : "Chưa đọc RPC"}
              </p>
              <p className="mt-0.5 text-[11px] text-ink/55">Ngưỡng cảnh báo: &lt; {data.minThresholdXlm} XLM</p>
            </div>
            <div className="rounded-2xl border border-line bg-paper p-4">
              <p className="text-xs font-semibold text-ink/60">Tổng phí đã dùng</p>
              <p className="tabular mt-1 text-xl font-bold text-primary-strong">{data.totals.totalSpentXlm} XLM</p>
              <p className="tabular mt-0.5 text-[11px] text-ink/55">{data.totals.totalSpentStroops} stroops</p>
            </div>
            <div className="rounded-2xl border border-line bg-paper p-4">
              <p className="text-xs font-semibold text-ink/60">Lịch sử nạp quỹ (ghi nhận)</p>
              <p className="tabular mt-1 text-xl font-bold text-ink">{data.totals.totalTopUpXlm} XLM</p>
              <p className="mt-0.5 text-[11px] text-ink/55">
                {data.totals.verifiedTxCount} GD Testnet · {data.totals.fixtureCount} fixture
              </p>
            </div>
            <div className="rounded-2xl border border-line bg-paper p-4">
              <p className="text-xs font-semibold text-ink/60">Contract ID (Testnet)</p>
              {data.contractId && data.contractExplorerUrl ? (
                <a
                  href={data.contractExplorerUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-1 inline-flex items-center gap-1 font-mono text-xs font-bold text-primary-strong hover:underline"
                >
                  {truncateMiddle(data.contractId, 8, 6)}
                  <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                </a>
              ) : (
                <p className="mt-1 text-xs text-ink/55">Chưa cấu hình</p>
              )}
              <p className="mt-1 text-[11px] text-ink/55">
                {data.rpcOk ? `RPC OK · Ledger #${data.latestLedger}` : "Đang hiển thị từ dữ liệu cục bộ"}
              </p>
            </div>
          </div>

          {/* Bảng lịch sử nạp & chi phí giao dịch XLM */}
          <div data-admin-tour="feepool-table" className="overflow-x-auto rounded-2xl border border-line bg-paper">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-line bg-surface/65 font-bold text-ink/70 uppercase">
                  <th className="px-3.5 py-2.5">Loại / Hành động</th>
                  <th className="px-3.5 py-2.5">Tx Hash (Testnet)</th>
                  <th className="px-3.5 py-2.5">Contract ID</th>
                  <th className="px-3.5 py-2.5">Thời gian</th>
                  <th className="px-3.5 py-2.5">Trạng thái</th>
                  <th className="px-3.5 py-2.5 text-right">Phí / Số XLM</th>
                  <th className="px-3.5 py-2.5">Fee Source &amp; Nguồn</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {data.history.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-6 text-center text-ink/60">
                      Chưa có lịch sử Fee Pool XLM.
                    </td>
                  </tr>
                ) : (
                  data.history.map((row) => {
                    const src = SOURCE_LABELS[row.sourceOrigin];
                    return (
                      <tr key={row.id} className="hover:bg-surface/40">
                        <td className="px-3.5 py-2.5">
                          <span
                            className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              row.entryType === "TOP_UP"
                                ? "bg-primary/12 text-primary-strong"
                                : "bg-surface text-ink/80"
                            }`}
                          >
                            {row.entryType === "TOP_UP" ? "Nạp quỹ" : "Chi phí TX"}
                          </span>
                          <div className="mt-1 font-mono font-semibold text-ink">{row.action || "—"}</div>
                          {row.roomLabel && <div className="text-[11px] text-ink/60">{row.roomLabel}</div>}
                        </td>
                        <td className="px-3.5 py-2.5 font-mono">
                          {row.txHash && row.explorerUrl ? (
                            <a
                              href={row.explorerUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 font-semibold text-primary-strong hover:underline"
                              title={row.txHash}
                            >
                              {truncateMiddle(row.txHash, 7, 5)}
                              <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                            </a>
                          ) : (
                            <span className="text-ink/50">Không có hash thật</span>
                          )}
                        </td>
                        <td className="px-3.5 py-2.5 font-mono text-ink/75">
                          {row.contractId ? truncateMiddle(row.contractId, 6, 5) : "—"}
                        </td>
                        <td className="tabular px-3.5 py-2.5 text-ink/70 whitespace-nowrap">
                          {formatDateTime(row.occurredAt)}
                        </td>
                        <td className="px-3.5 py-2.5 whitespace-nowrap">
                          <span
                            className={`rounded-full px-2 py-0.5 font-semibold ${
                              row.txStatus === "CONFIRMED" || row.txStatus === "RECORDED"
                                ? "bg-primary/10 text-primary-strong"
                                : "bg-brick/10 text-brick-ink"
                            }`}
                          >
                            {row.txStatus}
                          </span>
                        </td>
                        <td className="tabular px-3.5 py-2.5 text-right font-bold whitespace-nowrap">
                          {row.entryType === "TOP_UP" ? "+" : "-"}
                          {row.amountXlm} XLM
                        </td>
                        <td className="px-3.5 py-2.5">
                          <div className="font-medium text-ink/85">{row.feeSource}</div>
                          <span className={`mt-1 inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold ${src.className}`}>
                            {src.label}
                          </span>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
