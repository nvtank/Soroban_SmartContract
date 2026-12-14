"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import type { AdminPaymentRow, AdminRefundSummaryRow, Page } from "@/domain/admin/dto";
import { PAYMENT_STATUSES, PAYMENT_STATUS_LABELS } from "@/domain/states";
import { adminApi, formatVnd } from "@/lib/admin/api-client";
import { MockBadge } from "@/components/shared";
import {
  AdminStatusPill,
  DataTable,
  DataTableFilterBar,
  DataTablePagination,
  useAdminListQuery,
  type ColumnDef,
  type FilterOption,
} from "@/components/admin/table";
import { AdminPageHeader } from "@/components/admin/shell/AdminPageHeader";
import { useAdminLiveSync } from "@/components/admin/shared/AdminLiveSyncProvider";
import { formatDateTime, sortRows } from "./formatters";

const STATUS_OPTIONS: FilterOption[] = [
  { value: "", label: "Tất cả trạng thái" },
  ...PAYMENT_STATUSES.map((s) => ({ value: s, label: PAYMENT_STATUS_LABELS[s] })),
];

export function PaymentsListView() {
  const { syncVersion } = useAdminLiveSync();
  const { query, sortState, setSearch, setStatus, setPage, toggleSort } = useAdminListQuery(20);
  const [kindTab, setKindTab] = useState<"ALL" | "DEPOSIT" | "RENT" | "REFUND">("ALL");
  const [retryTick, setRetryTick] = useState(0);
  const effectiveQuery = useMemo(
    () => ({
      ...query,
      ...(kindTab === "DEPOSIT" || kindTab === "RENT" ? { kind: kindTab } : {}),
    }),
    [kindTab, query],
  );
  const requestKey = `${effectiveQuery.page}|${effectiveQuery.pageSize}|${effectiveQuery.q ?? ""}|${effectiveQuery.status ?? ""}|${effectiveQuery.sort ?? ""}|${effectiveQuery.kind ?? ""}|${retryTick}`;
  const [state, setState] = useState<{
    key: string;
    data: Page<AdminPaymentRow> | null;
    error: string | null;
  }>({ key: "", data: null, error: null });

  const [refundState, setRefundState] = useState<{
    loaded: boolean;
    items: AdminRefundSummaryRow[];
  }>({ loaded: false, items: [] });

  const load = useCallback(() => {
    setRetryTick((n) => n + 1);
  }, []);

  useEffect(() => {
    if (kindTab === "REFUND") return;
    let active = true;
    adminApi
      .payments(effectiveQuery)
      .then((res) => {
        if (active) setState({ key: requestKey, data: res, error: null });
      })
      .catch((err) => {
        if (active) {
          setState({
            key: requestKey,
            data: null,
            error: err instanceof Error ? err.message : "Không thể tải danh sách thanh toán.",
          });
        }
      });
    return () => {
      active = false;
    };
  }, [effectiveQuery, kindTab, requestKey, syncVersion]);

  useEffect(() => {
    if (kindTab !== "REFUND") return;
    let active = true;
    adminApi
      .refunds()
      .then((res) => {
        if (active) setRefundState({ loaded: true, items: res });
      })
      .catch(() => {
        if (active) setRefundState({ loaded: true, items: [] });
      });
    return () => {
      active = false;
    };
  }, [kindTab, syncVersion]);

  const refunds = refundState.items;
  const refundLoading = kindTab === "REFUND" && !refundState.loaded;

  const loading = state.key !== requestKey;
  const data = state.data;
  const error = loading ? null : state.error;

  const rows = useMemo(() => {
    const items = data?.items ?? [];
    return sortRows(items, sortState, {
      expectedAmount: (r) => Number(r.expectedAmount),
      paidAmount: (r) => Number(r.paidAmount),
      createdAt: (r) => r.settledAt ?? r.createdAt,
    });
  }, [data?.items, sortState]);

  const columns = useMemo<ColumnDef<AdminPaymentRow>[]>(
    () => [
      {
        key: "roomLabel",
        header: "Phòng",
        isMobileTitle: true,
        cell: (row) => (
          <div>
            <Link
              href={`/admin/hop-dong/${row.contractId}`}
              className="font-bold text-ink transition-colors hover:text-primary-strong hover:underline"
            >
              {row.roomLabel}
            </Link>
            {row.orderCode && (
              <div className="font-mono text-[11px] text-ink/55">Mã: {row.orderCode}</div>
            )}
          </div>
        ),
      },
      {
        key: "kind",
        header: "Loại",
        cell: (row) => <AdminStatusPill kind="paymentKind" value={row.kind} />,
      },
      {
        key: "periodNo",
        header: "Kỳ",
        align: "center",
        cell: (row) => (
          <span className="tabular text-xs font-medium text-ink/75">
            {row.periodNo !== null ? `Kỳ ${row.periodNo}` : "—"}
          </span>
        ),
      },
      {
        key: "expectedAmount",
        header: "Dự kiến (mô phỏng)",
        sortable: true,
        align: "right",
        cell: (row) => (
          <div>
            <span className="tabular text-xs font-semibold text-ink whitespace-nowrap">
              {formatVnd(row.expectedAmount)}
            </span>
            {row.businessAmount && row.businessAmount !== row.expectedAmount && (
              <div className="tabular text-[11px] text-ink/55 whitespace-nowrap">
                HĐ: {formatVnd(row.businessAmount)}
              </div>
            )}
          </div>
        ),
      },
      {
        key: "paidAmount",
        header: "Đã trả (mô phỏng)",
        sortable: true,
        align: "right",
        cell: (row) => (
          <span className="tabular text-xs font-semibold text-ink whitespace-nowrap">
            {formatVnd(row.paidAmount)}
          </span>
        ),
      },
      {
        key: "status",
        header: "Trạng thái",
        cell: (row) => <AdminStatusPill kind="payment" status={row.status} />,
      },
      {
        key: "provider",
        header: "Nguồn",
        cell: (row) => (
          <AdminStatusPill kind="provider" isSimulated={row.isSimulated} provider={row.provider} />
        ),
      },
      {
        key: "createdAt",
        header: "Thời điểm",
        sortable: true,
        cell: (row) => (
          <span className="tabular text-xs text-ink/70 whitespace-nowrap">
            {formatDateTime(row.settledAt ?? row.createdAt)}
          </span>
        ),
      },
    ],
    [],
  );

  const animationKey = `${effectiveQuery.page}-${effectiveQuery.q ?? ""}-${effectiveQuery.status ?? ""}-${effectiveQuery.sort ?? ""}-${effectiveQuery.kind ?? ""}`;

  return (
    <div className="mx-auto w-full max-w-7xl space-y-5 px-4 py-6 sm:px-6 lg:px-8">
      <AdminPageHeader
        title="Thanh toán (mô phỏng)"
        description="Theo dõi giao dịch tiền thuê, tiền cọc, hoàn tiền, mã tham chiếu và lịch sử sự kiện. Số tiền là dữ liệu mô phỏng; payOS chỉ là cổng tạo mã thanh toán, không phải tài khoản escrow."
        badge={<MockBadge label="Tiền mô phỏng" />}
        actions={
          <Link
            href="/admin/on-chain#fee-pool"
            className="inline-flex items-center gap-1.5 rounded-full border border-primary/35 bg-primary/8 px-3.5 py-2 text-xs font-semibold text-primary-strong hover:bg-primary/15"
          >
            Quỹ phí mạng lưới &amp; On-chain
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        }
      />

      {/* Lọc nhanh theo nhóm giao dịch: Tất cả / Tiền cọc / Tiền thuê / Hoàn tiền */}
      <div data-admin-tour="payments-tabs" className="flex flex-wrap gap-2">
        {(
          [
            { key: "ALL", label: "Tất cả thanh toán" },
            { key: "DEPOSIT", label: "Tiền cọc" },
            { key: "RENT", label: "Tiền thuê" },
            { key: "REFUND", label: "Hoàn cọc & Khấu trừ" },
          ] as const
        ).map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={() => setKindTab(item.key)}
            className={`cursor-pointer rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors ${
              kindTab === item.key
                ? "bg-primary-strong text-white"
                : "border border-line bg-paper text-ink hover:bg-surface"
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {kindTab !== "REFUND" ? (
        <>
          <div data-admin-tour="payments-filters">
            <DataTableFilterBar
              searchValue={query.q ?? ""}
              onSearchChange={setSearch}
              searchPlaceholder="Tìm theo tên phòng hoặc mã tham chiếu..."
              filterLabel="Trạng thái"
              filterValue={query.status ?? ""}
              filterOptions={STATUS_OPTIONS}
              onFilterChange={setStatus}
              totalCount={data?.total}
              countLabel="giao dịch"
            />
          </div>

          <div data-admin-tour="payments-table">
            <DataTable
              columns={columns}
              rows={rows}
              rowKey={(r) => r.id}
              loading={loading}
              error={error}
              onRetry={load}
              sort={sortState}
              onSortChange={toggleSort}
              animationKey={animationKey}
              emptyTitle="Chưa có giao dịch thanh toán phù hợp"
              emptyDescription="Thử đổi bộ lọc trạng thái hoặc từ khóa tìm kiếm."
            />
          </div>

          {data && !loading && !error && (
            <DataTablePagination
              page={data.page}
              pageSize={data.pageSize}
              total={data.total}
              onPageChange={setPage}
            />
          )}
        </>
      ) : refundLoading ? (
        <div className="h-44 animate-pulse rounded-2xl border border-line bg-surface/60" />
      ) : !refunds || refunds.length === 0 ? (
        <div className="rounded-2xl border border-line bg-paper p-8 text-center text-sm text-ink/65">
          Chưa có giao dịch hoàn cọc hoặc khấu trừ nào.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-line bg-paper">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-line bg-surface/60 text-xs font-bold text-ink/65 uppercase">
                <th className="px-4 py-3">Phòng / Các bên</th>
                <th className="px-4 py-3">Trạng thái cọc</th>
                <th className="px-4 py-3 text-right">Cọc đã nộp</th>
                <th className="px-4 py-3 text-right">Đã hoàn trả</th>
                <th className="px-4 py-3 text-right">Khấu trừ</th>
                <th className="px-4 py-3">Đề xuất hai bên</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {refunds.map((r) => (
                <tr key={r.contractId} className="hover:bg-surface/45">
                  <td className="px-4 py-3">
                    <Link
                      href={`/admin/hop-dong/${r.contractId}`}
                      className="font-bold text-ink hover:text-primary-strong hover:underline"
                    >
                      {r.roomLabel}
                    </Link>
                    <div className="text-xs text-ink/60">
                      {r.landlordId ? (
                        <Link href={`/admin/nguoi-dung/${r.landlordId}`} className="hover:text-primary-strong hover:underline">
                          {r.landlordLabel}
                        </Link>
                      ) : (
                        r.landlordLabel
                      )}{" "}
                      ·{" "}
                      {r.tenantId && r.tenantLabel ? (
                        <Link href={`/admin/nguoi-dung/${r.tenantId}`} className="hover:text-primary-strong hover:underline">
                          {r.tenantLabel}
                        </Link>
                      ) : (
                        r.tenantLabel ?? "Chưa xác nhận"
                      )}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <AdminStatusPill kind="deposit" status={r.depositStatus} />
                  </td>
                  <td className="tabular px-4 py-3 text-right text-xs font-semibold">
                    {formatVnd(r.paidAmount)}
                  </td>
                  <td className="tabular px-4 py-3 text-right text-xs font-bold text-primary-strong">
                    {formatVnd(r.refundAmount)}
                  </td>
                  <td className="tabular px-4 py-3 text-right text-xs font-semibold text-brick-ink">
                    {formatVnd(r.deductedAmount)}
                  </td>
                  <td className="tabular px-4 py-3 text-xs text-ink/75">
                    <div>Chủ nhà: {r.landlordRefundAmount ? formatVnd(r.landlordRefundAmount) : "—"}</div>
                    <div>Người thuê: {r.tenantRefundAmount ? formatVnd(r.tenantRefundAmount) : "—"}</div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
