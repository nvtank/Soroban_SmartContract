import type { SupabaseClient } from "@supabase/supabase-js";
import type { SessionUser } from "@/domain/dto";
import { requireAdmin, type AdminPermission } from "@/lib/admin/auth";
import { ApiError, ok, withApi } from "@/lib/api/http";
import { requireStepUp, type StepUpAction } from "@/lib/crypto/step-up";
import { createAdminSupabase } from "@/lib/supabase/admin";

function checkOrigin(request: Request) {
  const source = request.headers.get("origin") ?? request.headers.get("referer");
  if (source === null) return;
  try {
    const origin = new URL(source);
    if (origin.origin === new URL(request.url).origin) return;
    if (["http:", "https:"].includes(origin.protocol) && origin.host === request.headers.get("host")) return;
  } catch {
    throw new ApiError("FORBIDDEN");
  }
  throw new ApiError("FORBIDDEN");
}

const WRITE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export type AdminRouteOptions = {
  permission?: AdminPermission;
  stepUpAction?: StepUpAction;
};

export function adminRoute<Context, Data>(
  handler: (db: SupabaseClient, request: Request, context: Context, user: SessionUser) => Promise<Data>,
  options?: AdminRouteOptions,
) {
  return withApi(async (request: Request, context: Context) => {
    const isWrite = WRITE_METHODS.has(request.method.toUpperCase());
    if (isWrite) checkOrigin(request);
    const requiredPermission: AdminPermission = options?.permission ?? (isWrite ? "OPERATE" : "VIEW");
    const user = await requireAdmin(requiredPermission);
    if (options?.stepUpAction) {
      await requireStepUp(request, user.id, options.stepUpAction);
    }
    try {
      const response = ok(await handler(createAdminSupabase(), request, context, user));
      response.headers.set("Cache-Control", "private, no-store");
      return response;
    } catch (error) {
      if (error instanceof ApiError) throw error;
      throw error;
    }
  });
}

export type IdContext = { params: Promise<{ id: string }> };
