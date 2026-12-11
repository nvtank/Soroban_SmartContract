import { NextResponse } from "next/server";
import { exportReportCsv } from "@/domain/admin/reports";
import { requireAdmin } from "@/lib/admin/auth";
import { ApiError, withApi } from "@/lib/api/http";
import { createAdminSupabase } from "@/lib/supabase/admin";

export const GET = withApi(async (request: Request) => {
  const user = await requireAdmin("VIEW");
  const sp = new URL(request.url).searchParams;
  const dataset = sp.get("dataset") ?? "";
  if (!dataset) {
    throw new ApiError("VALIDATION_ERROR", undefined, "Thiếu tham số dataset để xuất CSV.");
  }

  const { fileName, csv } = await exportReportCsv(createAdminSupabase(), user, dataset, {
    from: sp.get("from"),
    to: sp.get("to"),
  });

  return new NextResponse(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${fileName}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
});
