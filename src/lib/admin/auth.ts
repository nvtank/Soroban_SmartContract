import { cookies } from "next/headers";
import type { SessionUser } from "@/domain/dto";
import { ApiError } from "@/lib/api/http";
import { DEMO_SESSION_COOKIE, verifyDemoSessionToken } from "@/lib/supabase/demo-session";
import { requireUser } from "@/lib/supabase/session";

export type AdminPermission = "VIEW" | "OPERATE";

export async function requireAdmin(permission: AdminPermission = "VIEW"): Promise<SessionUser> {
  const user = await requireUser();
  if (user.role !== "ADMIN_DEMO") throw new ApiError("FORBIDDEN");

  const store = await cookies();
  const signed = verifyDemoSessionToken(store.get(DEMO_SESSION_COOKIE)?.value);
  if (signed?.uid !== user.id || signed.role !== "ADMIN_DEMO") {
    throw new ApiError("FORBIDDEN");
  }

  const effectiveScope = user.adminScope ?? "OPERATOR";
  if (permission === "OPERATE" && effectiveScope !== "OPERATOR") {
    throw new ApiError(
      "FORBIDDEN",
      { requiredPermission: "OPERATE", currentScope: effectiveScope },
      "Tài khoản quản trị chỉ có quyền xem, không có quyền thực hiện thao tác xử lý.",
    );
  }

  return { ...user, adminScope: effectiveScope };
}
