"use client";

import { use, useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import { Lock, RotateCcw, Unlock } from "lucide-react";
import type { AdminScope, KycStatus } from "@/domain/dto";
import type { AdminContractRow, AdminUserDetailDto } from "@/domain/admin/dto";
import { adminApi, formatVnd } from "@/lib/admin/api-client";
import { AdminStatusPill, DataTable, type ColumnDef } from "@/components/admin/table";
import { AdminPageHeader } from "@/components/admin/shell/AdminPageHeader";
import { AdminStepUpDialog } from "@/components/admin/shared/AdminStepUpDialog";
import { useAdminLiveSync } from "@/components/admin/shared/AdminLiveSyncProvider";
import { ActivityBarChart } from "./ActivityBarChart";
import { DetailSkeleton } from "./DetailSkeleton";
import { EventTimeline } from "./EventTimeline";
import { WalletAddressPill } from "./WalletAddressPill";
import { formatDate, formatDateTime, formatRelativeTime, maskPhoneSafety } from "./formatters";

export function UserDetailView({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { syncVersion } = useAdminLiveSync();
  const [retryTick, setRetryTick] = useState(0);
  const requestKey = `${id}|${retryTick}`;
  const [state, setState] = useState<{
    key: string;
    user: AdminUserDetailDto | null;
    error: string | null;
  }>({ key: "", user: null, error: null });

  const [editName, setEditName] = useState("");
  const [editKyc, setEditKyc] = useState<KycStatus>("UNVERIFIED");
  const [editKycNote, setEditKycNote] = useState("");
  const [editScope, setEditScope] = useState<AdminScope>("NONE");
  const [editReason, setEditReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [lockReason, setLockReason] = useState("");
  const [stepUpOpen, setStepUpOpen] = useState(false);
  const [actionNotice, setActionNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [formSeededKey, setFormSeededKey] = useState("");

  const load = useCallback(() => {
    setRetryTick((n) => n + 1);
  }, []);

  useEffect(() => {
    let active = true;
    adminApi
      .user(id)
      .then((res) => {
        if (active) {
          setState({ key: requestKey, user: res, error: null });
          if (formSeededKey !== requestKey) {
            setFormSeededKey(requestKey);
            setEditName(res.fullName ?? "");
            setEditKyc(res.kycStatus ?? "UNVERIFIED");
            setEditKycNote(res.kycNote ?? "");
            setEditScope(res.adminScope ?? "NONE");
          }
        }
      })
      .catch((err) => {
        if (active) {
          setState({
            key: requestKey,
            user: null,
            error: err instanceof Error ? err.message : "Không thể tải hồ sơ người dùng.",
          });
        }
      });
    return () => {
      active = false;
    };
  }, [id, requestKey, syncVersion, formSeededKey]);

  async function handleUpdateProfile(e: FormEvent) {
    e.preventDefault();
    if (!state.user) return;
    if (editReason.trim().length < 5) {
      setActionNotice({ ok: false, text: "Vui lòng nhập lý do cập nhật tối thiểu 5 ký tự." });
      return;
    }
    setSaving(true);
    setActionNotice(null);
    try {
      await adminApi.updateUser(state.user.id, {
        fullName: editName.trim() || undefined,
        kycStatus: editKyc,
        kycNote: editKycNote.trim(),
        adminScope: state.user.role === "ADMIN_DEMO" ? editScope : undefined,
        reason: editReason.trim(),
      });
      setEditReason("");
      setActionNotice({ ok: true, text: "Đã cập nhật hồ sơ & trạng thái KYC mô phỏng và lưu nhật ký kiểm toán." });
      load();
    } catch (err) {
      setActionNotice({
        ok: false,
        text: err instanceof Error ? err.message : "Không thể cập nhật thông tin người dùng.",
      });
    } finally {
      setSaving(false);
    }
  }

  async function executeLockToggle(stepUpToken: string) {
    if (!state.user) return;
    setStepUpOpen(false);
    setSaving(true);
    setActionNotice(null);
    const nextStatus = state.user.accountStatus === "LOCKED" ? "ACTIVE" : "LOCKED";
    try {
      await adminApi.setUserLock(
        state.user.id,
        { accountStatus: nextStatus, reason: lockReason.trim() },
        stepUpToken,
      );
      setLockReason("");
      setActionNotice({
        ok: true,
        text:
          nextStatus === "LOCKED"
            ? "Đã khóa tài khoản thành công và lưu nhật ký kiểm toán."
            : "Đã mở khóa tài khoản thành công và lưu nhật ký kiểm toán.",
      });
      load();
    } catch (err) {
      setActionNotice({
        ok: false,
        text: err instanceof Error ? err.message : "Không thể thay đổi trạng thái khóa tài khoản.",
      });
    } finally {
      setSaving(false);
    }
  }

  const loading = state.key !== requestKey;
  const user = loading ? null : state.user;
  const error = loading ? null : state.error;

  const contractColumns = useMemo<ColumnDef<AdminContractRow>[]>(
    () => [
      {
        key: "roomLabel",
        header: "Phòng",
        isMobileTitle: true,
        cell: (row) => (
          <Link
            href={`/admin/hop-dong/${row.id}`}
            className="font-bold text-ink transition-colors hover:text-primary-strong hover:underline"
          >
            {row.roomLabel}
          </Link>
        ),
      },
      {
        key: "status",
        header: "Trạng thái",
        cell: (row) => <AdminStatusPill kind="contract" status={row.status} />,
      },
      {
        key: "depositStatus",
        header: "Tiền cọc",
        cell: (row) => <AdminStatusPill kind="deposit" status={row.depositStatus} />,
      },
      {
        key: "rentAmount",
        header: "Tiền thuê (mô phỏng)",
        align: "right",
        cell: (row) => <span className="tabular font-semibold">{formatVnd(row.rentAmount)}</span>,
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

  if (loading) {
    return (
      <div className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
        <DetailSkeleton />
      </div>
    );
  }

  if (error || !user) {
    return (
      <div className="mx-auto w-full max-w-7xl space-y-5 px-4 py-6 sm:px-6 lg:px-8">
        <AdminPageHeader
          title="Chi tiết người dùng"
          backHref="/admin/nguoi-dung"
          backLabel="Quay lại danh sách người dùng"
        />
        <div
          role="alert"
          className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-brick/30 bg-brick/8 px-6 py-10 text-center"
        >
          <p className="text-base font-bold text-brick-ink">Không thể tải hồ sơ người dùng</p>
          <p className="text-sm text-ink/70">{error ?? "Không tìm thấy dữ liệu."}</p>
          <button
            type="button"
            onClick={load}
            className="inline-flex items-center gap-2 rounded-xl border border-brick/35 bg-paper px-4 py-2 text-sm font-semibold text-brick-ink hover:bg-surface"
          >
            <RotateCcw className="h-4 w-4" />
            <span>Thử lại</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-7xl space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <AdminPageHeader
        title={user.fullName ?? "Người dùng chưa đặt tên"}
        description="Chế độ chỉ xem hồ sơ cơ bản; không hiển thị giấy tờ tùy thân hay khóa bí mật."
        backHref="/admin/nguoi-dung"
        backLabel="Quay lại danh sách người dùng"
        badge={<AdminStatusPill kind="role" status={user.role} />}
      />

      {/* Hồ sơ tổng quan */}
      <section
        data-admin-tour="user-detail-header"
        className="rounded-3xl border border-line bg-paper p-5 shadow-[0_10px_30px_-24px_rgb(20_33_61/0.22)]"
      >
        <h2 className="mb-4 text-base font-bold text-ink">Thông tin tài khoản</h2>
        <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <dt className="text-xs font-semibold text-ink/55">Số điện thoại (đã che)</dt>
            <dd className="tabular mt-1 font-mono text-sm font-semibold text-ink">
              {maskPhoneSafety(user.phoneMasked)}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-semibold text-ink/55">Ngày tạo tài khoản</dt>
            <dd className="tabular mt-1 text-sm font-semibold text-ink">
              {formatDate(user.createdAt)}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-semibold text-ink/55">Hoạt động gần nhất</dt>
            <dd className="mt-1 text-sm font-semibold text-ink">
              {formatRelativeTime(user.lastActiveAt)}
              {user.lastActiveAt && (
                <span className="tabular ml-1.5 text-xs font-normal text-ink/55">
                  ({formatDateTime(user.lastActiveAt)})
                </span>
              )}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-semibold text-ink/55">Số hợp đồng tham gia</dt>
            <dd className="tabular mt-1 text-sm font-bold text-ink">{user.contractCount}</dd>
          </div>
          <div>
            <dt className="text-xs font-semibold text-ink/55">Bảo mật Passkey</dt>
            <dd className="mt-1">
              <AdminStatusPill kind="passkey" enabled={user.hasPasskey} />
            </dd>
          </div>
          <div>
            <dt className="text-xs font-semibold text-ink/55">Trạng thái tài khoản &amp; KYC (mô phỏng)</dt>
            <dd className="mt-1 flex flex-wrap items-center gap-1.5 text-xs font-semibold">
              <span
                className={`rounded-full px-2.5 py-0.5 ${
                  user.accountStatus === "LOCKED"
                    ? "bg-brick/12 text-brick-ink"
                    : "bg-primary/10 text-primary-strong"
                }`}
              >
                {user.accountStatus === "LOCKED" ? "Đã khóa" : "Đang hoạt động"}
              </span>
              <span className="rounded-full bg-surface px-2.5 py-0.5 text-ink/80">
                KYC: {user.kycStatus ?? "UNVERIFIED"}
              </span>
            </dd>
            {user.lockedReason && (
              <p className="mt-1 text-xs text-brick-ink">Lý do khóa: {user.lockedReason}</p>
            )}
          </div>
          <div className="sm:col-span-2 lg:col-span-3">
            <dt className="mb-1.5 text-xs font-semibold text-ink/55">Địa chỉ ví công khai (Stellar Testnet)</dt>
            <dd>
              <WalletAddressPill publicKey={user.walletPublicKey} />
            </dd>
          </div>
        </dl>
      </section>

      {/* Quản trị hồ sơ, KYC mô phỏng & khóa/mở khóa (kiểm quyền ở server + audit) */}
      <section data-admin-tour="user-detail-actions" className="grid gap-5 lg:grid-cols-2">
        <form
          onSubmit={handleUpdateProfile}
          className="space-y-3 rounded-3xl border border-line bg-paper p-5 shadow-[0_10px_30px_-24px_rgb(20_33_61/0.22)]"
        >
          <h2 className="text-base font-bold text-ink">Cập nhật hồ sơ &amp; KYC mô phỏng</h2>
          <p className="text-xs text-ink/60">
            Dữ liệu KYC chỉ lưu off-chain mô phỏng, không đưa giấy tờ cá nhân lên blockchain.
          </p>
          <label className="block text-xs font-semibold text-ink">
            Tên hiển thị
            <input
              type="text"
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              className="mt-1 w-full rounded-xl border border-line bg-white px-3 py-2 text-sm text-ink"
            />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block text-xs font-semibold text-ink">
              Trạng thái KYC (mô phỏng)
              <select
                value={editKyc}
                onChange={(e) => setEditKyc(e.target.value as KycStatus)}
                className="mt-1 w-full rounded-xl border border-line bg-white px-3 py-2 text-sm text-ink"
              >
                <option value="UNVERIFIED">Chưa xác minh</option>
                <option value="PENDING">Chờ duyệt</option>
                <option value="VERIFIED">Đã xác minh</option>
                <option value="REJECTED">Từ chối</option>
              </select>
            </label>
            {user.role === "ADMIN_DEMO" && (
              <label className="block text-xs font-semibold text-ink">
                Phạm vi quyền quản trị
                <select
                  value={editScope}
                  onChange={(e) => setEditScope(e.target.value as AdminScope)}
                  className="mt-1 w-full rounded-xl border border-line bg-white px-3 py-2 text-sm text-ink"
                >
                  <option value="VIEWER">Chỉ xem (VIEWER)</option>
                  <option value="OPERATOR">Quyền xử lý (OPERATOR)</option>
                </select>
              </label>
            )}
          </div>
          <label className="block text-xs font-semibold text-ink">
            Ghi chú KYC (không nhập số CCCD)
            <input
              type="text"
              value={editKycNote}
              onChange={(e) => setEditKycNote(e.target.value)}
              placeholder="Ví dụ: Đã đối chiếu hồ sơ eKYC mô phỏng"
              className="mt-1 w-full rounded-xl border border-line bg-white px-3 py-2 text-sm text-ink"
            />
          </label>
          <label className="block text-xs font-semibold text-ink">
            Lý do cập nhật (bắt buộc lưu audit)
            <input
              type="text"
              required
              minLength={5}
              value={editReason}
              onChange={(e) => setEditReason(e.target.value)}
              placeholder="Ghi rõ căn cứ cập nhật..."
              className="mt-1 w-full rounded-xl border border-line bg-white px-3 py-2 text-sm text-ink"
            />
          </label>
          <button
            type="submit"
            disabled={saving}
            className="cursor-pointer rounded-full bg-primary-strong px-4 py-2 text-xs font-semibold text-white hover:bg-primary disabled:opacity-60"
          >
            {saving ? "Đang lưu…" : "Cập nhật hồ sơ"}
          </button>
        </form>

        <div className="space-y-3 rounded-3xl border border-line bg-paper p-5 shadow-[0_10px_30px_-24px_rgb(20_33_61/0.22)]">
          <h2 className="text-base font-bold text-ink">Khóa / Mở khóa tài khoản</h2>
          <p className="text-xs leading-relaxed text-ink/65">
            Thao tác nhạy cảm yêu cầu quyền xử lý (OPERATOR) và xác thực bước hai (Passkey hoặc OTP quản trị). Tài
            khoản bị khóa sẽ bị chặn đăng nhập và truy cập API ngay lập tức.
          </p>
          <label className="block text-xs font-semibold text-ink">
            Lý do khóa / mở khóa (tối thiểu 5 ký tự)
            <textarea
              rows={3}
              value={lockReason}
              onChange={(e) => setLockReason(e.target.value)}
              placeholder="Ghi rõ lý do khóa hoặc mở khóa tài khoản..."
              className="mt-1 w-full rounded-xl border border-line bg-white p-3 text-sm text-ink"
            />
          </label>
          <button
            type="button"
            disabled={saving || lockReason.trim().length < 5}
            onClick={() => setStepUpOpen(true)}
            className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold text-white disabled:opacity-50 ${
              user.accountStatus === "LOCKED"
                ? "bg-primary-strong hover:bg-primary"
                : "bg-brick hover:bg-brick-ink"
            }`}
          >
            {user.accountStatus === "LOCKED" ? (
              <>
                <Unlock className="h-3.5 w-3.5" aria-hidden="true" />
                Mở khóa tài khoản
              </>
            ) : (
              <>
                <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                Khóa tài khoản
              </>
            )}
          </button>
          {actionNotice && (
            <p
              role={actionNotice.ok ? "status" : "alert"}
              className={`rounded-xl px-3 py-2 text-xs font-medium ${
                actionNotice.ok ? "bg-primary/10 text-primary-strong" : "bg-brick/10 text-brick-ink"
              }`}
            >
              {actionNotice.text}
            </p>
          )}
        </div>
      </section>

      <AdminStepUpDialog
        open={stepUpOpen}
        action="ADMIN_LOCK_USER"
        title={user.accountStatus === "LOCKED" ? "Xác thực mở khóa tài khoản" : "Xác thực khóa tài khoản"}
        description="Vui lòng xác thực bước hai bằng Passkey hoặc OTP quản trị để hoàn tất thao tác nhạy cảm này."
        onCancel={() => setStepUpOpen(false)}
        onVerified={(token) => void executeLockToggle(token)}
      />

      {/* Biểu đồ hoạt động 30 ngày */}
      <ActivityBarChart points={user.activityByDay} />

      {/* Danh sách hợp đồng */}
      <section data-admin-tour="user-detail-activity" className="space-y-3">
        <div>
          <h2 className="text-base font-bold text-ink">Hợp đồng liên quan</h2>
          <p className="text-xs text-ink/60">Số tiền thuê hiển thị theo dữ liệu mô phỏng.</p>
        </div>
        <DataTable
          columns={contractColumns}
          rows={user.contracts}
          rowKey={(c) => c.id}
          animationKey={`user-contracts-${user.id}`}
          emptyTitle="Chưa có hợp đồng nào"
          emptyDescription="Người dùng này chưa tham gia hợp đồng thuê phòng nào."
        />
      </section>

      {/* Dòng thời gian sự kiện gần đây */}
      <EventTimeline events={user.recentEvents} />
    </div>
  );
}
