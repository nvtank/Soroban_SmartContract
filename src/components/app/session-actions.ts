"use server";

import type { SessionUser } from "@/domain/dto";
import { getOptionalUser } from "@/lib/supabase/session";
import { DEMO_USERS } from "@/lib/supabase/demo-accounts";
import { clearDemoSessionCookie, setDemoSessionCookie } from "@/lib/supabase/demo-session-cookie";
import { auditSession } from "@/lib/admin/server/activity";

export async function getServerSessionUser(): Promise<SessionUser | null> {
  return await getOptionalUser();
}

export async function logoutServerAction(): Promise<void> {
  await clearDemoSessionCookie();
}

export async function switchDemoUserAction(
  userKey: "landlord" | "tenant1" | "tenant2",
): Promise<SessionUser | null> {
  if (process.env.DEMO_MODE !== "true") {
    return null;
  }

  // Chỉ cho phép chuyển nhanh giữa các tài khoản người dùng demo công khai (Chủ nhà / Người thuê).
  // Tài khoản quản trị ADMIN_DEMO bắt buộc đăng nhập qua luồng xác thực quản trị riêng có theo dõi admin_sessions.
  const accounts = {
    landlord: DEMO_USERS.LANDLORD,
    tenant1: DEMO_USERS.TENANT_1,
    tenant2: DEMO_USERS.TENANT_2,
  } as const;

  const target = accounts[userKey];
  if (!target) return null;

  const issued = await setDemoSessionCookie(target.id);
  if (!issued) return null;

  await auditSession(target.id, "LOGIN");
  return await getOptionalUser();
}
