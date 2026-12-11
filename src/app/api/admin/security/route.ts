import { getSecurityOverview } from "@/domain/admin/security";
import { adminRoute } from "@/lib/admin/server/route";

export const GET = adminRoute(async (db, _request, _ctx, user) => getSecurityOverview(db, user));
