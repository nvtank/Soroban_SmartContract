import "@/../tests/setup";
import { beforeAll, describe, expect, it } from "vitest";
import { assertLocalDatabaseOnly } from "@/../tests/safety";
import {
  createTestAdminClient,
  createTestAnonClient,
  createTestUserSessionClient,
} from "./helpers";
import {
  getReconciliationOverview,
  importBankStatementCsv,
  resolveReconciliationItem,
} from "@/domain/admin/reconciliation";
import { getRiskOverview, updateRiskAlertStatus } from "@/domain/admin/risk";
import { getEscrowOverview } from "@/domain/admin/escrow";
import { getRevenueOverview } from "@/domain/admin/revenue";
import { getFeePoolOverview } from "@/domain/admin/fee-pool";
import { listProperties } from "@/domain/admin/properties";
import { exportReportCsv, getReportsSummary } from "@/domain/admin/reports";
import { seedAdminDemoDataset, ADMIN_DEMO_IDS } from "@/lib/admin/seed-admin-demo";
import { DEMO_USERS } from "@/lib/supabase/demo-accounts";

describe("Admin Dashboard v2 — Isolated Local DB Integration & RLS Security", () => {
  const admin = createTestAdminClient();

  beforeAll(async () => {
    assertLocalDatabaseOnly();
    process.env.DEMO_MODE = "true";
    process.env.ONCHAIN_AUTO_FLUSH = "false";
    // Dọn đợt sao kê seed cũ (nếu đã chạy test trước đó) để kịch bản đối soát luôn lặp lại sạch sẽ
    await admin
      .from("bank_statement_batches")
      .delete()
      .eq("file_name", "sao-ke-ngan-hang-mo-phong-demo.csv");
    await seedAdminDemoDataset(admin);
  });

  it("seeds full reconciliation scenarios and enforces idempotent re-import (no duplicate records)", async () => {
    const before = await getReconciliationOverview(admin);
    expect(before.batches.length).toBeGreaterThanOrEqual(1);
    expect(before.summary.MATCHED).toBeGreaterThanOrEqual(1);
    expect(before.summary.AMOUNT_MISMATCH).toBeGreaterThanOrEqual(1);
    expect(before.summary.MISSING_IN_RENTFLOW).toBeGreaterThanOrEqual(1);
    expect(before.summary.MISSING_IN_BANK).toBeGreaterThanOrEqual(1);
    expect(before.summary.DUPLICATE).toBeGreaterThanOrEqual(1);
    expect(before.summary.AMBIGUOUS).toBeGreaterThanOrEqual(1);

    const uniqueCsv = [
      "bank_tx_id,reference_code,amount,direction,tx_time,status,description",
      `FT-IDEMP-${Date.now()},910000101,13000000,CREDIT,2026-12-09T09:05:00Z,SUCCESS,Test idempotent import`,
    ].join("\n");

    const first = await importBankStatementCsv(admin, DEMO_USERS.ADMIN.id, {
      fileName: "idempotent-check.csv",
      csvContent: uniqueCsv,
    });
    expect(first.alreadyImported).toBe(false);

    const midCount = (await getReconciliationOverview(admin)).items.length;

    // Nhập lại đúng cùng tệp CSV -> KHÔNG tạo thêm bản ghi
    const second = await importBankStatementCsv(admin, DEMO_USERS.ADMIN.id, {
      fileName: "idempotent-check.csv",
      csvContent: uniqueCsv,
    });
    expect(second.alreadyImported).toBe(true);
    expect(second.batchId).toBe(first.batchId);

    const afterCount = (await getReconciliationOverview(admin)).items.length;
    expect(afterCount).toBe(midCount);

    // Dọn đợt test tạm để giữ sạch dataset demo
    await admin.from("bank_statement_batches").delete().eq("id", first.batchId);
  });

  it("allows manual resolution of ambiguous/mismatch item with audit log WITHOUT mutating payment or deposit state", async () => {
    const recon = await getReconciliationOverview(admin);
    const ambiguous = recon.items.find((i) => i.matchStatus === "AMBIGUOUS");
    expect(ambiguous).toBeDefined();
    expect(ambiguous!.paymentId).toBeNull();
    expect(ambiguous!.candidates.length).toBeGreaterThanOrEqual(1);

    const candidatePaymentId = ambiguous!.candidates[0].paymentId;
    const { data: paymentBefore } = await admin
      .from("payments")
      .select("status, paid_amount")
      .eq("id", candidatePaymentId)
      .single();

    await resolveReconciliationItem(admin, DEMO_USERS.ADMIN.id, ambiguous!.id, {
      resolutionStatus: "MANUALLY_MATCHED",
      resolutionNote: "Đã đối chiếu sao kê thủ công theo biên lai mã 910000104, không thay đổi sổ cái.",
      linkedPaymentId: candidatePaymentId,
    });

    // Kiểm tra bản ghi đối soát đã lưu & giữ nguyên trạng thái payment (không tự đánh dấu/giải ngân)
    const afterRecon = await getReconciliationOverview(admin);
    const updated = afterRecon.items.find((i) => i.id === ambiguous!.id);
    expect(updated?.resolutionStatus).toBe("MANUALLY_MATCHED");
    expect(updated?.resolutionNote).toContain("910000104");

    const { data: paymentAfter } = await admin
      .from("payments")
      .select("status, paid_amount")
      .eq("id", candidatePaymentId)
      .single();
    expect(paymentAfter).toEqual(paymentBefore);

    const { data: audits } = await admin
      .from("audit_logs")
      .select("action, entity_id")
      .eq("action", "ADMIN_RECONCILIATION_RESOLVE")
      .eq("entity_id", ambiguous!.id);
    expect((audits ?? []).length).toBeGreaterThanOrEqual(1);
  });

  it("tracks rule-based risk alerts and persists resolution history + audit log", async () => {
    const before = await getRiskOverview(admin);
    expect(before.rules).toHaveLength(5);
    expect(before.items.length).toBeGreaterThanOrEqual(2);

    const target = before.items[0];
    await updateRiskAlertStatus(admin, DEMO_USERS.ADMIN.id, target.id, {
      status: "INVESTIGATING",
      reason: "Đã liên hệ chủ nhà và kiểm tra lịch sử giao dịch trên hệ thống.",
    });

    const after = await getRiskOverview(admin);
    const updated = after.items.find((a) => a.id === target.id);
    expect(updated?.status).toBe("INVESTIGATING");
    expect(updated?.histories.length).toBeGreaterThanOrEqual(2);
    expect(updated?.histories[0].toStatus).toBe("INVESTIGATING");
    expect(updated?.histories[0].reason).toContain("kiểm tra lịch sử");
  });

  it("computes simulated escrow balances with 3-way distinction and separates platform fee revenue from rent/deposit", async () => {
    const [escrow, revenue, props, feePool] = await Promise.all([
      getEscrowOverview(admin),
      getRevenueOverview(admin),
      listProperties(admin),
      getFeePoolOverview(admin),
    ]);

    // Tính tổng tiền cọc đang giữ trực tiếp từ bảng deposits để chứng minh số tổng khớp 100% dữ liệu nguồn
    const { data: heldRows } = await admin
      .from("deposits")
      .select("paid_amount::text, status")
      .in("status", ["RECORDED", "PENDING_REFUND", "PENDING_DISPUTE"]);
    const expectedHeld = (heldRows ?? []).reduce((sum, r) => sum + BigInt(r.paid_amount), 0n);

    expect(expectedHeld).toBeGreaterThanOrEqual(22_000_000n);
    expect(BigInt(escrow.balances.depositHeld)).toBe(expectedHeld);
    expect(BigInt(escrow.balances.overpaidSurplus)).toBeGreaterThanOrEqual(700_000n);
    expect(BigInt(escrow.balances.rentflowRecordedBalance)).toBe(
      expectedHeld + BigInt(escrow.balances.overpaidSurplus),
    );
    expect(BigInt(escrow.balances.bankStatementBalance)).toBe(27_200_000n);
    expect(escrow.contracts.length).toBeGreaterThanOrEqual(3);
    expect(escrow.movements.length).toBeGreaterThanOrEqual(4);

    // Revenue: CHỈ gồm phí RentFlow (300k đã thu, 150k phải thu), TUYỆT ĐỐI KHÔNG cộng tiền cọc hay tiền thuê!
    expect(BigInt(revenue.summary.collectedTotal)).toBe(300_000n);
    expect(BigInt(revenue.summary.receivableTotal)).toBe(150_000n);
    expect(BigInt(revenue.excludedPassThrough.depositHeld)).toBe(expectedHeld);
    expect(BigInt(revenue.summary.collectedTotal)).toBeLessThan(expectedHeld);
    // Chỉ hiển thị loại phí có dữ liệu (CONTRACT_SERVICE_FEE), không hiển thị gói thuê bao rỗng
    expect(revenue.byType.map((t) => t.feeType)).toEqual(["CONTRACT_SERVICE_FEE"]);

    // Properties: có phòng trống và hợp đồng sắp hết hạn
    expect(props.summary.vacant).toBeGreaterThanOrEqual(1);
    expect(props.summary.occupied).toBeGreaterThanOrEqual(2);
    expect(props.summary.expiringSoon).toBeGreaterThanOrEqual(1);

    // Fee Pool XLM: có bằng chứng Testnet đã xác minh và phân biệt rõ fixture
    expect(feePool.totals.verifiedTxCount).toBeGreaterThanOrEqual(5);
    expect(feePool.totals.fixtureCount).toBeGreaterThanOrEqual(1);
    const topup = feePool.history.find((h) => h.id === ADMIN_DEMO_IDS.FEE_POOL_TOPUP);
    expect(topup?.sourceOrigin).toBe("DEMO_FIXTURE");
    expect(topup?.txHash).toBeNull();
  });

  it("matches report summary totals with source data and exports masked CSV with audit log", async () => {
    const adminUser = {
      id: DEMO_USERS.ADMIN.id,
      role: "ADMIN_DEMO" as const,
      fullName: DEMO_USERS.ADMIN.fullName,
      phone: DEMO_USERS.ADMIN.phone,
      adminScope: "OPERATOR" as const,
    };

    const [summary, escrow] = await Promise.all([
      getReportsSummary(admin, adminUser),
      getEscrowOverview(admin),
    ]);
    expect(summary.datasets).toHaveLength(8);
    expect(BigInt(summary.totals.revenueCollected)).toBe(300_000n);
    expect(summary.totals.escrowHeldAmount).toBe(escrow.balances.depositHeld);

    const exportedUsers = await exportReportCsv(admin, adminUser, "users");
    expect(exportedUsers.csv).toContain("090***0001");
    expect(exportedUsers.csv).not.toContain("0900000001");

    const exportedRevenue = await exportReportCsv(admin, adminUser, "revenue");
    expect(exportedRevenue.csv).toContain("150000");
  });

  it("RLS blocks anon and authenticated (non-admin) users from all new admin tables and privileged profile columns", async () => {
    const anon = createTestAnonClient();
    const adminTables = [
      "properties",
      "bank_statement_batches",
      "bank_statement_rows",
      "reconciliation_items",
      "risk_alerts",
      "risk_alert_histories",
      "platform_fee_entries",
      "fee_pool_ledger",
      "admin_sessions",
    ];

    for (const table of adminTables) {
      const { error } = await anon.from(table).select("*").limit(1);
      expect(error, `anon should be blocked on ${table}`).not.toBeNull();
      expect(error?.message).toMatch(/permission denied/i);
    }

    // Tạo user thường và kiểm tra không đọc được các bảng admin & không tự sửa được kyc_status/admin_scope/account_status
    const testEmail = `rls_admin_v2_${Date.now()}@rentflow.local`;
    const created = await admin.auth.admin.createUser({
      email: testEmail,
      password: "test-password-123",
      email_confirm: true,
      user_metadata: { full_name: "RLS Tester" },
    });
    const uid = created.data.user!.id;

    try {
      const userClient = await createTestUserSessionClient(testEmail);
      for (const table of adminTables) {
        const { error } = await userClient.from(table).select("*").limit(1);
        expect(error, `authenticated should be blocked on ${table}`).not.toBeNull();
        expect(error?.message).toMatch(/permission denied/i);
      }

      const { error: scopeErr } = await userClient
        .from("profiles")
        .update({ admin_scope: "OPERATOR" })
        .eq("id", uid);
      expect(scopeErr).not.toBeNull();
      expect(scopeErr?.message).toMatch(/permission denied/i);

      const { error: kycErr } = await userClient
        .from("profiles")
        .update({ kyc_status: "VERIFIED" })
        .eq("id", uid);
      expect(kycErr).not.toBeNull();
      expect(kycErr?.message).toMatch(/permission denied/i);

      const { error: lockErr } = await userClient
        .from("profiles")
        .update({ account_status: "ACTIVE" })
        .eq("id", uid);
      expect(lockErr).not.toBeNull();
      expect(lockErr?.message).toMatch(/permission denied/i);
    } finally {
      await admin.from("profiles").delete().eq("id", uid);
      await admin.auth.admin.deleteUser(uid);
    }
  });
});
