import { getFeePoolOverview } from "@/domain/admin/fee-pool";
import { adminRoute } from "@/lib/admin/server/route";

export const GET = adminRoute(async (db) => getFeePoolOverview(db));
