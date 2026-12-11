import { getEscrowOverview } from "@/domain/admin/escrow";
import { adminRoute } from "@/lib/admin/server/route";

/**
 * Chỉ đọc (GET): Admin chỉ theo dõi tiền lưu ký mô phỏng,
 * tuyệt đối không có endpoint chuyển, rút hoặc giải ngân tiền lưu ký.
 */
export const GET = adminRoute(async (db) => getEscrowOverview(db), { permission: "VIEW" });
