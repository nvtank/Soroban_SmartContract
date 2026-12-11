import { withApi, ok } from "@/lib/api/http";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { assertDemoRouteAccess } from "@/lib/demo/auth";
import { seedAdminDemoDataset } from "@/lib/admin/seed-admin-demo";

/**
 * Nạp dữ liệu demo Admin Dashboard trên DB local cô lập (idempotent).
 * Có khóa an toàn assertLocalSupabaseOnly() chặn mọi DB không phải localhost/127.0.0.1.
 */
export const POST = withApi(async (request: Request) => {
  await assertDemoRouteAccess(request);
  const admin = createAdminSupabase();
  const result = await seedAdminDemoDataset(admin);
  return ok({
    seeded: true,
    isDemo: true,
    reconciliation: result.reconResult,
    risk: result.riskResult,
  });
});
