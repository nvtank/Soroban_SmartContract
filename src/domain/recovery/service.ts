import crypto from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ApiError } from "@/lib/api/http";

export type ApproveRecoveryResult = {
  requestId: string;
  userId: string;
  status: "APPROVED";
  revokedPasskeysCount: number;
  resetToken: string;
  isSimulated: true;
  message: string;
};

/**
 * Phê duyệt yêu cầu khôi phục tài khoản (chỉ gọi từ tầng server đã qua kiểm quyền requireAdmin("OPERATE")).
 * Thu hồi toàn bộ Passkey cũ của user, cấp resetToken và chuyển trạng thái PENDING -> APPROVED.
 */
export async function approveRecoveryById(
  admin: SupabaseClient,
  targetId: string,
  actorId: string,
  options?: { skipAudit?: boolean },
): Promise<ApproveRecoveryResult> {
  if (process.env.DEMO_MODE !== "true") {
    throw new ApiError(
      "FORBIDDEN",
      undefined,
      "Chức năng duyệt khôi phục chỉ khả dụng trong chế độ DEMO_MODE.",
    );
  }

  const { data: rec } = await admin
    .from("recovery_requests")
    .select("id, user_id, phone, status, note")
    .eq("id", targetId)
    .maybeSingle();

  if (!rec) {
    throw new ApiError("NOT_FOUND", undefined, "Không tìm thấy yêu cầu khôi phục.");
  }

  if (rec.status !== "PENDING") {
    throw new ApiError(
      "INVALID_TRANSITION",
      undefined,
      `Yêu cầu khôi phục đang ở trạng thái '${rec.status}', không thể duyệt lại.`,
    );
  }

  // 1. REVOKE OLD PASSKEYS: Delete all existing passkey credentials for this user
  const { data: deletedCreds, error: delError } = await admin
    .from("passkey_credentials")
    .delete()
    .eq("user_id", rec.user_id)
    .select("id");

  if (delError) {
    throw new ApiError("INTERNAL_ERROR", undefined, "Không thể thu hồi Passkey cũ.");
  }

  const revokedCount = deletedCreds?.length || 0;

  // 2. Generate recovery reset token in auth_challenges
  const resetToken = crypto.randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();

  await admin.from("auth_challenges").insert({
    user_id: rec.user_id,
    challenge: resetToken,
    type: "STEP_UP",
    action: "SIGN_CONTRACT",
    expires_at: expiresAt,
  });

  // 3. Mark recovery status APPROVED
  await admin
    .from("recovery_requests")
    .update({
      status: "APPROVED",
      note: `${rec.note || ""} [APPROVED: Đã thu hồi ${revokedCount} Passkey cũ]`.trim(),
    })
    .eq("id", rec.id);

  if (!options?.skipAudit) {
    await admin.from("audit_logs").insert({
      actor_id: actorId,
      action: "ADMIN_APPROVE_RECOVERY",
      entity: "recovery_requests",
      entity_id: rec.id,
      meta: { userId: rec.user_id, revokedPasskeysCount: revokedCount, isSimulated: true },
    });
  }

  return {
    requestId: rec.id,
    userId: rec.user_id,
    status: "APPROVED",
    revokedPasskeysCount: revokedCount,
    resetToken,
    isSimulated: true,
    message: `Đã duyệt yêu cầu khôi phục, thu hồi ${revokedCount} Passkey cũ và cho phép cấp lại Passkey mới.`,
  };
}
