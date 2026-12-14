import { withApi, ok, ApiError } from "@/lib/api/http";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { requireUser } from "@/lib/supabase/session";
import { retryOnchainTx } from "@/lib/stellar";

export const POST = withApi(async (_request: Request, context: { params: Promise<{ id: string }> }) => {
  const { id } = await context.params;
  if (!id) {
    throw new ApiError("VALIDATION_ERROR", { field: "id" }, "Thiếu ID giao dịch");
  }

  // Bắt buộc xác thực từ phiên đăng nhập đã ký, tuyệt đối không đọc header giả
  const user = await requireUser();
  const db = createAdminSupabase();

  // Kiểm tra quyền thao tác trên giao dịch on-chain
  const { data: txRow, error: txError } = await db
    .from("onchain_txs")
    .select("id, contract_id")
    .eq("id", id)
    .maybeSingle();

  if (txError || !txRow) {
    throw new ApiError("NOT_FOUND", { id }, "Không tìm thấy giao dịch on-chain");
  }

  if (user.role === "ADMIN_DEMO") {
    if (user.adminScope === "VIEWER") {
      throw new ApiError("FORBIDDEN", undefined, "Tài khoản chỉ xem không có quyền thử lại giao dịch.");
    }
  } else {
    const { data: contract, error: contractError } = await db
      .from("rental_contracts")
      .select("landlord_id, tenant_id")
      .eq("id", txRow.contract_id)
      .maybeSingle();

    if (
      contractError ||
      !contract ||
      (contract.landlord_id !== user.id && contract.tenant_id !== user.id)
    ) {
      throw new ApiError("FORBIDDEN", undefined, "Bạn không có quyền thử lại giao dịch của hợp đồng này.");
    }
  }

  const updatedTx = await retryOnchainTx(db, id);
  return ok(updatedTx);
});
