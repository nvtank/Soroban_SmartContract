"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Check, LockKeyhole, RefreshCw, ShieldAlert, ShieldCheck, X } from "lucide-react";
import type { AdminSecurityDto, AdminSessionRowDto } from "@/domain/admin/dto";
import { adminApi } from "@/lib/admin/api-client";
import { AdminPageHeader } from "@/components/admin/shell/AdminPageHeader";
import { AdminStepUpDialog } from "@/components/admin/shared/AdminStepUpDialog";
import { PasskeySetup } from "@/components/app/passkey-setup";
import { formatDateTime } from "@/components/admin/data/formatters";

export function SecurityGovernanceView() {
  const [data, setData] = useState<AdminSecurityDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Revoke session workflow (step-up required)
  const [revokeTarget, setRevokeTarget] = useState<AdminSessionRowDto | null>(null);
  const [revokeReason, setRevokeReason] = useState("");
  const [stepUpOpen, setStepUpOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await adminApi.security());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể tải thông tin bảo mật và phiên quản trị.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    adminApi
      .security()
      .then((res) => {
        if (active) {
          setData(res);
          setError(null);
        }
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof Error ? err.message : "Không thể tải thông tin bảo mật và phiên quản trị.");
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  function startRevoke(session: AdminSessionRowDto) {
    setRevokeTarget(session);
    setRevokeReason("Thu hồi phiên quản trị theo yêu cầu kiểm soát truy cập.");
    setNotice(null);
    setError(null);
  }

  async function executeRevoke(stepUpToken: string) {
    if (!revokeTarget) return;
    setStepUpOpen(false);
    try {
      await adminApi.revokeSession(revokeTarget.id, { reason: revokeReason.trim() }, stepUpToken);
      setNotice("Đã thu hồi phiên quản trị thành công và ghi nhật ký kiểm toán.");
      setRevokeTarget(null);
      setRevokeReason("");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể thu hồi phiên đăng nhập.");
    }
  }

  const canOperate = data?.currentAdmin.adminScope === "OPERATOR";

  return (
    <div className="mx-auto w-full max-w-7xl space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <AdminPageHeader
        title="Bảo mật, Phân quyền & Phiên"
        description="Kiểm soát phân quyền RBAC ở máy chủ (tách quyền xem VIEWER và quyền xử lý OPERATOR), bảo vệ RLS, Passkey/MFA bước hai cho thao tác nhạy cảm và quản lý phiên đăng nhập."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/admin/nhat-ky"
              className="rounded-full border border-line bg-paper px-3.5 py-2 text-xs font-semibold text-ink hover:bg-surface"
            >
              Xem nhật ký kiểm toán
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

      {data && (
        <>
          {/* Trạng thái bảo mật & tài khoản hiện tại */}
          <section
            data-admin-tour="security-posture"
            aria-label="Tư thế bảo mật"
            className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4"
          >
            <article className="rounded-3xl border border-line bg-paper p-5">
              <p className="text-xs font-semibold text-ink/60">Quyền quản trị hiện tại</p>
              <p className="mt-2 text-lg font-bold text-ink">
                {data.currentAdmin.adminScope === "OPERATOR" ? "Quản trị xử lý (OPERATOR)" : "Kiểm toán chỉ xem (VIEWER)"}
              </p>
              <p className="mt-1 text-xs text-ink/65">{data.currentAdmin.label}</p>
            </article>

            <article className="rounded-3xl border border-line bg-paper p-5">
              <p className="text-xs font-semibold text-ink/60">RLS &amp; RBAC máy chủ</p>
              <p className="mt-2 flex items-center gap-1.5 text-lg font-bold text-primary-strong">
                <ShieldCheck className="h-5 w-5" aria-hidden="true" />
                Đang cưỡng chế
              </p>
              <p className="mt-1 text-xs text-ink/65">
                Khóa `service_role` chỉ dùng ở server; client không đọc/ghi trực tiếp bảng quản trị.
              </p>
            </article>

            <article className="rounded-3xl border border-line bg-paper p-5">
              <p className="text-xs font-semibold text-ink/60">Passkey / MFA bước hai</p>
              <p className="mt-2 text-lg font-bold text-ink">
                {data.currentAdmin.hasPasskey ? `${data.currentAdmin.passkeyCount} Passkey đã đăng ký` : "Chưa đăng ký Passkey"}
              </p>
              <p className="mt-1 text-xs text-ink/65">Bắt buộc khi khóa tài khoản hoặc thu hồi phiên.</p>
            </article>

            <article
              className={`rounded-3xl border p-5 ${
                data.posture.stepUpBypassEnabled ? "border-amber/40 bg-amber/12" : "border-line bg-paper"
              }`}
            >
              <p className="text-xs font-semibold text-ink/60">Chế độ Demo &amp; Test Bypass</p>
              <p className="mt-2 flex items-center gap-1.5 text-base font-bold text-ink">
                {data.posture.stepUpBypassEnabled ? (
                  <>
                    <ShieldAlert className="h-4 w-4 text-amber-ink" aria-hidden="true" />
                    Bypass bật (chỉ dev/test)
                  </>
                ) : (
                  <>
                    <LockKeyhole className="h-4 w-4 text-primary-strong" aria-hidden="true" />
                    Bypass đã tắt
                  </>
                )}
              </p>
              <p className="mt-1 text-xs text-ink/65">
                Môi trường: <code>{data.posture.environment}</code> · DEMO_MODE:{" "}
                {data.posture.demoMode ? "Bật" : "Tắt"}
              </p>
            </article>
          </section>

          {/* Thiết lập Passkey cho tài khoản quản trị */}
          <section className="rounded-3xl border border-line bg-paper p-5">
            <h2 className="mb-3 text-base font-bold text-ink">Thiết lập Passkey (WebAuthn) cho tài khoản quản trị</h2>
            <PasskeySetup />
          </section>

          {/* Ma trận phân quyền RBAC: Tách quyền xem vs quyền xử lý */}
          <section data-admin-tour="security-rbac" aria-labelledby="rbac-heading" className="space-y-3">
            <h2 id="rbac-heading" className="text-base font-bold text-ink">
              Ma trận phân quyền RBAC (Tách quyền Xem và quyền Xử lý)
            </h2>
            <div className="overflow-x-auto rounded-2xl border border-line bg-paper">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-line bg-surface/65 font-bold text-ink/70 uppercase">
                    <th className="px-4 py-3">Chức năng / Thao tác</th>
                    <th className="px-4 py-3 text-center">Quyền Xem (VIEWER)</th>
                    <th className="px-4 py-3 text-center">Quyền Xử lý (OPERATOR)</th>
                    <th className="px-4 py-3 text-center">Bắt buộc Step-up (Passkey/MFA)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {data.rbacMatrix.map((row) => (
                    <tr key={row.capability}>
                      <td className="px-4 py-3 font-medium text-ink">{row.capability}</td>
                      <td className="px-4 py-3 text-center">
                        {row.viewerAllowed ? (
                          <Check className="mx-auto h-4 w-4 text-primary-strong" aria-label="Được phép" />
                        ) : (
                          <X className="mx-auto h-4 w-4 text-brick-ink" aria-label="Bị chặn" />
                        )}
                      </td>
                      <td className="px-4 py-3 text-center">
                        {row.operatorAllowed ? (
                          <Check className="mx-auto h-4 w-4 text-primary-strong" aria-label="Được phép" />
                        ) : (
                          <X className="mx-auto h-4 w-4 text-brick-ink" aria-label="Cấm tuyệt đối" />
                        )}
                      </td>
                      <td className="px-4 py-3 text-center">
                        {row.stepUpRequired ? (
                          <span className="rounded-full bg-amber/20 px-2.5 py-0.5 font-semibold text-amber-ink">
                            Có (bước hai)
                          </span>
                        ) : (
                          <span className="text-ink/50">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Quản lý phiên đăng nhập quản trị */}
          <section data-admin-tour="security-sessions" aria-labelledby="sessions-heading" className="space-y-3">
            <h2 id="sessions-heading" className="text-base font-bold text-ink">
              Phiên đăng nhập quản trị ({data.sessions.length})
            </h2>

            {revokeTarget && (
              <div className="space-y-3 rounded-2xl border border-amber/40 bg-amber/12 p-4">
                <p className="text-sm font-bold text-ink">
                  Xác nhận thu hồi phiên của {revokeTarget.actorLabel} ({revokeTarget.ipMasked})
                </p>
                <label className="block text-xs font-semibold text-ink">
                  Lý do thu hồi phiên (bắt buộc lưu audit)
                  <input
                    type="text"
                    value={revokeReason}
                    onChange={(e) => setRevokeReason(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-line bg-white px-3 py-2 text-sm text-ink"
                  />
                </label>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={revokeReason.trim().length < 5}
                    onClick={() => setStepUpOpen(true)}
                    className="cursor-pointer rounded-full bg-brick px-4 py-2 text-xs font-semibold text-white hover:bg-brick-ink disabled:opacity-50"
                  >
                    Xác thực bước hai &amp; Thu hồi phiên
                  </button>
                  <button
                    type="button"
                    onClick={() => setRevokeTarget(null)}
                    className="cursor-pointer rounded-full border border-line bg-paper px-4 py-2 text-xs font-semibold text-ink"
                  >
                    Hủy
                  </button>
                </div>
              </div>
            )}

            {data.sessions.length === 0 ? (
              <div className="rounded-2xl border border-line bg-paper p-6 text-center text-sm text-ink/65">
                Chưa có phiên quản trị nào được ghi nhận.
              </div>
            ) : (
              <div className="overflow-x-auto rounded-2xl border border-line bg-paper">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-line bg-surface/65 font-bold text-ink/70 uppercase">
                      <th className="px-4 py-3">Tài khoản / Quyền</th>
                      <th className="px-4 py-3">IP (đã che) / Phương thức</th>
                      <th className="px-4 py-3">Trình duyệt</th>
                      <th className="px-4 py-3">Tạo lúc / Hết hạn</th>
                      <th className="px-4 py-3">Trạng thái</th>
                      <th className="px-4 py-3 text-right">Thao tác</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {data.sessions.map((s) => (
                      <tr key={s.id}>
                        <td className="px-4 py-3">
                          <div className="font-bold text-ink">
                            {s.actorLabel} {s.isCurrent ? "(Phiên hiện tại)" : ""}
                          </div>
                          <div className="text-[11px] text-ink/60">{s.adminScope}</div>
                        </td>
                        <td className="px-4 py-3 font-mono">
                          <div>{s.ipMasked}</div>
                          <div className="text-[11px] text-ink/60">{s.authMethod}</div>
                        </td>
                        <td className="max-w-xs truncate px-4 py-3 text-ink/75" title={s.userAgent}>
                          {s.userAgent}
                        </td>
                        <td className="tabular px-4 py-3 text-ink/70 whitespace-nowrap">
                          <div>{formatDateTime(s.createdAt)}</div>
                          <div className="text-[11px] text-ink/55">Hết hạn: {formatDateTime(s.expiresAt)}</div>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          {s.revokedAt ? (
                            <div>
                              <span className="rounded-full bg-brick/10 px-2 py-0.5 font-semibold text-brick-ink">
                                Đã thu hồi
                              </span>
                              {s.revokeReason && (
                                <p className="mt-1 max-w-xs text-[11px] text-ink/60">{s.revokeReason}</p>
                              )}
                            </div>
                          ) : s.isActive ? (
                            <span className="rounded-full bg-primary/10 px-2 py-0.5 font-semibold text-primary-strong">
                              Đang hoạt động
                            </span>
                          ) : (
                            <span className="rounded-full bg-surface px-2 py-0.5 font-semibold text-ink/60">
                              Hết hạn
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          {s.isActive && canOperate ? (
                            <button
                              type="button"
                              onClick={() => startRevoke(s)}
                              className="cursor-pointer rounded-full border border-brick/40 px-3 py-1.5 font-semibold text-brick-ink hover:bg-brick/10"
                            >
                              Thu hồi phiên
                            </button>
                          ) : (
                            <span className="text-ink/45">—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}

      <AdminStepUpDialog
        open={stepUpOpen}
        action="ADMIN_REVOKE_SESSION"
        title="Xác thực bước hai để thu hồi phiên"
        description="Thu hồi phiên quản trị là thao tác bảo mật nhạy cảm. Vui lòng xác thực bằng Passkey hoặc OTP quản trị."
        onCancel={() => setStepUpOpen(false)}
        onVerified={(token) => void executeRevoke(token)}
      />
    </div>
  );
}
