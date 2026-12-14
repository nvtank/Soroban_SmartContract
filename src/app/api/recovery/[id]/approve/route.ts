import { withApi, ok } from "@/lib/api/http";
import { requireAdmin } from "@/lib/admin/auth";
import { approveRecoveryById } from "@/domain/recovery/service";
import { createAdminSupabase } from "@/lib/supabase/admin";

export const POST = withApi(async (_request: Request, context: { params: Promise<{ id: string }> }) => {
  const actor = await requireAdmin("OPERATE");
  const { id } = await context.params;
  const admin = createAdminSupabase();
  return ok(await approveRecoveryById(admin, id, actor.id));
});
