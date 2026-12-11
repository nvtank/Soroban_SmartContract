import { z } from "zod";
import { getReconciliationOverview, importBankStatementCsv } from "@/domain/admin/reconciliation";
import { scanRiskAlerts } from "@/domain/admin/risk";
import { adminRoute } from "@/lib/admin/server/route";
import { parseJson } from "@/lib/api/http";

const ImportSchema = z.object({
  fileName: z.string().trim().min(1).max(120),
  csvContent: z.string().min(10).max(500_000),
  bankName: z.string().trim().max(100).optional(),
  openingBalance: z.string().regex(/^\d+$/).optional(),
  closingBalance: z.string().regex(/^\d+$/).optional(),
});

export const GET = adminRoute(async (db, request) => {
  const sp = new URL(request.url).searchParams;
  return getReconciliationOverview(db, {
    batchId: sp.get("batchId") || undefined,
    matchStatus: sp.get("matchStatus") || undefined,
    resolutionStatus: sp.get("resolutionStatus") || undefined,
  });
});

export const POST = adminRoute(
  async (db, request, _ctx, user) => {
    const input = await parseJson(request, ImportSchema);
    const result = await importBankStatementCsv(db, user.id, input);
    if (!result.alreadyImported) {
      await scanRiskAlerts(db);
    }
    return result;
  },
  { permission: "OPERATE" },
);
