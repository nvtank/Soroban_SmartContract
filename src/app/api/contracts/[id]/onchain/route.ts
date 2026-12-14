import { withApi, ok, ApiError } from "@/lib/api/http";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { requireUser } from "@/lib/supabase/session";
import { getContractOnchainTxs } from "@/lib/stellar";

export const GET = withApi(async (_request: Request, context: { params: Promise<{ id: string }> }) => {
  const { id } = await context.params;
  if (!id) {
    throw new ApiError("VALIDATION_ERROR", { field: "id" }, "Thiếu ID hợp đồng");
  }

  // Bắt buộc xác thực từ phiên đăng nhập đã ký, tuyệt đối không đọc header giả
  const user = await requireUser();
  const db = createAdminSupabase();

  // Kiểm tra quyền trên hợp đồng
  const { data: contract, error } = await db
    .from("rental_contracts")
    .select("id, landlord_id, tenant_id")
    .eq("id", id)
    .maybeSingle();

  if (error || !contract) {
    throw new ApiError("NOT_FOUND", { id }, "Không tìm thấy hợp đồng");
  }

  if (user.role !== "ADMIN_DEMO" && contract.landlord_id !== user.id && contract.tenant_id !== user.id) {
    throw new ApiError("FORBIDDEN");
  }

  const txs = await getContractOnchainTxs(db, id);
  return ok(txs);
});
