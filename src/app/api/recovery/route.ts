import { withApi, ok } from "@/lib/api/http";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { requireUser } from "@/lib/supabase/session";

export const GET = withApi(async () => {
  const user = await requireUser();
  const admin = createAdminSupabase();

  let query = admin
    .from("recovery_requests")
    .select("id, phone, status, created_at, note, user_id")
    .order("created_at", { ascending: false });

  // Chỉ quản trị viên được xem toàn bộ danh sách; người dùng thường chỉ xem yêu cầu của chính mình
  if (user.role !== "ADMIN_DEMO") {
    query = query.eq("user_id", user.id);
  }

  const { data: rows } = await query;

  const recoveries = (rows || []).map((r) => ({
    id: r.id,
    phone: r.phone || "",
    status: r.status as "PENDING" | "APPROVED" | "REJECTED",
    createdAt: r.created_at,
    note: r.note,
    userId: r.user_id,
  }));

  return ok(recoveries);
});
