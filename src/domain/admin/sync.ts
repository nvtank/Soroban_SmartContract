import type { SupabaseClient } from "@supabase/supabase-js";
import { ApiError } from "@/lib/api/http";
import type { AdminSyncWatermarkDto } from "./dto";

/**
 * Trả về watermark nhẹ phản ánh trạng thái mới nhất của toàn bộ thực thể nghiệp vụ.
 * AdminShell dùng endpoint này để phát hiện ngay thay đổi từ phía chủ nhà / người thuê / hệ thống
 * và kích hoạt tự làm mới các màn hình đang mở mà không gây tải nặng khi hệ thống đứng yên.
 */
export async function getSyncWatermark(
  db: SupabaseClient,
  now = new Date(),
): Promise<AdminSyncWatermarkDto> {
  const [
    usersCount,
    contractsCount,
    paymentsCount,
    onchainCount,
    recoveryPendingCount,
    riskOpenCount,
    latestAudit,
    latestContract,
    latestPayment,
    latestOnchain,
    latestActive,
    latestRecon,
    latestRisk,
  ] = await Promise.all([
    db.from("profiles").select("id", { count: "exact", head: true }),
    db.from("rental_contracts").select("id", { count: "exact", head: true }),
    db.from("payments").select("id", { count: "exact", head: true }),
    db.from("onchain_txs").select("id", { count: "exact", head: true }),
    db.from("recovery_requests").select("id", { count: "exact", head: true }).eq("status", "PENDING"),
    db.from("risk_alerts").select("id", { count: "exact", head: true }).in("status", ["OPEN", "INVESTIGATING"]),
    db
      .from("audit_logs")
      .select("id,created_at")
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(1)
      .maybeSingle(),
    db
      .from("rental_contracts")
      .select("id,status,created_at")
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(1)
      .maybeSingle(),
    db
      .from("payments")
      .select("id,status,created_at")
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(1)
      .maybeSingle(),
    db
      .from("onchain_txs")
      .select("id,status,updated_at")
      .order("updated_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(1)
      .maybeSingle(),
    db
      .from("profiles")
      .select("id,last_active_at")
      .not("last_active_at", "is", null)
      .order("last_active_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    db
      .from("reconciliation_items")
      .select("id,resolution_status,updated_at")
      .order("updated_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    db
      .from("risk_alerts")
      .select("id,status,updated_at")
      .order("updated_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);

  if (
    usersCount.error ||
    contractsCount.error ||
    paymentsCount.error ||
    onchainCount.error ||
    recoveryPendingCount.error ||
    riskOpenCount.error ||
    latestAudit.error ||
    latestContract.error ||
    latestPayment.error ||
    latestOnchain.error ||
    latestActive.error ||
    latestRecon.error ||
    latestRisk.error
  ) {
    throw new ApiError("INTERNAL_ERROR");
  }

  const counts = {
    users: usersCount.count ?? 0,
    contracts: contractsCount.count ?? 0,
    payments: paymentsCount.count ?? 0,
    onchain: onchainCount.count ?? 0,
    recoveryPending: recoveryPendingCount.count ?? 0,
    riskOpen: riskOpenCount.count ?? 0,
  };

  const parts = [
    `u:${counts.users}`,
    `c:${counts.contracts}`,
    `p:${counts.payments}`,
    `o:${counts.onchain}`,
    `r:${counts.recoveryPending}`,
    `k:${counts.riskOpen}`,
    `la:${latestAudit.data?.id ?? ""}:${latestAudit.data?.created_at ?? ""}`,
    `lc:${latestContract.data?.id ?? ""}:${latestContract.data?.status ?? ""}`,
    `lp:${latestPayment.data?.id ?? ""}:${latestPayment.data?.status ?? ""}`,
    `lo:${latestOnchain.data?.id ?? ""}:${latestOnchain.data?.status ?? ""}:${latestOnchain.data?.updated_at ?? ""}`,
    `lu:${latestActive.data?.id ?? ""}:${latestActive.data?.last_active_at ?? ""}`,
    `lr:${latestRecon.data?.id ?? ""}:${latestRecon.data?.resolution_status ?? ""}:${latestRecon.data?.updated_at ?? ""}`,
    `lk:${latestRisk.data?.id ?? ""}:${latestRisk.data?.status ?? ""}:${latestRisk.data?.updated_at ?? ""}`,
  ];

  return {
    revision: parts.join("|"),
    checkedAt: now.toISOString(),
    counts,
    latestEventAt: latestAudit.data?.created_at ?? null,
  };
}
