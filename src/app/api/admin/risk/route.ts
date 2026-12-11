import { getRiskOverview, scanRiskAlerts } from "@/domain/admin/risk";
import { adminRoute } from "@/lib/admin/server/route";

export const GET = adminRoute(async (db, request) => {
  const sp = new URL(request.url).searchParams;
  return getRiskOverview(db, {
    status: sp.get("status") || undefined,
    severity: sp.get("severity") || undefined,
    ruleCode: sp.get("ruleCode") || undefined,
  });
});

export const POST = adminRoute(
  async (db, _request, _ctx, user) => scanRiskAlerts(db, user.id),
  { permission: "OPERATE" },
);
