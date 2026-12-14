import "@/../tests/setup";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { settlePayment } from "@/domain/contracts/settlement";
import {
  createDepositPayment,
  createRentPayment,
  getPaymentById,
  recheckPayment,
  simulatePaymentConfirm,
} from "@/domain/payments/service";
import { SupabasePaymentRepository } from "@/domain/payments/repository";
import type { SessionUser } from "@/domain/dto";
import { createTestAdminClient } from "./helpers";

describe("Integration: UNDERPAID -> CONFIRMED atomic settlement & payment ownership", () => {
  const admin = createTestAdminClient();
  const repo = new SupabasePaymentRepository(admin);

  const landlord: SessionUser = {
    id: "00000000-0000-0000-0000-000000000001",
    role: "LANDLORD",
    fullName: "Nguyễn Văn An",
    phone: "0900000001",
  };
  const tenant: SessionUser = {
    id: "00000000-0000-0000-0000-000000000002",
    role: "TENANT",
    fullName: "Trần Thị Bình",
    phone: "0900000002",
  };
  const stranger: SessionUser = {
    id: "00000000-0000-0000-0000-000000000003",
    role: "TENANT",
    fullName: "Lê Văn Cường",
    phone: "0900000003",
  };
  const adminViewer: SessionUser = {
    id: "00000000-0000-0000-0000-000000000005",
    role: "ADMIN_DEMO",
    adminScope: "VIEWER",
    fullName: "Kiểm toán viên",
    phone: "0900000005",
  };

  let contractId = "";

  beforeAll(async () => {
    const { data: contract, error } = await admin
      .from("rental_contracts")
      .insert({
        landlord_id: landlord.id,
        tenant_id: tenant.id,
        tenant_phone_invited: tenant.phone,
        room_label: `Underpaid Upgrade Test ${Date.now()}`,
        rent_amount: 4000000,
        deposit_amount: 5000000,
        start_date: "2026-01-01",
        end_date: "2026-06-30",
        due_day: 5,
        late_fee_bps_per_day: 50,
        terms_text: "Test underpaid upgrade settlement",
        status: "ACTIVE",
      })
      .select("id")
      .single();

    if (error || !contract) {
      throw new Error(`Failed to create test contract: ${error?.message}`);
    }
    contractId = contract.id;

    await admin.from("deposits").insert({
      contract_id: contractId,
      status: "UNPAID",
      paid_amount: 0,
      refund_amount: 0,
      deducted_amount: 0,
    });

    await admin.from("rent_periods").insert({
      contract_id: contractId,
      period_no: 1,
      due_date: "2026-02-05",
      amount_due: 4000000,
      amount_paid: 0,
      late_days: 0,
      late_fee: 0,
      status: "AWAITING_PAYMENT",
    });
  });

  afterAll(async () => {
    if (!contractId) return;
    await admin.from("payment_events").delete().in(
      "order_code",
      (
        (await admin.from("payments").select("order_code").eq("contract_id", contractId)).data ?? []
      ).map((p) => p.order_code),
    );
    await admin.from("onchain_txs").delete().eq("contract_id", contractId);
    await admin.from("payments").delete().eq("contract_id", contractId);
    await admin.from("rent_periods").delete().eq("contract_id", contractId);
    await admin.from("deposits").delete().eq("contract_id", contractId);
    await admin.from("rental_contracts").delete().eq("id", contractId);
  });

  it("upgrades DEPOSIT from UNDERPAID (UNPAID) to CONFIRMED (RECORDED) via settle_payment_atomic", async () => {
    const depPay = await createDepositPayment(
      { contractId, provider: "SIMULATED", user: tenant },
      { repo },
    );

    // Ownership checks on getPaymentById & recheckPayment
    await expect(getPaymentById(depPay.id, { repo, user: stranger })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(recheckPayment(depPay.id, { repo, user: stranger })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(recheckPayment(depPay.id, { repo, user: adminViewer })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    expect((await getPaymentById(depPay.id, { repo, user: adminViewer })).id).toBe(depPay.id);
    expect((await getPaymentById(depPay.id, { repo, user: landlord })).id).toBe(depPay.id);

    // Step 1: UNDERPAID -> deposit remains UNPAID and settled_at remains NULL
    await simulatePaymentConfirm(
      { paymentId: depPay.id, scenario: "UNDERPAID", user: tenant },
      { repo, settlePaymentFn: (_db, pid) => settlePayment(admin, pid) },
    );

    const { data: depMid } = await admin
      .from("deposits")
      .select("status, paid_amount")
      .eq("contract_id", contractId)
      .single();
    expect(depMid?.status).toBe("UNPAID");

    const { data: payMid } = await admin
      .from("payments")
      .select("status, settled_at")
      .eq("id", depPay.id)
      .single();
    expect(payMid?.status).toBe("UNDERPAID");
    expect(payMid?.settled_at).toBeNull();

    // Step 2: Top up FULL -> deposit upgrades to RECORDED and settled_at is stamped
    await simulatePaymentConfirm(
      { paymentId: depPay.id, scenario: "FULL", user: tenant },
      { repo, settlePaymentFn: (_db, pid) => settlePayment(admin, pid) },
    );

    const { data: depAfter } = await admin
      .from("deposits")
      .select("status, paid_amount")
      .eq("contract_id", contractId)
      .single();
    expect(depAfter?.status).toBe("RECORDED");
    expect(Number(depAfter?.paid_amount)).toBe(5000000);

    const { data: payAfter } = await admin
      .from("payments")
      .select("status, settled_at, settled_amount")
      .eq("id", depPay.id)
      .single();
    expect(payAfter?.status).toBe("CONFIRMED");
    expect(payAfter?.settled_at).not.toBeNull();
    expect(Number(payAfter?.settled_amount)).toBe(5000000);
  });

  it("upgrades RENT period from UNDERPAID (PARTIALLY_PAID) to CONFIRMED (PAID) without double-counting", async () => {
    const rentPay = await createRentPayment(
      { contractId, periodNo: 1, provider: "SIMULATED", user: tenant },
      { repo },
    );

    // Step 1: UNDERPAID -> period becomes PARTIALLY_PAID, repeated settle is idempotent
    await simulatePaymentConfirm(
      { paymentId: rentPay.id, scenario: "UNDERPAID", user: tenant },
      { repo, settlePaymentFn: (_db, pid) => settlePayment(admin, pid) },
    );
    await settlePayment(admin, rentPay.id); // idempotent repeat

    const { data: pMid } = await admin
      .from("rent_periods")
      .select("status, amount_paid")
      .eq("contract_id", contractId)
      .eq("period_no", 1)
      .single();
    expect(pMid?.status).toBe("PARTIALLY_PAID");
    expect(Number(pMid?.amount_paid)).toBe(7000);

    // Step 2: Top up FULL -> period becomes PAID with exact amount_paid = 4,000,000 (no double-count!)
    await simulatePaymentConfirm(
      { paymentId: rentPay.id, scenario: "FULL", user: tenant },
      { repo, settlePaymentFn: (_db, pid) => settlePayment(admin, pid) },
    );

    const { data: pAfter } = await admin
      .from("rent_periods")
      .select("status, amount_paid")
      .eq("contract_id", contractId)
      .eq("period_no", 1)
      .single();
    expect(pAfter?.status).toBe("PAID");
    expect(Number(pAfter?.amount_paid)).toBe(4000000);

    const { data: payAfter } = await admin
      .from("payments")
      .select("status, settled_at, settled_amount")
      .eq("id", rentPay.id)
      .single();
    expect(payAfter?.status).toBe("CONFIRMED");
    expect(payAfter?.settled_at).not.toBeNull();
    expect(Number(payAfter?.settled_amount)).toBe(4000000);
  });
});
