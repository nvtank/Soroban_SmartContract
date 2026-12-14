"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type { AdminContractRow, AdminPropertiesDto, Page } from "@/domain/admin/dto";
import { CONTRACT_STATUSES, CONTRACT_STATUS_LABELS } from "@/domain/states";
import { adminApi, formatVnd } from "@/lib/admin/api-client";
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
import { formatDate, sortRows } from "./formatters";

const STATUS_OPTIONS: FilterOption[] = [
  { value: "", label: "Tất cả trạng thái" },
  ...CONTRACT_STATUSES.map((s) => ({ value: s, label: CONTRACT_STATUS_LABELS[s] })),
];

const OCCUPANCY_LABELS: Record<string, { label: string; className: string }> = {
  OCCUPIED: { label: "Đã thuê", className: "bg-primary/10 text-primary-strong border-primary/25" },
  VACANT: { label: "Phòng trống", className: "bg-amber/15 text-amber-ink border-amber/35" },
  MAINTENANCE: { label: "Bảo trì", className: "bg-surface text-ink/70 border-line" },
};

export function ContractsListView() {
  const { syncVersion } = useAdminLiveSync();
  const searchParams = useSearchParams();
  const initialTab = searchParams.get("tab") === "properties" ? "properties" : "contracts";
  const [activeTab, setActiveTab] = useState<"contracts" | "properties">(initialTab);
  const [expiringOnly, setExpiringOnly] = useState(searchParams.get("expiring") === "soon");

  const { query, sortState, setSearch, setStatus, setPage, toggleSort } = useAdminListQuery(20);
  const [retryTick, setRetryTick] = useState(0);
  const effectiveQuery = useMemo(
    () => ({ ...query, ...(expiringOnly ? { expiring: "soon" } : {}) }),
    [query, expiringOnly],
  );
  const requestKey = `${effectiveQuery.page}|${effectiveQuery.pageSize}|${effectiveQuery.q ?? ""}|${effectiveQuery.status ?? ""}|${effectiveQuery.sort ?? ""}|${effectiveQuery.expiring ?? ""}|${retryTick}`;
  const [state, setState] = useState<{
    key: string;
    data: Page<AdminContractRow> | null;
    error: string | null;
  }>({ key: "", data: null, error: null });

  const [propOccupancy, setPropOccupancy] = useState("");
  const [propState, setPropState] = useState<{
    key: string;
    data: AdminPropertiesDto | null;
    error: string | null;
  }>({ key: "", data: null, error: null });
  const propRequestKey = `${activeTab}|${propOccupancy}`;

  const load = useCallback(() => {
    setRetryTick((n) => n + 1);
  }, []);

  useEffect(() => {
    if (activeTab !== "contracts") return;
    let active = true;
    adminApi
      .contracts(effectiveQuery)
      .then((res) => {
        if (active) setState({ key: requestKey, data: res, error: null });
      })
      .catch((err) => {
        if (active) {
          setState({
            key: requestKey,
            data: null,
            error: err instanceof Error ? err.message : "Không thể tải danh sách hợp đồng.",
          });
        }
      });
    return () => {
      active = false;
    };
  }, [activeTab, effectiveQuery, requestKey, syncVersion]);

  useEffect(() => {
    if (activeTab !== "properties") return;
    let active = true;
    adminApi
      .properties({ occupancy: propOccupancy || undefined })
      .then((res) => {
        if (active) setPropState({ key: propRequestKey, data: res, error: null });
      })
      .catch((err) => {
        if (active) {
          setPropState({
            key: propRequestKey,
            data: null,
            error: err instanceof Error ? err.message : "Không thể tải danh mục bất động sản và phòng.",
          });
        }
      });
    return () => {
      active = false;
    };
  }, [activeTab, propOccupancy, propRequestKey, syncVersion]);

  const propLoading = activeTab === "properties" && propState.key !== propRequestKey;
  const propData = propState.data;
  const propError = propLoading ? null : propState.error;

  const loading = state.key !== requestKey;
  const data = state.data;
  const error = loading ? null : state.error;

  const rows = useMemo(() => {
    const items = data?.items ?? [];
    return sortRows(items, sortState, {
      roomLabel: (r) => r.roomLabel,
      rentAmount: (r) => Number(r.rentAmount),
      depositAmount: (r) => Number(r.depositAmount),
      overduePeriods: (r) => r.overduePeriods,
    });
  }, [data?.items, sortState]);

  const columns = useMemo<ColumnDef<AdminContractRow>[]>(
    () => [
      {
        key: "roomLabel",
        header: "Phòng",
        sortable: true,
        isMobileTitle: true,
        cell: (row) => (
          <div>
            <Link
              href={`/admin/hop-dong/${row.id}`}
              className="font-bold text-ink transition-colors hover:text-primary-strong hover:underline"
            >
              {row.roomLabel}
            </Link>
            {row.isExpiringSoon && row.daysUntilEnd !== null && (
              <span className="ml-2 inline-flex rounded-full bg-amber/20 px-2 py-0.5 text-[10px] font-bold text-amber-ink">
                Còn {row.daysUntilEnd} ngày
              </span>
            )}
          </div>
        ),
      },
      {
        key: "status",
        header: "Trạng thái",
        cell: (row) => <AdminStatusPill kind="contract" status={row.status} />,
      },
      {
        key: "depositStatus",
        header: "Cọc",
        cell: (row) => <AdminStatusPill kind="deposit" status={row.depositStatus} />,
      },
      {
        key: "disputeStatus",
        header: "Tranh chấp",
        cell: (row) => <AdminStatusPill kind="dispute" status={row.disputeStatus} />,
      },
      {
        key: "landlordLabel",
        header: "Chủ nhà",
        cell: (row) => (
          <div>
            {row.landlordId ? (
              <Link
                href={`/admin/nguoi-dung/${row.landlordId}`}
                className="text-xs font-semibold text-ink transition-colors hover:text-primary-strong hover:underline"
              >
                {row.landlordLabel}
              </Link>
            ) : (
              <span className="text-xs font-medium text-ink/85">{row.landlordLabel}</span>
            )}
            {row.landlordPhoneMasked && (
              <div className="tabular font-mono text-[11px] text-ink/55">{row.landlordPhoneMasked}</div>
            )}
          </div>
        ),
      },
      {
        key: "tenantLabel",
        header: "Người thuê",
        cell: (row) => (
          <div>
            {row.tenantId && row.tenantLabel ? (
              <Link
                href={`/admin/nguoi-dung/${row.tenantId}`}
                className="text-xs font-semibold text-ink transition-colors hover:text-primary-strong hover:underline"
              >
                {row.tenantLabel}
              </Link>
            ) : (
              <span className="text-xs font-medium text-ink/75">
                {row.tenantLabel ?? "Chưa xác nhận"}
              </span>
            )}
            {(row.tenantPhoneMasked || row.tenantPhoneInvitedMasked) && (
              <div className="tabular font-mono text-[11px] text-ink/55">
                {row.tenantPhoneMasked ?? `Mời: ${row.tenantPhoneInvitedMasked}`}
              </div>
            )}
          </div>
        ),
      },
      {
        key: "rentAmount",
        header: "Tiền thuê",
        mobileLabel: "Tiền thuê (mô phỏng)",
        sortable: true,
        align: "right",
        cell: (row) => (
          <span className="tabular text-xs font-semibold text-ink whitespace-nowrap">
            {formatVnd(row.rentAmount)}
          </span>
        ),
      },
      {
        key: "depositAmount",
        header: "Tiền cọc",
        mobileLabel: "Tiền cọc (mô phỏng)",
        sortable: true,
        align: "right",
        cell: (row) => (
          <span className="tabular text-xs font-semibold text-ink whitespace-nowrap">
            {formatVnd(row.depositAmount)}
          </span>
        ),
      },
      {
        key: "overduePeriods",
        header: "Quá hạn",
        sortable: true,
        align: "center",
        cell: (row) =>
          row.overduePeriods > 0 ? (
            <span className="tabular inline-flex rounded-full border border-brick/35 bg-brick/12 px-2 py-0.5 text-xs font-bold text-brick-ink">
              {row.overduePeriods} kỳ
            </span>
          ) : (
            <span className="tabular text-xs text-ink/50">0</span>
          ),
      },
      {
        key: "onchain",
        header: "On-chain",
        align: "center",
        cell: (row) => (
          <span className="tabular font-mono text-xs font-semibold text-ink/80">
            {row.onchain.confirmed}/{row.onchain.total}
          </span>
        ),
      },
    ],
    [],
  );

  const animationKey = `${effectiveQuery.page}-${effectiveQuery.q ?? ""}-${effectiveQuery.status ?? ""}-${effectiveQuery.sort ?? ""}-${effectiveQuery.expiring ?? ""}`;

  return (
    <div className="mx-auto w-full max-w-7xl space-y-5 px-4 py-6 sm:px-6 lg:px-8">
      <AdminPageHeader
        title="Hợp đồng"
        description="Quản lý danh mục bất động sản/phòng trống & đã thuê, hợp đồng hiệu lực/sắp hết hạn, kỳ thuê và lịch sử thanh toán (số tiền mô phỏng)."
      />

      {/* Tab chuyển đổi Hợp đồng <-> Bất động sản & Phòng */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div data-admin-tour="contracts-tabs" className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setActiveTab("contracts")}
            className={`cursor-pointer rounded-full px-4 py-2 text-xs font-semibold transition-colors ${
              activeTab === "contracts"
                ? "bg-primary-strong text-white"
                : "border border-line bg-paper text-ink hover:bg-surface"
            }`}
          >
            Danh sách hợp đồng
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("properties")}
            className={`cursor-pointer rounded-full px-4 py-2 text-xs font-semibold transition-colors ${
              activeTab === "properties"
                ? "bg-primary-strong text-white"
                : "border border-line bg-paper text-ink hover:bg-surface"
            }`}
          >
            Bất động sản &amp; Phòng
          </button>
        </div>

        {activeTab === "contracts" && (
          <button
            type="button"
            data-admin-tour="contracts-expiring"
            aria-pressed={expiringOnly}
            onClick={() => setExpiringOnly((v) => !v)}
            className={`cursor-pointer rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors ${
              expiringOnly
                ? "border-amber/50 bg-amber/20 text-amber-ink"
                : "border-line bg-paper text-ink/75 hover:bg-surface"
            }`}
          >
            {expiringOnly ? "Đang lọc: Sắp hết hạn (≤ 30 ngày)" : "Lọc sắp hết hạn (≤ 30 ngày)"}
          </button>
        )}
      </div>

      {activeTab === "contracts" ? (
        <>
          <div data-admin-tour="contracts-filters">
            <DataTableFilterBar
              searchValue={query.q ?? ""}
              onSearchChange={setSearch}
              searchPlaceholder="Tìm theo phòng hoặc chủ nhà..."
              filterLabel="Trạng thái"
              filterValue={query.status ?? ""}
              filterOptions={STATUS_OPTIONS}
              onFilterChange={setStatus}
              totalCount={data?.total}
              countLabel="hợp đồng"
            />
          </div>

          <div data-admin-tour="contracts-table">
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
              emptyTitle="Chưa có hợp đồng phù hợp"
              emptyDescription="Thử chọn trạng thái khác hoặc xóa từ khóa tìm kiếm."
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
      ) : (
        <div className="space-y-4">
          {propError && (
            <p role="alert" className="rounded-2xl bg-brick/10 p-4 text-sm text-brick-ink">
              {propError}
            </p>
          )}
          {propData && (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
              <div className="rounded-2xl border border-line bg-paper p-4">
                <p className="text-xs font-semibold text-ink/60">Tổng số phòng</p>
                <p className="tabular mt-1 text-2xl font-bold text-ink">{propData.summary.total}</p>
              </div>
              <div className="rounded-2xl border border-primary/30 bg-primary/8 p-4">
                <p className="text-xs font-semibold text-primary-strong">Đã thuê</p>
                <p className="tabular mt-1 text-2xl font-bold text-primary-strong">{propData.summary.occupied}</p>
              </div>
              <div className="rounded-2xl border border-amber/35 bg-amber/12 p-4">
                <p className="text-xs font-semibold text-amber-ink">Phòng trống</p>
                <p className="tabular mt-1 text-2xl font-bold text-amber-ink">{propData.summary.vacant}</p>
              </div>
              <div className="rounded-2xl border border-line bg-paper p-4">
                <p className="text-xs font-semibold text-ink/60">Bảo trì</p>
                <p className="tabular mt-1 text-2xl font-bold text-ink">{propData.summary.maintenance}</p>
              </div>
              <div className="rounded-2xl border border-brick/30 bg-brick/6 p-4">
                <p className="text-xs font-semibold text-brick-ink">Hợp đồng sắp hết hạn</p>
                <p className="tabular mt-1 text-2xl font-bold text-brick-ink">{propData.summary.expiringSoon}</p>
              </div>
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            {[
              { value: "", label: "Tất cả phòng" },
              { value: "OCCUPIED", label: "Đã thuê" },
              { value: "VACANT", label: "Phòng trống" },
              { value: "MAINTENANCE", label: "Bảo trì" },
            ].map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setPropOccupancy(opt.value)}
                className={`cursor-pointer rounded-full border px-3.5 py-1.5 text-xs font-semibold ${
                  propOccupancy === opt.value
                    ? "border-primary bg-primary/10 text-primary-strong"
                    : "border-line bg-paper text-ink/75 hover:bg-surface"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {propLoading && !propData ? (
            <div className="h-44 animate-pulse rounded-2xl border border-line bg-surface/60" />
          ) : (
            <div className="overflow-x-auto rounded-2xl border border-line bg-paper">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-line bg-surface/60 text-xs font-bold text-ink/65 uppercase">
                    <th className="px-4 py-3">Mã / Phòng</th>
                    <th className="px-4 py-3">Chủ nhà</th>
                    <th className="px-4 py-3">Tình trạng</th>
                    <th className="px-4 py-3 text-right">Tiền thuê (mô phỏng)</th>
                    <th className="px-4 py-3 text-right">Tiền cọc (mô phỏng)</th>
                    <th className="px-4 py-3">Hợp đồng hiện tại</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {(propData?.items ?? []).map((p) => {
                    const occ = OCCUPANCY_LABELS[p.occupancyStatus] ?? OCCUPANCY_LABELS.VACANT;
                    return (
                      <tr key={p.id} className="hover:bg-surface/45">
                        <td className="px-4 py-3">
                          <div className="font-bold text-ink">{p.roomLabel}</div>
                          <div className="text-xs text-ink/60">
                            <code className="font-mono">{p.code}</code> · {p.buildingName}
                            {p.areaLabel ? ` · ${p.areaLabel}` : ""}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-xs font-medium text-ink/85">
                          {p.landlordId ? (
                            <Link
                              href={`/admin/nguoi-dung/${p.landlordId}`}
                              className="font-semibold text-ink hover:text-primary-strong hover:underline"
                            >
                              {p.landlordLabel}
                            </Link>
                          ) : (
                            p.landlordLabel
                          )}
                          {p.tenantLabel && (
                            <div className="mt-0.5 text-[11px] text-ink/60">
                              Người thuê:{" "}
                              {p.tenantId ? (
                                <Link
                                  href={`/admin/nguoi-dung/${p.tenantId}`}
                                  className="font-medium text-primary-strong hover:underline"
                                >
                                  {p.tenantLabel}
                                </Link>
                              ) : (
                                p.tenantLabel
                              )}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <span className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-semibold ${occ.className}`}>
                            {occ.label}
                          </span>
                        </td>
                        <td className="tabular px-4 py-3 text-right text-xs font-semibold whitespace-nowrap">
                          {formatVnd(p.listedRentAmount)}
                        </td>
                        <td className="tabular px-4 py-3 text-right text-xs font-semibold whitespace-nowrap">
                          {formatVnd(p.listedDepositAmount)}
                        </td>
                        <td className="px-4 py-3 text-xs">
                          {p.currentContractId ? (
                            <div>
                              <Link
                                href={`/admin/hop-dong/${p.currentContractId}`}
                                className="font-semibold text-primary-strong hover:underline"
                              >
                                Xem chi tiết hợp đồng →
                              </Link>
                              {p.contractEndDate && (
                                <div className="mt-0.5 text-[11px] text-ink/60">
                                  Hết hạn: {formatDate(p.contractEndDate)}
                                  {p.isExpiringSoon && p.daysUntilEnd !== null
                                    ? ` (còn ${p.daysUntilEnd} ngày)`
                                    : ""}
                                </div>
                              )}
                            </div>
                          ) : (
                            <span className="text-ink/50">Chưa có hợp đồng hiệu lực</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
