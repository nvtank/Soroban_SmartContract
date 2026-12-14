"use server";

import { requireAdmin } from "@/lib/admin/auth";
import { approveRecoveryById } from "@/domain/recovery/service";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { requireUser } from "@/lib/supabase/session";
import type { PendingRecovery } from "./mock/mock-service";

export async function getPendingRecoveriesAction(): Promise<PendingRecovery[]> {
  const user = await requireUser();
  const admin = createAdminSupabase();
  let query = admin
    .from("recovery_requests")
    .select("id, phone, status, created_at")
    .order("created_at", { ascending: false })
    .limit(20);

  if (user.role !== "ADMIN_DEMO") {
    query = query.eq("user_id", user.id);
  }

  const { data, error } = await query;

  if (error || !data) {
    return [];
  }

  return data.map((item) => ({
    id: item.id,
    phone: item.phone,
    status: item.status as "PENDING" | "APPROVED",
    createdAt: item.created_at,
  }));
}

export async function approveRecoveryAction(id: string): Promise<void> {
  const actor = await requireAdmin("OPERATE");
  const admin = createAdminSupabase();
  await approveRecoveryById(admin, id, actor.id);
}
