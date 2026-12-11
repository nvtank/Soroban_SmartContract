"use client";

import React, { useState, useEffect, Suspense, useCallback } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { useSession } from "@/components/app/session-context";
import { RentFlowLogo } from "@/components/shared/RentFlowLogo";
import { AntigravityBackdrop } from "@/components/auth/AntigravityBackdrop";

function sanitizeInternalPath(url: string | null | undefined): string {
  if (!url) return "/app";
  if (url.startsWith("/") && !url.startsWith("//") && !url.includes("://") && !url.includes("\\")) {
    return url;
  }
  return "/app";
}

const DEMO_PHONE_MAP: Record<string, { phone: string; role: "LANDLORD" | "TENANT" }> = {
  landlord: { phone: "0900000001", role: "LANDLORD" },
  tenant: { phone: "0900000002", role: "TENANT" },
  tenant1: { phone: "0900000002", role: "TENANT" },
  tenant2: { phone: "0900000003", role: "TENANT" },
};

function LoginContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { loginAs, setUser, isMock } = useSession();

  const demoParam = searchParams.get("demo");
  const initialRole =
    demoParam === "tenant" || demoParam === "tenant1" || demoParam === "tenant2"
      ? "TENANT"
      : "LANDLORD";
  const initialPhone =
    demoParam === "tenant2"
      ? "0900000003"
      : demoParam === "tenant" || demoParam === "tenant1"
        ? "0900000002"
        : "0900000001";

  const [role, setRoleTab] = useState<"LANDLORD" | "TENANT">(initialRole);
  const [phone, setPhone] = useState(initialPhone);
  const [otp, setOtp] = useState("");
  const [step, setStep] = useState<"phone" | "otp">("phone");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);

  const executeLogin = useCallback(
    async (targetPhone: string, targetCode: string, targetRole: "LANDLORD" | "TENANT" | "ADMIN_DEMO") => {
      setLoading(true);
      setError(null);
      setInfoMessage(null);

      try {
        if (isMock) {
          const userKey =
            targetPhone === "0900000001"
              ? targetRole === "ADMIN_DEMO"
                ? "admin"
                : "landlord"
              : targetPhone === "0900000003"
                ? "tenant2"
                : "tenant1";
          await loginAs(userKey);
          const next = sanitizeInternalPath(searchParams.get("next"));
          router.push(next);
          return;
        }

        const res = await fetch("/api/auth/otp/verify", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            phone: targetPhone,
            code: targetCode,
            role: targetRole,
          }),
        });

        const json = await res.json().catch(() => ({}));
        if (!res.ok || json.error) {
          throw new Error(json.error?.message || "Xác thực OTP thất bại");
        }

        if (json.data?.user) {
          setUser(json.data.user);
        }

        const next = sanitizeInternalPath(searchParams.get("next"));
        if (typeof window !== "undefined") {
          window.location.href = next;
        } else {
          router.push(next);
        }
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : "Đăng nhập không thành công");
      } finally {
        setLoading(false);
      }
    },
    [isMock, loginAs, router, searchParams, setUser],
  );

  useEffect(() => {
    const demo = searchParams.get("demo");
    if (demo && DEMO_PHONE_MAP[demo]) {
      const config = DEMO_PHONE_MAP[demo];
      const timer = setTimeout(() => {
        executeLogin(config.phone, "123456", config.role);
      }, 0);
      return () => clearTimeout(timer);
    }
  }, [searchParams, executeLogin]);

  const handleRequestOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoMessage(null);

    const cleanPhone = phone.trim();
    if (!cleanPhone || cleanPhone.length < 8) {
      setError("Số điện thoại không hợp lệ (tối thiểu 8 chữ số).");
      return;
    }

    setLoading(true);
    try {
      if (isMock) {
        setTimeout(() => {
          setLoading(false);
          setStep("otp");
          setOtp("123456");
        }, 300);
        return;
      }

      const res = await fetch("/api/auth/otp/request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: cleanPhone, role }),
      });

      const json = await res.json().catch(() => ({}));
      if (!res.ok || json.error) {
        throw new Error(json.error?.message || "Không thể tạo mã OTP");
      }

      setStep("otp");
      setInfoMessage(json.data?.message || "Mã OTP mô phỏng đã sẵn sàng.");
      if (cleanPhone === "0900000001" || cleanPhone === "0900000002" || cleanPhone === "0900000003") {
        setOtp("123456");
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Lỗi gửi yêu cầu OTP");
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!otp || otp.trim().length < 4) {
      setError("Vui lòng nhập mã xác thực OTP.");
      return;
    }
    await executeLogin(phone.trim(), otp.trim(), role);
  };

  const handleQuickDemo = (userKey: "landlord" | "tenant1" | "tenant2") => {
    const config = DEMO_PHONE_MAP[userKey];
    if (config) {
      executeLogin(config.phone, "123456", config.role);
    }
  };

  return (
    <main className="relative grid min-h-dvh flex-1 place-items-center overflow-x-clip px-4 py-10 sm:px-6">
      <AntigravityBackdrop />

      <section className="relative z-10 w-full max-w-[26.5rem] rounded-[24px] border border-ink/[0.09] bg-white/95 p-7 shadow-[0_24px_64px_-28px_rgba(20,33,61,0.16),0_1px_2px_rgba(20,33,61,0.04)] backdrop-blur-md sm:p-9">
        <Link href="/" aria-label="RentFlow - Về trang chủ" className="inline-flex items-center">
          <RentFlowLogo size="md" />
        </Link>

        <div className="mt-7">
          <h1 className="text-[1.625rem] leading-tight font-extrabold tracking-[-0.025em] text-ink">
            Đăng nhập tài khoản
          </h1>
          <p className="mt-1.5 text-sm leading-relaxed text-ink/55">
            Chọn nhanh tài khoản hoặc đăng nhập bằng số điện thoại.
          </p>
        </div>

        {/* Lối vào nhanh tài khoản */}
        <div className="mt-6 space-y-2">
          <button
            type="button"
            onClick={() => handleQuickDemo("landlord")}
            disabled={loading}
            className="group flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl border border-ink/12 bg-white px-4 py-3 text-left transition-[border-color,background-color,transform] duration-150 hover:border-primary/50 hover:bg-[#F7FBF9] active:scale-[0.99] disabled:opacity-50"
          >
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold text-ink">Chủ nhà · Nguyễn Văn An</div>
              <div className="mt-0.5 font-mono text-xs text-ink/50">0900000001</div>
            </div>
            <ArrowRight
              size={16}
              aria-hidden="true"
              className="shrink-0 text-ink/40 transition-[transform,color] duration-150 group-hover:translate-x-0.5 group-hover:text-primary-strong"
            />
          </button>

          <button
            type="button"
            onClick={() => handleQuickDemo("tenant1")}
            disabled={loading}
            className="group flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl border border-ink/12 bg-white px-4 py-3 text-left transition-[border-color,background-color,transform] duration-150 hover:border-ink/30 hover:bg-[#FAF9F5] active:scale-[0.99] disabled:opacity-50"
          >
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold text-ink">Người thuê 1 · Trần Thị Bình</div>
              <div className="mt-0.5 font-mono text-xs text-ink/50">0900000002</div>
            </div>
            <ArrowRight
              size={16}
              aria-hidden="true"
              className="shrink-0 text-ink/40 transition-[transform,color] duration-150 group-hover:translate-x-0.5 group-hover:text-ink"
            />
          </button>

          <button
            type="button"
            onClick={() => handleQuickDemo("tenant2")}
            disabled={loading}
            className="group flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl border border-ink/12 bg-white px-4 py-3 text-left transition-[border-color,background-color,transform] duration-150 hover:border-ink/30 hover:bg-[#FAF9F5] active:scale-[0.99] disabled:opacity-50"
          >
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold text-ink">Người thuê 2 · Lê Văn Cường</div>
              <div className="mt-0.5 font-mono text-xs text-ink/50">0900000003</div>
            </div>
            <ArrowRight
              size={16}
              aria-hidden="true"
              className="shrink-0 text-ink/40 transition-[transform,color] duration-150 group-hover:translate-x-0.5 group-hover:text-ink"
            />
          </button>
        </div>

        <div className="my-6 flex items-center gap-3" aria-hidden="true">
          <span className="h-px flex-1 bg-ink/8" />
          <span className="text-[11px] font-medium text-ink/40">hoặc</span>
          <span className="h-px flex-1 bg-ink/8" />
        </div>

        <div className="space-y-4">
          {/* Chọn vai trò */}
          <div className="grid grid-cols-2 rounded-xl border border-ink/10 bg-[#F6F4EF] p-1 text-xs font-semibold">
            <button
              type="button"
              onClick={() => {
                setRoleTab("LANDLORD");
                setPhone("0900000001");
                setStep("phone");
              }}
              className={`cursor-pointer rounded-lg py-2 transition-[background-color,color,box-shadow] duration-150 ${
                role === "LANDLORD"
                  ? "bg-white font-semibold text-ink shadow-[0_1px_2px_rgba(20,33,61,0.08)]"
                  : "text-ink/55 hover:text-ink"
              }`}
            >
              Chủ nhà
            </button>
            <button
              type="button"
              onClick={() => {
                setRoleTab("TENANT");
                setPhone("0900000002");
                setStep("phone");
              }}
              className={`cursor-pointer rounded-lg py-2 transition-[background-color,color,box-shadow] duration-150 ${
                role === "TENANT"
                  ? "bg-white font-semibold text-ink shadow-[0_1px_2px_rgba(20,33,61,0.08)]"
                  : "text-ink/55 hover:text-ink"
              }`}
            >
              Người thuê
            </button>
          </div>

          {infoMessage && (
            <div role="status" className="rounded-xl border border-primary/20 bg-primary/8 px-3.5 py-2.5 text-xs font-medium text-primary-strong">
              {infoMessage}
            </div>
          )}

          {error && (
            <div role="alert" className="rounded-xl border border-brick/20 bg-brick/8 px-3.5 py-2.5 text-xs font-medium text-brick-ink">
              {error}
            </div>
          )}

          {step === "phone" ? (
            <form onSubmit={handleRequestOtp} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-ink/75">
                  Số điện thoại
                </label>
                <input
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="0900000001"
                  className="mt-1.5 w-full rounded-xl border border-ink/14 bg-white px-3.5 py-2.5 font-mono text-[15px] text-ink transition-[border-color,box-shadow] duration-150 hover:border-ink/28 focus:border-primary focus:ring-3 focus:ring-primary/14 focus:outline-none"
                  required
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                className="group flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-ink px-4 text-sm font-semibold text-white transition-[background-color,transform] duration-150 hover:bg-[#1e2f54] active:scale-[0.99] disabled:opacity-50"
              >
                <span>{loading ? "Đang gửi mã…" : "Nhận mã xác thực OTP"}</span>
                {!loading && (
                  <ArrowRight
                    size={15}
                    aria-hidden="true"
                    className="transition-transform duration-150 group-hover:translate-x-0.5"
                  />
                )}
              </button>
            </form>
          ) : (
            <form onSubmit={handleVerifyOtp} className="space-y-3.5">
              <div>
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-ink/75">
                    Mã OTP
                  </label>
                  <button
                    type="button"
                    onClick={() => setStep("phone")}
                    className="cursor-pointer text-xs font-medium text-primary-strong hover:underline"
                  >
                    Đổi SĐT
                  </button>
                </div>
                <input
                  type="text"
                  inputMode="numeric"
                  value={otp}
                  onChange={(e) => setOtp(e.target.value)}
                  maxLength={6}
                  placeholder="123456"
                  className="mt-1.5 w-full rounded-xl border border-ink/14 bg-white px-3.5 py-2.5 text-center font-mono text-lg tracking-[0.28em] text-ink transition-[border-color,box-shadow] duration-150 hover:border-ink/28 focus:border-primary focus:ring-3 focus:ring-primary/14 focus:outline-none"
                  required
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                className="group flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-ink px-4 text-sm font-semibold text-white transition-[background-color,transform] duration-150 hover:bg-[#1e2f54] active:scale-[0.99] disabled:opacity-50"
              >
                <span>{loading ? "Đang xác thực…" : "Xác nhận & Vào ứng dụng"}</span>
                {!loading && (
                  <ArrowRight
                    size={15}
                    aria-hidden="true"
                    className="transition-transform duration-150 group-hover:translate-x-0.5"
                  />
                )}
              </button>
            </form>
          )}
        </div>

        <div className="mt-7 flex items-center justify-between gap-2 border-t border-ink/8 pt-4 text-xs font-medium text-ink/55">
          <Link href="/app/khoi-phuc" className="transition-colors hover:text-ink">
            Khôi phục tài khoản
          </Link>
          <Link href="/admin/dang-nhap" className="transition-colors hover:text-primary-strong">
            Cổng Quản trị →
          </Link>
        </div>
      </section>
    </main>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center text-sm text-ink/50">
          Đang tải…
        </div>
      }
    >
      <LoginContent />
    </Suspense>
  );
}
