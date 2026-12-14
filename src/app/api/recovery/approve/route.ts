import { z } from "zod";
import { withApi, parseJson, ok, ApiError } from "@/lib/api/http";
import { requireAdmin } from "@/lib/admin/auth";
import { approveRecoveryById } from "@/domain/recovery/service";
import { createAdminSupabase } from "@/lib/supabase/admin";

const ApproveRecoverySchema = z.object({
  requestId: z.string().uuid().optional(),
  id: z.string().uuid().optional(),
});

export const POST = withApi(async (request: Request) => {
  const actor = await requireAdmin("OPERATE");

  const body = await parseJson(request, ApproveRecoverySchema);
  const targetId = body.requestId || body.id;

  if (!targetId) {
    throw new ApiError("VALIDATION_ERROR", undefined, "Cần cung cấp requestId hoặc id của yêu cầu khôi phục.");
  }

  const admin = createAdminSupabase();
  return ok(await approveRecoveryById(admin, targetId, actor.id));
});
