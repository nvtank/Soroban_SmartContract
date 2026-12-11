import { listProperties } from "@/domain/admin/properties";
import { adminRoute } from "@/lib/admin/server/route";

export const GET = adminRoute(async (db, request) => {
  const sp = new URL(request.url).searchParams;
  return listProperties(db, {
    occupancy: sp.get("occupancy") || undefined,
    q: sp.get("q") || undefined,
    expiring: sp.get("expiring") || undefined,
  });
});
