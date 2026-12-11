"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { startAuthentication } from "@simplewebauthn/browser";
import { Fingerprint, KeyRound, ShieldAlert, X } from "lucide-react";

type AdminStepUpAction = "ADMIN_LOCK_USER" | "ADMIN_REVOKE_SESSION" | "ADMIN_UPDATE_ROLE";

export function AdminStepUpDialog({
  open,
  action,
  title,
  description,
  onCancel,
  onVerified,
}: {
  open: boolean;
  action: AdminStepUpAction;
  title: string;
  description: string;
  onCancel: () => void;
  onVerified: (stepUpToken: string) => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [method, setMethod] = useState<"passkey" | "otp">("otp");
  const [otpCode, setOtpCode] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  async function verifyPasskey() {
    setPending(true);
    setError(null);
    try {
      const optRes = await fetch("/api/auth/passkey/auth/options", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
      });
      const optJson = (await optRes.json().catch(() => null)) as {
        data?: { options?: Parameters<typeof startAuthentication>[0]["optionsJSON"] };
        error?: { message?: string };
      } | null;
      if (!optRes.ok || !optJson?.data?.options) {
        throw new Error(
          optJson?.error?.message ?? "Chưa có Passkey nào được đăng ký. Bạn có thể chuyển sang tab OTP mô phỏng.",
        );
      }
      const credential = await startAuthentication({ optionsJSON: optJson.data.options });
      const res = await fetch("/api/auth/step-up", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ method: "passkey", action, credential }),
      });
      const json = (await res.json().catch(() => null)) as {
        data?: { stepUpToken: string };
        error?: { message?: string };
      } | null;
      if (!res.ok || !json?.data?.stepUpToken) {
        throw new Error(json?.error?.message ?? "Xác thực Passkey thất bại.");
      }
      onVerified(json.data.stepUpToken);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không thể xác thực bằng Passkey.");
    } finally {
      setPending(false);
    }
  }

  async function submitOtp(e: FormEvent) {
    e.preventDefault();
    if (!otpCode.trim()) {
      setError("Vui lòng nhập mã OTP quản trị.");
      return;
    }
    setPending(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/step-up", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ method: "otp", action, code: otpCode.trim() }),
      });
      const json = (await res.json().catch(() => null)) as {
        data?: { stepUpToken: string };
        error?: { message?: string };
      } | null;
      if (!res.ok || !json?.data?.stepUpToken) {
        throw new Error(json?.error?.message ?? "Mã xác thực không hợp lệ.");
      }
      onVerified(json.data.stepUpToken);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Xác thực bước hai thất bại.");
    } finally {
      setPending(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        if (!pending) onCancel();
      }}
      className="m-auto w-full max-w-md rounded-3xl border border-line bg-paper p-0 text-ink shadow-soft backdrop:bg-ink/45"
    >
      <div className="space-y-4 p-6">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-2xl bg-amber/20 text-amber-ink">
              <ShieldAlert className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <h2 id={titleId} className="text-lg font-bold text-ink">
                {title}
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-ink/70">{description}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={pending}
            aria-label="Đóng hộp thoại xác thực"
            className="grid size-9 shrink-0 cursor-pointer place-items-center rounded-xl hover:bg-surface"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2 rounded-2xl bg-surface p-1">
          <button
            type="button"
            onClick={() => {
              setMethod("otp");
              setError(null);
            }}
            className={`inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition-colors ${
              method === "otp" ? "bg-paper text-ink shadow-xs" : "text-ink/65 hover:text-ink"
            }`}
          >
            <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
            OTP quản trị (mô phỏng)
          </button>
          <button
            type="button"
            onClick={() => {
              setMethod("passkey");
              setError(null);
            }}
            className={`inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition-colors ${
              method === "passkey" ? "bg-paper text-ink shadow-xs" : "text-ink/65 hover:text-ink"
            }`}
          >
            <Fingerprint className="h-3.5 w-3.5" aria-hidden="true" />
            Passkey (WebAuthn)
          </button>
        </div>

        {method === "otp" ? (
          <form onSubmit={submitOtp} className="space-y-3">
            <div>
              <label htmlFor="admin-stepup-otp" className="block text-xs font-semibold text-ink">
                Mã OTP xác thực bước hai
              </label>
              <input
                id="admin-stepup-otp"
                type="password"
                autoComplete="one-time-code"
                required
                value={otpCode}
                onChange={(e) => setOtpCode(e.target.value)}
                placeholder="Nhập mã DEMO_ADMIN_OTP đang dùng"
                className="mt-1.5 w-full rounded-xl border border-line bg-white px-3.5 py-2.5 text-sm text-ink focus:border-primary focus:outline-none"
              />
              <p className="mt-1 text-[11px] text-ink/60">
                Chế độ demo dùng mã quản trị bí mật (`DEMO_ADMIN_OTP`) cấp mã dùng một lần (single-use) từ máy chủ.
              </p>
            </div>
            {error && (
              <p role="alert" className="rounded-xl bg-brick/10 px-3 py-2 text-xs font-medium text-brick-ink">
                {error}
              </p>
            )}
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={onCancel}
                disabled={pending}
                className="cursor-pointer rounded-full border border-line px-4 py-2 text-xs font-semibold text-ink hover:bg-surface"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={pending}
                className="cursor-pointer rounded-full bg-primary-strong px-4 py-2 text-xs font-semibold text-white hover:bg-primary disabled:opacity-60"
              >
                {pending ? "Đang xác minh…" : "Xác thực & tiếp tục"}
              </button>
            </div>
          </form>
        ) : (
          <div className="space-y-3">
            <p className="rounded-2xl border border-line bg-surface/65 p-3 text-xs leading-relaxed text-ink/75">
              Sử dụng thiết bị Passkey (WebAuthn) đã đăng ký trong mục <strong>Bảo mật &amp; Phiên</strong> để ký xác
              thực thao tác nhạy cảm này.
            </p>
            {error && (
              <p role="alert" className="rounded-xl bg-brick/10 px-3 py-2 text-xs font-medium text-brick-ink">
                {error}
              </p>
            )}
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={onCancel}
                disabled={pending}
                className="cursor-pointer rounded-full border border-line px-4 py-2 text-xs font-semibold text-ink hover:bg-surface"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={() => void verifyPasskey()}
                disabled={pending}
                className="cursor-pointer rounded-full bg-primary-strong px-4 py-2 text-xs font-semibold text-white hover:bg-primary disabled:opacity-60"
              >
                {pending ? "Đang chờ thiết bị…" : "Xác thực bằng Passkey"}
              </button>
            </div>
          </div>
        )}
      </div>
    </dialog>
  );
}
