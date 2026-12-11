import { cookies } from "next/headers";
import type { UserRole } from "@/domain/dto";
import { auditSession } from "@/lib/admin/server/activity";
import {
  DEMO_SESSION_COOKIE,
  LEGACY_DEMO_COOKIES,
  createDemoSessionToken,
  createSessionToken,
  demoSessionCookieOptions,
  verifyDemoSessionToken,
} from "./demo-session";

async function writeSessionCookie(token: string | null): Promise<boolean> {
  if (!token) return false;
  try {
    const store = await cookies();
    store.set(DEMO_SESSION_COOKIE, token, demoSessionCookieOptions());
    for (const legacy of LEGACY_DEMO_COOKIES) store.delete(legacy);
    return true;
  } catch {
    // Ngoài ngữ cảnh request (unit test)
    return false;
  }
}

/** Đặt phiên sau khi server đã xác thực người dùng bằng OTP hoặc Passkey. */
export async function setSessionCookie(userId: string, role: UserRole, jti?: string): Promise<boolean> {
  return writeSessionCookie(createSessionToken(userId, role, Date.now(), jti));
}

/**
 * Đăng nhập nhanh tài khoản demo. Trả false (không đặt gì) nếu DEMO_MODE tắt,
 * tài khoản không thuộc allowlist demo, thiếu secret hoặc không ở ngữ cảnh request.
 */
export async function setDemoSessionCookie(userId: string): Promise<boolean> {
  return writeSessionCookie(createDemoSessionToken(userId));
}

export async function clearDemoSessionCookie(): Promise<void> {
  try {
    const store = await cookies();
    const session = verifyDemoSessionToken(store.get(DEMO_SESSION_COOKIE)?.value);
    store.delete(DEMO_SESSION_COOKIE);
    for (const legacy of LEGACY_DEMO_COOKIES) store.delete(legacy);
    if (session) await auditSession(session.uid, "LOGOUT");
  } catch {
    // Ngoài ngữ cảnh request
  }
}
