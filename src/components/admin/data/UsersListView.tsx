"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { UserPlus, X } from "lucide-react";
import type { AdminScope, KycStatus, UserRole } from "@/domain/dto";
import type { AdminUserRow, Page } from "@/domain/admin/dto";
import { adminApi } from "@/lib/admin/api-client";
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
import { formatDate, formatRelativeTime, maskPhoneSafety, sortRows } from "./formatters";

const ROLE_OPTIONS: FilterOption[] = [
  { value: "", label: "Tất cả vai trò" },
  { value: "LANDLORD", label: "Chủ nhà" },
  { value: "TENANT", label: "Người thuê" },
  { value: "ADMIN_DEMO", label: "Quản trị" },
];

const KYC_LABELS: Record<KycStatus, { label: string; className: string }> = {
  VERIFIED: { label: "KYC đã xác minh", className: "bg-primary/10 text-primary-strong border-primary/25" },
  PENDING: { label: "KYC chờ duyệt", className: "bg-amber/15 text-amber-ink border-amber/35" },
  REJECTED: { label: "KYC từ chối", className: "bg-brick/10 text-brick-ink border-brick/30" },
  UNVERIFIED: { label: "Chưa KYC", className: "bg-surface text-ink/60 border-line" },
};

export function UsersListView() {
  const { syncVersion } = useAdminLiveSync();
  const { query, sortState, setSearch, setRole, setPage, toggleSort } = useAdminListQuery(20);
  const [retryTick, setRetryTick] = useState(0);
  const requestKey = `${query.page}|${query.pageSize}|${query.q ?? ""}|${query.role ?? ""}|${query.sort ?? ""}|${retryTick}`;
  const [state, setState] = useState<{
    key: string;
    data: Page<AdminUserRow> | null;
    error: string | null;
  }>({ key: "", data: null, error: null });

  // Create user modal state
  const [createOpen, setCreateOpen] = useState(false);
  const [newPhone, setNewPhone] = useState("");
  const [newName, setNewName] = useState("");
  const [newRole, setNewRole] = useState<UserRole>("TENANT");
  const [newScope, setNewScope] = useState<AdminScope>("VIEWER");
  const [newKyc, setNewKyc] = useState<KycStatus>("UNVERIFIED");
  const [creating, setCreating] = useState(false);
  const [createErr, setCreateErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const createDialogRef = useRef<HTMLDialogElement>(null);
  const createTitleId = useId();

  const load = useCallback(() => {
    setRetryTick((n) => n + 1);
  }, []);

  useEffect(() => {
    const dialog = createDialogRef.current;
    if (!dialog) return;
    if (createOpen && !dialog.open) dialog.showModal();
    else if (!createOpen && dialog.open) dialog.close();
  }, [createOpen]);

  useEffect(() => {
    let active = true;
    adminApi
      .users(query)
      .then((res) => {
        if (active) setState({ key: requestKey, data: res, error: null });
      })
      .catch((err) => {
        if (active) {
          setState({
            key: requestKey,
            data: null,
            error: err instanceof Error ? err.message : "Đã xảy ra lỗi khi tải danh sách người dùng.",
          });
        }
      });
    return () => {
      active = false;
    };
  }, [query, requestKey, syncVersion]);

  async function handleCreateUser(e: FormEvent) {
    e.preventDefault();
    setCreating(true);
    setCreateErr(null);
    setNotice(null);
    try {
      const created = await adminApi.createUser({
        phone: newPhone.trim(),
        fullName: newName.trim(),
        role: newRole,
        adminScope: newRole === "ADMIN_DEMO" ? newScope : "NONE",
        kycStatus: newKyc,
      });
      setCreateOpen(false);
      setNewPhone("");
      setNewName("");
      setNotice(`Đã tạo tài khoản ${created.phoneMasked} (${created.role}) và ghi nhật ký kiểm toán.`);
      load();
    } catch (err) {
      setCreateErr(err instanceof Error ? err.message : "Không thể tạo tài khoản.");
    } finally {
      setCreating(false);
    }
  }

  const loading = state.key !== requestKey;
  const data = state.data;
  const error = loading ? null : state.error;

  const rows = useMemo(() => {
    const items = data?.items ?? [];
    return sortRows(items, sortState, {
      fullName: (r) => r.fullName ?? "",
      createdAt: (r) => r.createdAt,
      lastActiveAt: (r) => r.lastActiveAt ?? "",
      contractCount: (r) => r.contractCount,
    });
  }, [data?.items, sortState]);

  const columns = useMemo<ColumnDef<AdminUserRow>[]>(
    () => [
      {
        key: "fullName",
        header: "Người dùng",
        sortable: true,
        isMobileTitle: true,
        cell: (row) => (
          <div>
            <Link
              href={`/admin/nguoi-dung/${row.id}`}
              className="font-bold text-ink transition-colors hover:text-primary-strong hover:underline"
            >
              {row.fullName ?? "Chưa cập nhật"}
            </Link>
            {row.accountStatus === "LOCKED" && (
              <span className="ml-2 inline-flex rounded-full bg-brick/12 px-2 py-0.5 text-[10px] font-bold text-brick-ink">
                Đã khóa
              </span>
            )}
          </div>
        ),
      },
      {
        key: "phoneMasked",
        header: "Số điện thoại",
        cell: (row) => (
          <span className="tabular font-mono text-xs font-medium text-ink/80">
            {maskPhoneSafety(row.phoneMasked)}
          </span>
        ),
      },
      {
        key: "role",
        header: "Vai trò",
        cell: (row) => (
          <div className="flex flex-wrap items-center gap-1">
            <AdminStatusPill kind="role" status={row.role} />
            {row.role === "ADMIN_DEMO" && row.adminScope && row.adminScope !== "NONE" && (
              <span className="rounded-full bg-surface px-2 py-0.5 text-[10px] font-semibold text-ink/70">
                {row.adminScope === "OPERATOR" ? "Xử lý" : "Chỉ xem"}
              </span>
            )}
          </div>
        ),
      },
      {
        key: "kycStatus",
        header: "KYC (mô phỏng)",
        cell: (row) => {
          const kyc = KYC_LABELS[row.kycStatus ?? "UNVERIFIED"];
          return (
            <span className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap ${kyc.className}`}>
              {kyc.label}
            </span>
          );
        },
      },
      {
        key: "createdAt",
        header: "Ngày tạo",
        sortable: true,
        cell: (row) => <span className="tabular text-xs text-ink/75">{formatDate(row.createdAt)}</span>,
      },
      {
        key: "lastActiveAt",
        header: "Hoạt động gần nhất",
        sortable: true,
        cell: (row) => (
          <span className="text-xs font-medium text-ink/75">
            {formatRelativeTime(row.lastActiveAt)}
          </span>
        ),
      },
      {
        key: "contractCount",
        header: "Hợp đồng",
        sortable: true,
        align: "right",
        cell: (row) => <span className="tabular font-semibold text-ink">{row.contractCount}</span>,
      },
      {
        key: "hasPasskey",
        header: "Passkey",
        align: "center",
        cell: (row) => <AdminStatusPill kind="passkey" enabled={row.hasPasskey} />,
      },
    ],
    [],
  );

  const animationKey = `${query.page}-${query.q ?? ""}-${query.role ?? ""}-${query.sort ?? ""}`;

  return (
    <div className="mx-auto w-full max-w-7xl space-y-5 px-4 py-6 sm:px-6 lg:px-8">
      <div data-admin-tour="users-header">
        <AdminPageHeader
          title="Người dùng"
          description="Danh sách tài khoản chủ nhà, người thuê và quản trị; quản lý KYC mô phỏng, phân quyền và khóa/mở khóa có kiểm quyền ở máy chủ. Số điện thoại luôn được che bớt."
          actions={
            <button
              type="button"
              onClick={() => {
                setCreateOpen(true);
                setCreateErr(null);
              }}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-primary-strong px-4 py-2 text-xs font-semibold text-white hover:bg-primary"
            >
              <UserPlus className="h-4 w-4" aria-hidden="true" />
              Thêm tài khoản
            </button>
          }
        />
      </div>

      {notice && (
        <p role="status" className="rounded-2xl bg-primary/10 px-4 py-3 text-sm font-medium text-primary-strong">
          {notice}
        </p>
      )}

      <div data-admin-tour="users-filters">
        <DataTableFilterBar
          searchValue={query.q ?? ""}
          onSearchChange={setSearch}
          searchPlaceholder="Tìm theo tên hoặc số điện thoại đã che..."
          filterLabel="Vai trò"
          filterValue={query.role ?? ""}
          filterOptions={ROLE_OPTIONS}
          onFilterChange={setRole}
          totalCount={data?.total}
          countLabel="người dùng"
        />
      </div>

      <div data-admin-tour="users-table">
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
          emptyTitle="Chưa tìm thấy người dùng nào"
          emptyDescription="Thử xóa bộ lọc vai trò hoặc nhập từ khóa khác."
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

      {/* Modal tạo tài khoản có kiểm quyền */}
      <dialog
        ref={createDialogRef}
        aria-labelledby={createTitleId}
        onCancel={(e) => {
          e.preventDefault();
          if (!creating) setCreateOpen(false);
        }}
        className="m-auto w-full max-w-md rounded-3xl border border-line bg-paper p-0 text-ink shadow-soft backdrop:bg-ink/45"
      >
        <form onSubmit={handleCreateUser} className="space-y-4 p-6">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 id={createTitleId} className="text-lg font-bold text-ink">
                Thêm tài khoản mới
              </h2>
              <p className="mt-1 text-xs text-ink/65">
                Chỉ quản trị viên có quyền xử lý (OPERATOR) được tạo tài khoản; dữ liệu KYC là mô phỏng và không lên
                blockchain.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              disabled={creating}
              aria-label="Đóng hộp thoại tạo tài khoản"
              className="grid size-9 cursor-pointer place-items-center rounded-xl hover:bg-surface"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <label className="block text-xs font-semibold text-ink">
            Họ và tên <span className="text-brick-ink">*</span>
            <input
              type="text"
              required
              minLength={2}
              maxLength={100}
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Ví dụ: Phạm Minh Tuấn"
              className="mt-1.5 w-full rounded-xl border border-line bg-white px-3 py-2 text-sm text-ink"
            />
          </label>

          <label className="block text-xs font-semibold text-ink">
            Số điện thoại <span className="text-brick-ink">*</span>
            <input
              type="tel"
              required
              pattern="[0-9+]{8,15}"
              value={newPhone}
              onChange={(e) => setNewPhone(e.target.value)}
              placeholder="8-15 chữ số"
              className="mt-1.5 w-full rounded-xl border border-line bg-white px-3 py-2 text-sm text-ink"
            />
          </label>

          <div className="grid grid-cols-2 gap-3">
            <label className="block text-xs font-semibold text-ink">
              Vai trò
              <select
                value={newRole}
                onChange={(e) => setNewRole(e.target.value as UserRole)}
                className="mt-1.5 w-full rounded-xl border border-line bg-white px-3 py-2 text-sm text-ink"
              >
                <option value="TENANT">Người thuê</option>
                <option value="LANDLORD">Chủ nhà</option>
                <option value="ADMIN_DEMO">Quản trị</option>
              </select>
            </label>

            <label className="block text-xs font-semibold text-ink">
              KYC mô phỏng
              <select
                value={newKyc}
                onChange={(e) => setNewKyc(e.target.value as KycStatus)}
                className="mt-1.5 w-full rounded-xl border border-line bg-white px-3 py-2 text-sm text-ink"
              >
                <option value="UNVERIFIED">Chưa xác minh</option>
                <option value="PENDING">Chờ duyệt</option>
                <option value="VERIFIED">Đã xác minh</option>
                <option value="REJECTED">Từ chối</option>
              </select>
            </label>
          </div>

          {newRole === "ADMIN_DEMO" && (
            <label className="block text-xs font-semibold text-ink">
              Phạm vi quyền quản trị
              <select
                value={newScope}
                onChange={(e) => setNewScope(e.target.value as AdminScope)}
                className="mt-1.5 w-full rounded-xl border border-line bg-white px-3 py-2 text-sm text-ink"
              >
                <option value="VIEWER">Chỉ xem (VIEWER)</option>
                <option value="OPERATOR">Quyền xử lý (OPERATOR)</option>
              </select>
            </label>
          )}

          {createErr && (
            <p role="alert" className="rounded-xl bg-brick/10 px-3 py-2 text-xs text-brick-ink">
              {createErr}
            </p>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              disabled={creating}
              className="cursor-pointer rounded-full border border-line px-4 py-2 text-xs font-semibold text-ink hover:bg-surface"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={creating}
              className="cursor-pointer rounded-full bg-primary-strong px-4 py-2 text-xs font-semibold text-white hover:bg-primary disabled:opacity-60"
            >
              {creating ? "Đang tạo…" : "Tạo tài khoản"}
            </button>
          </div>
        </form>
      </dialog>
    </div>
  );
}
