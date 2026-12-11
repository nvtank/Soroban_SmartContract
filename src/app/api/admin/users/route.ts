import { z } from "zod";
import { parseList } from "@/domain/admin/read";
import { listUsers } from "@/domain/admin/records";
import { createAdminManagedUser } from "@/domain/admin/users-admin";
import { adminRoute } from "@/lib/admin/server/route";
import { parseJson } from "@/lib/api/http";

const CreateUserSchema = z.object({
  phone: z.string().trim().min(8).max(15),
  fullName: z.string().trim().min(2).max(100),
  role: z.enum(["LANDLORD", "TENANT", "ADMIN_DEMO"]),
  adminScope: z.enum(["NONE", "VIEWER", "OPERATOR"]).optional(),
  kycStatus: z.enum(["UNVERIFIED", "PENDING", "VERIFIED", "REJECTED"]).optional(),
  kycNote: z.string().trim().max(200).optional(),
});

export const GET = adminRoute(async (db, request) => listUsers(db, parseList(request)));

export const POST = adminRoute(
  async (db, request, _ctx, user) => {
    const input = await parseJson(request, CreateUserSchema);
    return createAdminManagedUser(db, user.id, input);
  },
  { permission: "OPERATE" },
);
