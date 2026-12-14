import { withApi, ok, ApiError, parseJson } from "@/lib/api/http";
import { requireAdmin } from "@/lib/admin/auth";
import { safeEqual } from "@/lib/demo/auth";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { flushOnchain } from "@/lib/stellar";
import { z } from "zod";

const flushBodySchema = z
  .object({
    limit: z.number().int().positive().max(100).optional(),
    pollTimeoutMs: z.number().int().positive().max(30000).optional(),
  })
  .optional();

export const POST = withApi(async (request: Request) => {
  // 1. Kiểm tra quyền thực thi job: chỉ chấp nhận CRON_SECRET hợp lệ hoặc phiên ADMIN_DEMO quyền OPERATE
  const authHeader = request.headers.get("authorization") ?? "";
  const bearerToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
  const url = new URL(request.url);
  const secretParam = url.searchParams.get("secret") ?? "";
  const cronSecret = process.env.CRON_SECRET ?? "";

  let isAuthorized = false;

  if (
    cronSecret.length > 0 &&
    (safeEqual(bearerToken, cronSecret, 1) || safeEqual(secretParam, cronSecret, 1))
  ) {
    isAuthorized = true;
  } else {
    try {
      await requireAdmin("OPERATE");
      isAuthorized = true;
    } catch {
      isAuthorized = false;
    }
  }

  if (!isAuthorized) {
    throw new ApiError("FORBIDDEN");
  }

  // 2. Parse body nếu có
  let limit: number | undefined;
  let pollTimeoutMs: number | undefined;
  if (request.headers.get("content-type")?.includes("application/json")) {
    const body = await parseJson(request, flushBodySchema);
    limit = body?.limit;
    pollTimeoutMs = body?.pollTimeoutMs;
  }

  // 3. Lấy db client
  const db = createAdminSupabase();
  const result = await flushOnchain(db, { limit, pollTimeoutMs });
  return ok(result);
});
