import { z } from "zod";
import { requireId } from "@/domain/admin/read";
import { getUser } from "@/domain/admin/records";
import { updateAdminManagedUser } from "@/domain/admin/users-admin";
import { adminRoute, type IdContext } from "@/lib/admin/server/route";
import { parseJson } from "@/lib/api/http";

const UpdateUserSchema = z.object({
  fullName: z.string().trim().min(2).max(100).optional(),
  role: z.enum(["LANDLORD", "TENANT", "ADMIN_DEMO"]).optional(),
  adminScope: z.enum(["NONE", "VIEWER", "OPERATOR"]).optional(),
  kycStatus: z.enum(["UNVERIFIED", "PENDING", "VERIFIED", "REJECTED"]).optional(),
  kycNote: z.string().trim().max(200).optional(),
  reason: z.string().trim().min(5).max(300),
});

export const GET = adminRoute(async (db, _request, { params }: IdContext) =>
  getUser(db, requireId((await params).id)),
);

export const PATCH = adminRoute(
  async (db, request, { params }: IdContext, user) => {
    const id = requireId((await params).id);
    const input = await parseJson(request, UpdateUserSchema);
    return updateAdminManagedUser(db, user.id, id, input);
  },
  { permission: "OPERATE" },
);
