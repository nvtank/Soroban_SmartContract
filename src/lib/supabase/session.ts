import { cookies } from "next/headers";
import type { SessionUser } from "@/domain/dto";
import { ApiError } from "@/lib/api/http";
import { touchActivity } from "@/lib/admin/server/activity";
import { createServerSupabase } from "./server";
import { createAdminSupabase } from "./admin";
import { DEMO_SESSION_COOKIE, verifyDemoSessionToken } from "./demo-session";

export async function getOptionalUser(): Promise<SessionUser | null> {
  const admin = createAdminSupabase();

  // 1. Check standard Supabase session
  try {
    const supabase = await createServerSupabase();
    const {
      data: { user },
      error,
    } = await supabase.auth.getUser();

    if (!error && user) {
      const { data: profile } = await admin
        .from("profiles")
        .select("id, role, full_name, phone, account_status, admin_scope")
        .eq("id", user.id)
        .maybeSingle();

      if (profile) {
        if (profile.account_status === "LOCKED") return null;
        return {
          id: profile.id,
          role: profile.role,
          fullName: profile.full_name,
          phone: profile.phone,
          adminScope: profile.admin_scope ?? (profile.role === "ADMIN_DEMO" ? "OPERATOR" : "NONE"),
          accountStatus: profile.account_status ?? "ACTIVE",
        };
      }

      return {
        id: user.id,
        role: "TENANT",
        fullName: user.user_metadata?.full_name ?? null,
        phone: user.phone ?? null,
        adminScope: "NONE",
        accountStatus: "ACTIVE",
      };
    }
  } catch {
    // Proceed to check fallback/demo headers
  }

  // 2. Phiên RentFlow: cookie do server ký HMAC sau khi xác thực OTP/Passkey.
  // Tài khoản demo chỉ hợp lệ khi DEMO_MODE=true (kiểm tra trong verifyDemoSessionToken).
  // Cookie hoặc header không ký KHÔNG bao giờ được tin.
  try {
    const cookieStore = await cookies();
    const session = verifyDemoSessionToken(cookieStore.get(DEMO_SESSION_COOKIE)?.value);
    if (session) {
      if (session.jti && session.role === "ADMIN_DEMO") {
        const { data: tracked } = await admin
          .from("admin_sessions")
          .select("revoked_at")
          .eq("session_jti", session.jti)
          .maybeSingle();
        if (tracked?.revoked_at) return null;
      }

      const { data: profile } = await admin
        .from("profiles")
        .select("id, role, full_name, phone, account_status, admin_scope")
        .eq("id", session.uid)
        .maybeSingle();

      // Vai trò trong DB phải khớp vai trò đã ký và tài khoản không bị khóa
      if (profile && profile.role === session.role && profile.account_status !== "LOCKED") {
        return {
          id: profile.id,
          role: profile.role,
          fullName: profile.full_name,
          phone: profile.phone,
          adminScope: profile.admin_scope ?? (profile.role === "ADMIN_DEMO" ? "OPERATOR" : "NONE"),
          accountStatus: profile.account_status ?? "ACTIVE",
        };
      }
    }
  } catch {
    // Ngoài ngữ cảnh request
  }

  return null;
}

export async function requireUser(): Promise<SessionUser> {
  const user = await getOptionalUser();
  if (!user) {
    throw new ApiError("UNAUTHENTICATED");
  }
  await touchActivity(user.id);
  return user;
}
