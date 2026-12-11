import { z } from "zod";
import { previewBankStatementCsv } from "@/domain/admin/reconciliation";
import { adminRoute } from "@/lib/admin/server/route";
import { parseJson } from "@/lib/api/http";

const PreviewSchema = z.object({
  fileName: z.string().trim().min(1).max(120),
  csvContent: z.string().min(1).max(500_000),
});

export const POST = adminRoute(
  async (db, request) => {
    const input = await parseJson(request, PreviewSchema);
    return previewBankStatementCsv(db, input);
  },
  { permission: "VIEW" },
);
