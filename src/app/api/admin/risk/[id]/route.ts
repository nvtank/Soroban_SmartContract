import { z } from "zod";
import { requireId } from "@/domain/admin/read";
import { updateRiskAlertStatus } from "@/domain/admin/risk";
import { adminRoute, type IdContext } from "@/lib/admin/server/route";
import { parseJson } from "@/lib/api/http";

const UpdateAlertSchema = z.object({
  status: z.enum(["OPEN", "INVESTIGATING", "RESOLVED", "DISMISSED"]),
  reason: z.string().trim().min(5).max(500),
});

export const PATCH = adminRoute(
  async (db, request, { params }: IdContext, user) => {
    const id = requireId((await params).id);
    const input = await parseJson(request, UpdateAlertSchema);
    return updateRiskAlertStatus(db, user.id, id, input);
  },
  { permission: "OPERATE" },
);
