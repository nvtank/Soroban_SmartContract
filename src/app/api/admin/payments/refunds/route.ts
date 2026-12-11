import { listRefunds } from "@/domain/admin/records";
import { adminRoute } from "@/lib/admin/server/route";

export const GET = adminRoute(async (db) => listRefunds(db));
