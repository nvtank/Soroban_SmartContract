import crypto from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { AccountStatus, AdminScope, KycStatus, UserRole } from "@/domain/dto";
import { ApiError } from "@/lib/api/http";
import { createCustodyWallet } from "@/lib/crypto/custody";
import { maskPhone, read } from "./read";

export async function createAdminManagedUser(
  db: SupabaseClient,
  actorId: string,
  input: {
    phone: string;
    fullName: string;
    role: UserRole;
    adminScope?: AdminScope;
    kycStatus?: KycStatus;
    kycNote?: string;
  },
): Promise<{ id: string; role: UserRole; adminScope: AdminScope; phoneMasked: string }> {
  const phone = input.phone.trim();
  const fullName = input.fullName.trim();
  if (!/^[0-9+]{8,15}$/.test(phone)) {
    throw new ApiError("VALIDATION_ERROR", undefined, "Số điện thoại phải gồm 8 đến 15 chữ số.");
  }
  if (fullName.length < 2 || fullName.length > 100) {
    throw new ApiError("VALIDATION_ERROR", undefined, "Họ tên cần từ 2 đến 100 ký tự.");
  }

  const existing = read<{ id: string } | null>(
    await db.from("profiles").select("id").eq("phone", phone).maybeSingle(),
  );
  if (existing) {
    throw new ApiError("INVALID_TRANSITION", undefined, "Số điện thoại này đã tồn tại trên hệ thống.");
  }

  const id = crypto.randomUUID();
  const email = `${phone.replace(/\+/g, "")}.${id.slice(0, 6)}@rentflow.local`;
  const effectiveScope: AdminScope =
    input.role === "ADMIN_DEMO"
      ? input.adminScope === "OPERATOR"
        ? "OPERATOR"
        : "VIEWER"
      : "NONE";
  const effectiveKyc: KycStatus = input.kycStatus ?? "UNVERIFIED";

  const { error: seedError } = await db.rpc("seed_demo_user", {
    p_id: id,
    p_email: email,
    p_phone: phone,
    p_full_name: fullName,
    p_role: input.role,
  });
  if (seedError) {
    throw new ApiError("INTERNAL_ERROR", undefined, "Không thể tạo tài khoản người dùng.");
  }

  read(
    await db
      .from("profiles")
      .update({
        admin_scope: effectiveScope,
        kyc_status: effectiveKyc,
        kyc_note: input.kycNote?.trim().slice(0, 200) || null,
        kyc_updated_at: effectiveKyc !== "UNVERIFIED" ? new Date().toISOString() : null,
      })
      .eq("id", id),
  );

  await createCustodyWallet(db, id);

  read(
    await db.from("audit_logs").insert({
      actor_id: actorId,
      action: "ADMIN_USER_CREATED",
      entity: "profiles",
      entity_id: id,
      meta: {
        role: input.role,
        adminScope: effectiveScope,
        kycStatus: effectiveKyc,
        phoneMasked: maskPhone(phone),
      },
    }),
  );

  return {
    id,
    role: input.role,
    adminScope: effectiveScope,
    phoneMasked: maskPhone(phone),
  };
}

export async function updateAdminManagedUser(
  db: SupabaseClient,
  actorId: string,
  targetId: string,
  input: {
    fullName?: string;
    role?: UserRole;
    adminScope?: AdminScope;
    kycStatus?: KycStatus;
    kycNote?: string;
    reason: string;
  },
): Promise<{ id: string; role: UserRole; adminScope: AdminScope; kycStatus: KycStatus }> {
  const reason = input.reason.trim();
  if (reason.length < 5) {
    throw new ApiError("VALIDATION_ERROR", undefined, "Vui lòng nhập lý do cập nhật tối thiểu 5 ký tự.");
  }

  const current = read<{
    id: string;
    role: UserRole;
    admin_scope: AdminScope;
    kyc_status: KycStatus;
    full_name: string | null;
  } | null>(
    await db
      .from("profiles")
      .select("id,role,admin_scope,kyc_status,full_name")
      .eq("id", targetId)
      .maybeSingle(),
  );
  if (!current) throw new ApiError("NOT_FOUND");

  const nextRole = input.role ?? current.role;
  const nextScope: AdminScope =
    nextRole === "ADMIN_DEMO"
      ? (input.adminScope && input.adminScope !== "NONE"
          ? input.adminScope
          : current.admin_scope === "NONE"
            ? "VIEWER"
            : current.admin_scope)
      : "NONE";

  // Không cho phép quản trị viên tự hạ quyền xử lý của chính mình để tránh mất quyền điều hành
  if (targetId === actorId && (nextRole !== "ADMIN_DEMO" || nextScope !== "OPERATOR")) {
    throw new ApiError(
      "INVALID_TRANSITION",
      undefined,
      "Không thể tự hạ quyền quản trị xử lý của chính tài khoản đang đăng nhập.",
    );
  }

  const nextKyc = input.kycStatus ?? current.kyc_status;
  const patch: Record<string, unknown> = {
    role: nextRole,
    admin_scope: nextScope,
    kyc_status: nextKyc,
  };
  if (input.fullName !== undefined) {
    const trimmed = input.fullName.trim();
    if (trimmed.length < 2 || trimmed.length > 100) {
      throw new ApiError("VALIDATION_ERROR", undefined, "Họ tên cần từ 2 đến 100 ký tự.");
    }
    patch.full_name = trimmed;
  }
  if (input.kycNote !== undefined) {
    patch.kyc_note = input.kycNote.trim().slice(0, 200) || null;
  }
  if (input.kycStatus && input.kycStatus !== current.kyc_status) {
    patch.kyc_updated_at = new Date().toISOString();
  }

  read(await db.from("profiles").update(patch).eq("id", targetId));

  read(
    await db.from("audit_logs").insert({
      actor_id: actorId,
      action: "ADMIN_USER_UPDATED",
      entity: "profiles",
      entity_id: targetId,
      meta: {
        fromRole: current.role,
        toRole: nextRole,
        fromScope: current.admin_scope,
        toScope: nextScope,
        fromKyc: current.kyc_status,
        toKyc: nextKyc,
        reason: reason.slice(0, 200),
      },
    }),
  );

  return { id: targetId, role: nextRole, adminScope: nextScope, kycStatus: nextKyc };
}

export async function setAdminUserLockStatus(
  db: SupabaseClient,
  actorId: string,
  targetId: string,
  input: { accountStatus: AccountStatus; reason: string },
): Promise<{ id: string; accountStatus: AccountStatus }> {
  if (targetId === actorId && input.accountStatus === "LOCKED") {
    throw new ApiError("INVALID_TRANSITION", undefined, "Không thể tự khóa tài khoản quản trị đang đăng nhập.");
  }

  const reason = input.reason.trim();
  if (reason.length < 5) {
    throw new ApiError("VALIDATION_ERROR", undefined, "Vui lòng nhập lý do khóa/mở khóa tối thiểu 5 ký tự.");
  }

  const current = read<{ id: string; role: UserRole; account_status: AccountStatus } | null>(
    await db.from("profiles").select("id,role,account_status").eq("id", targetId).maybeSingle(),
  );
  if (!current) throw new ApiError("NOT_FOUND");
  if (current.account_status === input.accountStatus) {
    throw new ApiError("INVALID_TRANSITION", undefined, "Tài khoản đã ở trạng thái này.");
  }

  const now = new Date().toISOString();
  const isLocking = input.accountStatus === "LOCKED";

  read(
    await db
      .from("profiles")
      .update({
        account_status: input.accountStatus,
        locked_reason: isLocking ? reason.slice(0, 250) : null,
        locked_at: isLocking ? now : null,
        locked_by: isLocking ? actorId : null,
      })
      .eq("id", targetId),
  );

  // Nếu khóa tài khoản quản trị thì thu hồi toàn bộ phiên quản trị đang hoạt động của họ
  if (isLocking && current.role === "ADMIN_DEMO") {
    read(
      await db
        .from("admin_sessions")
        .update({
          revoked_at: now,
          revoked_by: actorId,
          revoke_reason: `Thu hồi tự động khi khóa tài khoản: ${reason.slice(0, 150)}`,
        })
        .eq("user_id", targetId)
        .is("revoked_at", null),
    );
  }

  read(
    await db.from("audit_logs").insert({
      actor_id: actorId,
      action: isLocking ? "ADMIN_USER_LOCKED" : "ADMIN_USER_UNLOCKED",
      entity: "profiles",
      entity_id: targetId,
      meta: {
        fromStatus: current.account_status,
        toStatus: input.accountStatus,
        reason: reason.slice(0, 200),
      },
    }),
  );

  return { id: targetId, accountStatus: input.accountStatus };
}
