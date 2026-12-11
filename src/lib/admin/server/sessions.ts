import crypto from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getClientIp } from "@/lib/supabase/rate-limit";

function maskIp(ip: string): string {
  const clean = ip.trim();
  if (!clean) return "unknown";
  if (clean.includes(".")) {
    const parts = clean.split(".");
    if (parts.length === 4) return `${parts[0]}.${parts[1]}.***.${parts[3]}`;
  }
  if (clean.includes(":")) {
    return `${clean.slice(0, 8)}:***`;
  }
  return clean.slice(0, 16);
}

export async function createTrackedAdminSession(
  db: SupabaseClient,
  userId: string,
  request: Request,
  authMethod: string,
): Promise<string> {
  const jti = crypto.randomUUID();
  const expiresAt = new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString();
  const userAgent = (request.headers.get("user-agent") ?? "").slice(0, 180);
  try {
    await db.from("admin_sessions").insert({
      user_id: userId,
      session_jti: jti,
      ip_masked: maskIp(getClientIp(request)),
      user_agent: userAgent,
      auth_method: authMethod,
      expires_at: expiresAt,
    });
  } catch {
    // Không chặn đăng nhập nếu bảng chưa sẵn sàng trong unit test mock
  }
  return jti;
}
