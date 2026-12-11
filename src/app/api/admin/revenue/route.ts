import { getRevenueOverview } from "@/domain/admin/revenue";
import { adminRoute } from "@/lib/admin/server/route";

export const GET = adminRoute(async (db, request) => {
  const sp = new URL(request.url).searchParams;
  return getRevenueOverview(db, {
    from: sp.get("from") || undefined,
    to: sp.get("to") || undefined,
    status: sp.get("status") || undefined,
  });
});
