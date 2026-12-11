"use client";

import { useRef, useState, type FormEvent } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { useGSAP } from "@gsap/react";
import gsap from "gsap";
import { logoutServerAction } from "@/components/app/session-actions";
import { RentFlowLogo } from "@/components/shared/RentFlowLogo";

gsap.registerPlugin(useGSAP);

function adminDestination(next: string | null) {
  if (!next || !/^\/admin(?:[/?#]|$)/.test(next) || /[\\\s]/.test(next)) return "/admin";

  const target = new URL(next, window.location.origin);
  if (
    target.origin !== window.location.origin ||
    !/^\/admin(?:\/|$)/.test(target.pathname) ||
    /%2f|%5c/i.test(target.pathname) ||
    /^\/admin\/dang-nhap(?:\/|$)/.test(target.pathname)
  ) {
    return "/admin";
  }

  return target.pathname + target.search + target.hash;
}

async function authenticate(
  endpoint: "otp/request" | "otp/verify" | "admin/password" | "admin/demo-quick",
  payload: Record<string, string>,
) {
  const response = await fetch(`/api/auth/${endpoint}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const result = (await response.json().catch(() => null)) as {
    data?: { user?: { role: string } };
    error?: { message?: string };
  } | null;
  if (!response.ok) throw new Error(result?.error?.message ?? "Không thể xác thực. Vui lòng thử lại.");
  return result?.data;
}

const fieldClass =
  "mt-1.5 w-full rounded-xl border border-ink/14 bg-white px-3.5 py-2.5 text-[15px] text-ink transition-[border-color,box-shadow] duration-150 placeholder:text-ink/35 hover:border-ink/28 focus:border-primary focus:ring-3 focus:ring-primary/14 focus:outline-none aria-invalid:border-brick";

type DemoAutofillConfig = {
  operatorPhone: string;
  viewerPhone: string;
  otp: string;
};

export function AdminLoginForm({
  passwordEnabled,
  demoQuickEnabled = false,
  demoAutofill = null,
}: {
  passwordEnabled: boolean;
  demoQuickEnabled?: boolean;
  demoAutofill?: DemoAutofillConfig | null;
}) {
  const searchParams = useSearchParams();
  const cardRef = useRef<HTMLElement>(null);
  const phoneRef = useRef<HTMLInputElement>(null);
  const otpRef = useRef<HTMLInputElement>(null);
  const submittingRef = useRef(false);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [phone, setPhone] = useState(demoAutofill?.operatorPhone ?? "");
  const [code, setCode] = useState(demoAutofill?.otp ?? "");
  const [step, setStep] = useState<"phone" | "otp">("phone");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  useGSAP(
    () => {
      const media = gsap.matchMedia();
      media.add("(prefers-reduced-motion: no-preference)", () => {
        gsap.from(cardRef.current, { opacity: 0, y: 12, duration: 0.36, ease: "power2.out" });
      });
      return () => media.revert();
    },
    { scope: cardRef },
  );

  const enterOtp = step === "otp";

  function changePhone() {
    setStep("phone");
    setError("");
    setCode(demoAutofill?.otp ?? "");
    requestAnimationFrame(() => phoneRef.current?.focus());
  }

  async function quickLogin(scope: "OPERATOR" | "VIEWER") {
    if (!demoQuickEnabled || submittingRef.current) return;
    submittingRef.current = true;
    setError("");
    setPending(true);
    let redirecting = false;
    try {
      const result = await authenticate("admin/demo-quick", { scope });
      if (result?.user?.role !== "ADMIN_DEMO") {
        setError("Tài khoản này không có quyền quản trị");
        await logoutServerAction();
        return;
      }
      window.location.replace(adminDestination(searchParams.get("next")));
      redirecting = true;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Có lỗi xảy ra. Vui lòng thử lại.");
    } finally {
      if (!redirecting) {
        setPending(false);
        submittingRef.current = false;
      }
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submittingRef.current) return;

    submittingRef.current = true;
    setError("");
    setPending(true);
    let redirecting = false;

    try {
      if (!passwordEnabled && !enterOtp) {
        await authenticate("otp/request", { phone });
        const cleanPhone = phone.trim();
        if (
          demoAutofill &&
          (cleanPhone === demoAutofill.operatorPhone || cleanPhone === demoAutofill.viewerPhone)
        ) {
          setCode(demoAutofill.otp);
        } else {
          setCode("");
        }
        setStep("otp");
        requestAnimationFrame(() => otpRef.current?.focus());
        return;
      }

      const result = passwordEnabled
        ? await authenticate("admin/password", { username, password })
        : await authenticate("otp/verify", { phone, code });
      if (result?.user?.role !== "ADMIN_DEMO") {
        setError("Tài khoản này không có quyền quản trị");
        setCode("");
        await logoutServerAction();
        return;
      }

      window.location.replace(adminDestination(searchParams.get("next")));
      redirecting = true;
    } catch (error) {
      setError(error instanceof Error ? error.message : "Có lỗi xảy ra. Vui lòng thử lại.");
    } finally {
      if (!redirecting) {
        setPending(false);
        submittingRef.current = false;
      }
    }
  }

  return (
    <section
      ref={cardRef}
      aria-labelledby="admin-login-heading"
      className="w-full max-w-[26.5rem] rounded-[24px] border border-ink/[0.09] bg-white/95 p-7 shadow-[0_24px_64px_-28px_rgba(20,33,61,0.16),0_1px_2px_rgba(20,33,61,0.04)] backdrop-blur-md sm:p-9"
    >
      <RentFlowLogo size="md" section="Quản trị" />

      <div className="mt-7">
        <h1
          id="admin-login-heading"
          className="text-[1.625rem] leading-tight font-extrabold tracking-[-0.025em] text-ink"
        >
          Đăng nhập quản trị
        </h1>
        <p className="mt-1.5 text-sm leading-relaxed text-ink/55">
          {passwordEnabled
            ? "Truy cập bảng điều khiển vận hành và kiểm soát tài chính."
            : enterOtp
              ? "Nhập mã OTP để xác minh phiên quản trị."
              : "Chọn nhanh vai trò quản trị hoặc đăng nhập bằng số điện thoại."}
        </p>
      </div>

      {demoQuickEnabled && (
        <div className="mt-6 space-y-2">
          <button
            type="button"
            disabled={pending}
            onClick={() => void quickLogin("OPERATOR")}
            className="group flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl border border-ink/12 bg-white px-4 py-3 text-left transition-[border-color,background-color,transform] duration-150 hover:border-primary/50 hover:bg-[#F7FBF9] active:scale-[0.99] disabled:cursor-wait disabled:opacity-60"
          >
            <span className="min-w-0">
              <strong className="block text-sm font-semibold text-ink">Admin vận hành</strong>
              <span className="mt-0.5 block font-mono text-xs text-ink/50">0900000004 · Toàn quyền</span>
            </span>
            <ArrowRight
              size={16}
              aria-hidden="true"
              className="shrink-0 text-ink/40 transition-[transform,color] duration-150 group-hover:translate-x-0.5 group-hover:text-primary-strong"
            />
          </button>

          <button
            type="button"
            disabled={pending}
            onClick={() => void quickLogin("VIEWER")}
            className="group flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl border border-ink/12 bg-white px-4 py-3 text-left transition-[border-color,background-color,transform] duration-150 hover:border-ink/30 hover:bg-[#FAF9F5] active:scale-[0.99] disabled:cursor-wait disabled:opacity-60"
          >
            <span className="min-w-0">
              <strong className="block text-sm font-semibold text-ink">Admin chỉ xem</strong>
              <span className="mt-0.5 block font-mono text-xs text-ink/50">0900000005 · Kiểm toán</span>
            </span>
            <ArrowRight
              size={16}
              aria-hidden="true"
              className="shrink-0 text-ink/40 transition-[transform,color] duration-150 group-hover:translate-x-0.5 group-hover:text-ink"
            />
          </button>
        </div>
      )}

      {demoQuickEnabled && (
        <div className="my-6 flex items-center gap-3" aria-hidden="true">
          <span className="h-px flex-1 bg-ink/8" />
          <span className="text-[11px] font-medium text-ink/40">hoặc</span>
          <span className="h-px flex-1 bg-ink/8" />
        </div>
      )}

      <form className={demoQuickEnabled ? "" : "mt-7"} method="post" onSubmit={submit} aria-busy={pending}>
        {passwordEnabled ? (
          <div className="space-y-4">
            <label className="block text-xs font-semibold text-ink/75">
              Tên tài khoản
              <input
                name="username"
                className={fieldClass}
                placeholder="admin"
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                maxLength={64}
                required
                readOnly={pending}
                value={username}
                onChange={(event) => setUsername(event.target.value)}
              />
            </label>
            <label className="block text-xs font-semibold text-ink/75">
              Mật khẩu
              <input
                name="password"
                type="password"
                placeholder="••••••••"
                className={fieldClass}
                autoComplete="current-password"
                maxLength={128}
                required
                readOnly={pending}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
            </label>
          </div>
        ) : enterOtp ? (
          <div>
            <label htmlFor="admin-otp" className="block text-xs font-semibold text-ink/75">
              Mã OTP
            </label>
            <input
              ref={otpRef}
              id="admin-otp"
              className={`${fieldClass} font-mono tracking-[0.28em]`}
              type="password"
              autoComplete="one-time-code"
              spellCheck={false}
              aria-describedby={error ? "admin-login-error" : undefined}
              aria-invalid={Boolean(error)}
              minLength={6}
              size={8}
              maxLength={32}
              required
              readOnly={pending}
              value={code}
              onChange={(event) => setCode(event.target.value.trim())}
            />
          </div>
        ) : (
          <div>
            <label htmlFor="admin-phone" className="block text-xs font-semibold text-ink/75">
              Số điện thoại
            </label>
            <input
              ref={phoneRef}
              id="admin-phone"
              className={`${fieldClass} font-mono tabular-nums`}
              type="tel"
              placeholder="0900000004"
              autoComplete="tel"
              aria-describedby={error ? "admin-login-error" : undefined}
              aria-invalid={Boolean(error)}
              minLength={8}
              maxLength={15}
              pattern="[0-9+]{8,15}"
              required
              readOnly={pending}
              value={phone}
              onChange={(event) => setPhone(event.target.value.trim())}
            />
          </div>
        )}

        {error && (
          <p
            id="admin-login-error"
            role="alert"
            className="mt-3 rounded-xl border border-brick/20 bg-brick/8 px-3.5 py-2.5 text-xs font-medium text-brick-ink"
          >
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={pending}
          className="group mt-5 flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-ink px-4 text-sm font-semibold text-white transition-[background-color,transform] duration-150 hover:bg-[#1e2f54] active:scale-[0.99] disabled:cursor-wait disabled:opacity-65"
        >
          <span>
            {pending
              ? "Đang xác minh…"
              : passwordEnabled
                ? "Đăng nhập"
                : enterOtp
                  ? "Xác nhận đăng nhập"
                  : "Yêu cầu mã OTP"}
          </span>
          {!pending && (
            <ArrowRight
              size={15}
              aria-hidden="true"
              className="transition-transform duration-150 group-hover:translate-x-0.5"
            />
          )}
        </button>

        {enterOtp && (
          <button
            type="button"
            onClick={changePhone}
            disabled={pending}
            className="mt-2.5 w-full cursor-pointer rounded-xl py-2 text-xs font-medium text-ink/60 transition-colors hover:bg-ink/5 hover:text-ink disabled:opacity-60"
          >
            Đổi số điện thoại
          </button>
        )}
      </form>

      <div className="mt-7 flex items-center justify-between gap-2 border-t border-ink/8 pt-4 text-xs font-medium text-ink/55">
        <Link href="/" className="inline-flex items-center gap-1.5 transition-colors hover:text-ink">
          <ArrowLeft size={13} aria-hidden="true" /> Trang chủ
        </Link>
        <Link href="/dang-nhap" className="transition-colors hover:text-primary-strong">
          Cổng Chủ nhà / Người thuê →
        </Link>
      </div>
    </section>
  );
}
