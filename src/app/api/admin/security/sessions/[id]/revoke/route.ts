import { z } from "zod";
import { requireId } from "@/domain/admin/read";
import { revokeAdminSession } from "@/domain/admin/security";
import { adminRoute, type IdContext } from "@/lib/admin/server/route";
import { parseJson } from "@/lib/api/http";

const RevokeSchema = z.object({
  reason: z.string().trim().min(5).max(300),
});

export const POST = adminRoute(
  async (db, request, { params }: IdContext, user) => {
    const id = requireId((await params).id);
    const input = await parseJson(request, RevokeSchema);
    return revokeAdminSession(db, user.id, id, input.reason);
  },
  { permission: "OPERATE", stepUpAction: "ADMIN_REVOKE_SESSION" },
);
