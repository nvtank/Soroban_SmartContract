import { cookies } from "next/headers";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { AdminScope, SessionUser } from "@/domain/dto";
import { ApiError } from "@/lib/api/http";
import { DEMO_SESSION_COOKIE, verifyDemoSessionToken } from "@/lib/supabase/demo-session";
import type { AdminSecurityDto, AdminSessionRowDto } from "./dto";
import { read, readAll, shortName } from "./read";

const RBAC_MATRIX: AdminSecurityDto["rbacMatrix"] = [
  {
    capability: "Xem tổng quan, người dùng, hợp đồng, giao dịch, lưu ký, doanh thu, rủi ro, nhật ký",
    viewerAllowed: true,
    operatorAllowed: true,
    stepUpRequired: false,
  },
  {
    capability: "Xuất báo cáo CSV (dữ liệu đã che PII)",
    viewerAllowed: true,
    operatorAllowed: true,
    stepUpRequired: false,
  },
  {
    capability: "Nhập sao kê CSV mô phỏng & xử lý thủ công sai lệch đối soát (có audit)",
    viewerAllowed: false,
    operatorAllowed: true,
    stepUpRequired: false,
  },
  {
    capability: "Quét cảnh báo rủi ro & cập nhật trạng thái xử lý cảnh báo (có lịch sử)",
    viewerAllowed: false,
    operatorAllowed: true,
    stepUpRequired: false,
  },
  {
    capability: "Tạo / cập nhật hồ sơ người dùng & trạng thái KYC mô phỏng",
    viewerAllowed: false,
    operatorAllowed: true,
    stepUpRequired: false,
  },
  {
    capability: "Khóa / mở khóa tài khoản người dùng",
    viewerAllowed: false,
    operatorAllowed: true,
    stepUpRequired: true,
  },
  {
    capability: "Thu hồi phiên đăng nhập quản trị",
    viewerAllowed: false,
    operatorAllowed: true,
    stepUpRequired: true,
  },
  {
    capability: "Thử lại giao dịch on-chain lỗi, duyệt khôi phục tài khoản, chạy job quét quá hạn",
    viewerAllowed: false,
    operatorAllowed: true,
    stepUpRequired: false,
  },
  {
    capability: "Tự đánh dấu đã nhận tiền từ đối soát / tự chuyển, rút hoặc giải ngân tiền lưu ký / phân xử tranh chấp",
    viewerAllowed: false,
    operatorAllowed: false,
    stepUpRequired: false,
  },
];

type SessionDbRow = {
  id: string;
  user_id: string;
  session_jti: string;
  ip_masked: string;
  user_agent: string;
  auth_method: string;
  created_at: string;
  last_seen_at: string;
  expires_at: string;
  revoked_at: string | null;
  revoke_reason: string | null;
  actor: { full_name: string | null; admin_scope: AdminScope } | null;
};

export async function getSecurityOverview(
  db: SupabaseClient,
  currentUser: SessionUser,
): Promise<AdminSecurityDto> {
  let currentJti: string | undefined;
  try {
    const store = await cookies();
    currentJti = verifyDemoSessionToken(store.get(DEMO_SESSION_COOKIE)?.value)?.jti;
  } catch {
    currentJti = undefined;
  }

  const [sessions, passkeyRes] = await Promise.all([
    readAll<SessionDbRow>((from, to) =>
      db
        .from("admin_sessions")
        .select(
          "id,user_id,session_jti,ip_masked,user_agent,auth_method,created_at,last_seen_at,expires_at,revoked_at,revoke_reason,actor:profiles!user_id(full_name,admin_scope)",
        )
        .order("created_at", { ascending: false })
        .order("id")
        .range(from, to),
    ),
    db
      .from("passkey_credentials")
      .select("id", { count: "exact", head: true })
      .eq("user_id", currentUser.id),
  ]);

  const nowMs = Date.now();
  const sessionDtos: AdminSessionRowDto[] = sessions.slice(0, 40).map((s) => {
    const expired = Date.parse(s.expires_at) <= nowMs;
    return {
      id: s.id,
      userId: s.user_id,
      actorLabel: shortName(s.actor?.full_name ?? null) ?? "Quản trị viên",
      adminScope: s.actor?.admin_scope ?? "OPERATOR",
      ipMasked: s.ip_masked,
      userAgent: s.user_agent || "Trình duyệt không xác định",
      authMethod: s.auth_method,
      createdAt: s.created_at,
      lastSeenAt: s.last_seen_at,
      expiresAt: s.expires_at,
      revokedAt: s.revoked_at,
      revokeReason: s.revoke_reason,
      isCurrent: Boolean(currentJti && s.session_jti === currentJti),
      isActive: !s.revoked_at && !expired,
    };
  });

  const passkeyCount = passkeyRes.count ?? 0;

  return {
    currentAdmin: {
      id: currentUser.id,
      label: shortName(currentUser.fullName) ?? "Quản trị viên",
      adminScope: currentUser.adminScope ?? "OPERATOR",
      hasPasskey: passkeyCount > 0,
      passkeyCount,
    },
    posture: {
      rlsEnabled: true,
      serverRbacEnforced: true,
      demoMode: process.env.DEMO_MODE === "true",
      stepUpBypassEnabled:
        process.env.NODE_ENV !== "production" &&
        process.env.DEMO_MODE === "true" &&
        process.env.ALLOW_DEMO_STEP_UP_BYPASS === "true",
      serviceRoleServerOnly: typeof process !== "undefined" && Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY),
      environment: process.env.NODE_ENV ?? "development",
    },
    rbacMatrix: RBAC_MATRIX,
    sessions: sessionDtos,
  };
}

export async function revokeAdminSession(
  db: SupabaseClient,
  actorId: string,
  sessionId: string,
  reason: string,
): Promise<{ id: string; revokedAt: string }> {
  const cleanReason = reason.trim();
  if (cleanReason.length < 5) {
    throw new ApiError("VALIDATION_ERROR", undefined, "Vui lòng nhập lý do thu hồi phiên tối thiểu 5 ký tự.");
  }

  const existing = read<{ id: string; user_id: string; revoked_at: string | null } | null>(
    await db.from("admin_sessions").select("id,user_id,revoked_at").eq("id", sessionId).maybeSingle(),
  );
  if (!existing) throw new ApiError("NOT_FOUND");
  if (existing.revoked_at) {
    throw new ApiError("INVALID_TRANSITION", undefined, "Phiên đăng nhập này đã được thu hồi trước đó.");
  }

  const now = new Date().toISOString();
  read(
    await db
      .from("admin_sessions")
      .update({
        revoked_at: now,
        revoked_by: actorId,
        revoke_reason: cleanReason.slice(0, 200),
      })
      .eq("id", sessionId),
  );

  read(
    await db.from("audit_logs").insert({
      actor_id: actorId,
      action: "ADMIN_SESSION_REVOKED",
      entity: "admin_sessions",
      entity_id: sessionId,
      meta: {
        targetUserId: existing.user_id,
        reason: cleanReason.slice(0, 200),
      },
    }),
  );

  return { id: sessionId, revokedAt: now };
}
