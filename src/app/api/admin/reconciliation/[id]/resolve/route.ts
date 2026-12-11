import { z } from "zod";
import { requireId } from "@/domain/admin/read";
import { resolveReconciliationItem } from "@/domain/admin/reconciliation";
import { adminRoute, type IdContext } from "@/lib/admin/server/route";
import { parseJson } from "@/lib/api/http";

const ResolveSchema = z.object({
  resolutionStatus: z.enum(["MANUALLY_MATCHED", "NOTED_DISCREPANCY", "ESCALATED", "IGNORED"]),
  resolutionNote: z.string().trim().min(5).max(500),
  linkedPaymentId: z.string().uuid().nullable().optional(),
});

export const POST = adminRoute(
  async (db, request, { params }: IdContext, user) => {
    const id = requireId((await params).id);
    const input = await parseJson(request, ResolveSchema);
    return resolveReconciliationItem(db, user.id, id, input);
  },
  { permission: "OPERATE" },
);
