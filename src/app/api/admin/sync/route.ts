import { adminRoute } from "@/lib/admin/server/route";
import { getSyncWatermark } from "@/domain/admin/sync";

export const GET = adminRoute(async (db) => getSyncWatermark(db));
