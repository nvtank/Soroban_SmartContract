import { z } from "zod";
import { requireId } from "@/domain/admin/read";
import { setAdminUserLockStatus } from "@/domain/admin/users-admin";
import { adminRoute, type IdContext } from "@/lib/admin/server/route";
import { parseJson } from "@/lib/api/http";

const LockUserSchema = z.object({
  accountStatus: z.enum(["ACTIVE", "LOCKED"]),
  reason: z.string().trim().min(5).max(300),
});

export const POST = adminRoute(
  async (db, request, { params }: IdContext, user) => {
    const id = requireId((await params).id);
    const input = await parseJson(request, LockUserSchema);
    return setAdminUserLockStatus(db, user.id, id, input);
  },
  { permission: "OPERATE", stepUpAction: "ADMIN_LOCK_USER" },
);
