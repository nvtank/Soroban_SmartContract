import { z } from "zod";
import { auditSession } from "@/lib/admin/server/activity";
import { createTrackedAdminSession } from "@/lib/admin/server/sessions";
import { ApiError, ok, parseJson, withApi } from "@/lib/api/http";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { setSessionCookie } from "@/lib/supabase/demo-session-cookie";
import { getClientIp } from "@/lib/supabase/rate-limit";

const quickSchema = z.object({
  scope: z.enum(["OPERATOR", "VIEWER"]).default("OPERATOR"),
});

/**
 * Đăng nhập nhanh cho tài khoản quản trị demo (chỉ hoạt động khi DEMO_MODE=true).
 * Không bao giờ gửi DEMO_ADMIN_OTP hay hash mật khẩu xuống trình duyệt;
 * xác thực và cấp phiên ký hoàn toàn ở phía máy chủ, có giới hạn tần suất và ghi nhật ký.
 */
export const POST = withApi(async (request: Request) => {
  if (process.env.DEMO_MODE !== "true") {
    throw new ApiError("NOT_FOUND");
  }

  const origin = request.headers.get("origin");
  if (origin) {
    try {
      const reqOrigin = new URL(request.url).origin;
      if (origin !== reqOrigin) {
        throw new ApiError("FORBIDDEN", undefined, "Origin không hợp lệ.");
      }
    } catch (err) {
      if (err instanceof ApiError) throw err;
      throw new ApiError("FORBIDDEN", undefined, "Origin không hợp lệ.");
    }
  }

  const { scope } = await parseJson(request, quickSchema);
  const phone = scope === "VIEWER" ? "0900000005" : "0900000004";
  const db = createAdminSupabase();

  const limit = await db.rpc("check_rate_limit", {
    p_key: `admin:quick:ip:${getClientIp(request)}`,
    p_max_requests: 20,
    p_window_seconds: 300,
  });
  if (limit.error || typeof limit.data !== "boolean") throw new ApiError("INTERNAL_ERROR");
  if (!limit.data) throw new ApiError("RATE_LIMITED");

  const { data: profile, error } = await db
    .from("profiles")
    .select("id, role, account_status, admin_scope")
    .eq("phone", phone)
    .maybeSingle();

  if (error) throw new ApiError("INTERNAL_ERROR");
  if (profile?.role !== "ADMIN_DEMO" || profile.account_status === "LOCKED") {
    throw new ApiError("FORBIDDEN", undefined, "Tài khoản quản trị demo không khả dụng hoặc đang bị khóa.");
  }

  const jti = await createTrackedAdminSession(db, profile.id, request, "ADMIN_DEMO_QUICK");
  if (!(await setSessionCookie(profile.id, "ADMIN_DEMO", jti))) {
    throw new ApiError("INTERNAL_ERROR");
  }

  await auditSession(profile.id, "LOGIN");
  return ok({
    user: {
      id: profile.id,
      role: "ADMIN_DEMO",
      adminScope: profile.admin_scope ?? scope,
    },
  });
});
