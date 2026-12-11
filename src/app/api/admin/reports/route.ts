import { getReportsSummary } from "@/domain/admin/reports";
import { adminRoute } from "@/lib/admin/server/route";

export const GET = adminRoute(async (db, request, _ctx, user) => {
  const sp = new URL(request.url).searchParams;
  return getReportsSummary(db, user, {
    from: sp.get("from"),
    to: sp.get("to"),
  });
});
