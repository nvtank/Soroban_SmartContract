import "@/../tests/setup";
import { beforeAll, describe, expect, it } from "vitest";
import { assertLocalDatabaseOnly } from "@/../tests/safety";
import { createTestAdminClient } from "./helpers";
import { createSupabaseDomainRepository } from "@/domain/supabase-repository";
import { createContract, confirmContract } from "@/domain/contracts/service";
import {
  createDepositPayment,
  createRentPayment,
  simulatePaymentConfirm,
} from "@/domain/payments/service";
import { SupabasePaymentRepository } from "@/domain/payments/repository";
import { settlePayment } from "@/domain/contracts/settlement";
import { overview, live } from "@/domain/admin/metrics";
import { getContract, getUser, listContracts, listPayments, listUsers } from "@/domain/admin/records";
import { listProperties } from "@/domain/admin/properties";
import { getEscrowOverview } from "@/domain/admin/escrow";
import { getRevenueOverview } from "@/domain/admin/revenue";
import { getReportsSummary } from "@/domain/admin/reports";
import { listAudit } from "@/domain/admin/events";
import { getSyncWatermark } from "@/domain/admin/sync";
import { seedAdminDemoDataset } from "@/lib/admin/seed-admin-demo";
import { DEMO_USERS } from "@/lib/supabase/demo-accounts";
import type { SessionUser } from "@/domain/dto";

describe("Admin Dashboard — Real End-to-End Data Flow & Cross-Reference Consistency", () => {
  const admin = createTestAdminClient();

  const landlordUser: SessionUser = {
    id: DEMO_USERS.LANDLORD.id,
    role: "LANDLORD",
    fullName: DEMO_USERS.LANDLORD.fullName,
    phone: DEMO_USERS.LANDLORD.phone,
  };
  const tenantUser: SessionUser = {
    id: DEMO_USERS.TENANT_1.id,
    role: "TENANT",
    fullName: DEMO_USERS.TENANT_1.fullName,
    phone: DEMO_USERS.TENANT_1.phone,
  };
  const adminUser: SessionUser = {
    id: DEMO_USERS.ADMIN.id,
    role: "ADMIN_DEMO",
    fullName: DEMO_USERS.ADMIN.fullName,
    phone: DEMO_USERS.ADMIN.phone,
    adminScope: "OPERATOR",
  };

  beforeAll(async () => {
    assertLocalDatabaseOnly();
    process.env.DEMO_MODE = "true";
    process.env.PAYMENT_MODE = "simulated";
    process.env.ONCHAIN_AUTO_FLUSH = "false";
    await admin
      .from("bank_statement_batches")
      .delete()
      .eq("file_name", "sao-ke-ngan-hang-mo-phong-demo.csv");
    await seedAdminDemoDataset(admin);
  });

  it("reflects landlord contract creation, tenant confirmation, deposit and rent settlement consistently across every admin module", async () => {
    const repo = createSupabaseDomainRepository(admin);
    const paymentRepo = new SupabasePaymentRepository(admin);
    const uniqueTag = Date.now().toString(36).toUpperCase();
    const uniqueRoom = `Phòng 808 - Đối Chiếu ${uniqueTag}`;
    const rentAmount = "5500000";
    const depositAmount = "11000000";

    const [
      syncBefore,
      overviewBefore,
      propsBefore,
      landlordBefore,
      tenantBefore,
      escrowBefore,
    ] = await Promise.all([
      getSyncWatermark(admin),
      overview(admin),
      listProperties(admin),
      getUser(admin, landlordUser.id),
      getUser(admin, tenantUser.id),
      getEscrowOverview(admin),
    ]);

    // Đảm bảo ngay ở trạng thái ban đầu các module đã đối chiếu khớp nhau 100%
    expect(overviewBefore.kpis.properties).toEqual({
      total: propsBefore.summary.total,
      occupied: propsBefore.summary.occupied,
      vacant: propsBefore.summary.vacant,
      maintenance: propsBefore.summary.maintenance,
    });
    expect(overviewBefore.kpis.deposits.heldAmount).toBe(escrowBefore.balances.depositHeld);
    expect(overviewBefore.kpis.escrow?.unreconciledAmount).toBe(escrowBefore.balances.unreconciledAmount);

    let createdContractId: string | null = null;
    const createdPaymentIds: string[] = [];

    try {
      // ------------------------------------------------------------------
      // BƯỚC 1: Chủ nhà tạo hợp đồng mới mời người thuê 1 (0900000002)
      // ------------------------------------------------------------------
      const created = await createContract(
        repo,
        {
          roomLabel: uniqueRoom,
          rentAmount,
          depositAmount,
          startDate: "2026-12-01",
          endDate: "2027-11-30",
          dueDay: 5,
          lateFeeBpsPerDay: 50,
          termsText: "Điều khoản kiểm thử luồng dữ liệu đối chiếu thực tế trên Admin Dashboard.",
          tenantPhoneInvited: tenantUser.phone,
        },
        landlordUser,
      );
      createdContractId = created.id;

      const [
        syncAfterCreate,
        overviewAfterCreate,
        propsAfterCreate,
        contractsList,
        contractsSearchLandlord,
        contractsSearchTenant,
        contractDetail,
        landlordAfterCreate,
        tenantAfterCreate,
        escrowAfterCreate,
        reportsAfterCreate,
        liveAfterCreate,
        auditAfterCreate,
      ] = await Promise.all([
        getSyncWatermark(admin),
        overview(admin),
        listProperties(admin),
        listContracts(admin, { page: 1, pageSize: 20, q: uniqueRoom }),
        listContracts(admin, { page: 1, pageSize: 50, q: "Nguyễn Văn An" }),
        listContracts(admin, { page: 1, pageSize: 50, q: "Trần Thị Bình" }),
        getContract(admin, created.id),
        getUser(admin, landlordUser.id),
        getUser(admin, tenantUser.id),
        getEscrowOverview(admin),
        getReportsSummary(admin, adminUser),
        live(admin),
        listAudit(admin, { page: 1, pageSize: 10 }),
      ]);

      // 1. Watermark đổi ngay lập tức
      expect(syncAfterCreate.revision).not.toBe(syncBefore.revision);
      expect(syncAfterCreate.counts.contracts).toBe(syncBefore.counts.contracts + 1);

      // 2. Overview KPIs + Properties khớp nhau 100%
      expect(overviewAfterCreate.kpis.contracts.total).toBe(overviewBefore.kpis.contracts.total + 1);
      expect(overviewAfterCreate.kpis.contracts.byStatus.PENDING_CONFIRMATION).toBe(
        overviewBefore.kpis.contracts.byStatus.PENDING_CONFIRMATION + 1,
      );
      expect(overviewAfterCreate.kpis.properties).toEqual({
        total: propsAfterCreate.summary.total,
        occupied: propsAfterCreate.summary.occupied,
        vacant: propsAfterCreate.summary.vacant,
        maintenance: propsAfterCreate.summary.maintenance,
      });
      expect(propsAfterCreate.summary.total).toBe(propsBefore.summary.total + 1);
      expect(propsAfterCreate.summary.vacant).toBe(propsBefore.summary.vacant + 1);

      // 3. Danh sách hợp đồng & tìm kiếm theo tên chủ nhà / người thuê chính xác
      expect(contractsList.total).toBe(1);
      const row = contractsList.items[0];
      expect(row.id).toBe(created.id);
      expect(row.roomLabel).toBe(uniqueRoom);
      expect(row.status).toBe("PENDING_CONFIRMATION");
      expect(row.landlordId).toBe(landlordUser.id);
      expect(row.landlordLabel).toBe("Nguyễn Văn An");
      expect(row.landlordPhoneMasked).toBe("090***0001");
      expect(row.tenantId).toBe(tenantUser.id);
      expect(row.tenantLabel).toBe("Trần Thị Bình");
      expect(row.tenantPhoneMasked).toBe("090***0002");
      expect(row.rentAmount).toBe(rentAmount);
      expect(row.depositAmount).toBe(depositAmount);
      expect(contractsSearchLandlord.items.some((c) => c.id === created.id)).toBe(true);
      expect(contractsSearchTenant.items.some((c) => c.id === created.id)).toBe(true);

      // 4. Chi tiết hợp đồng có đủ kỳ thuê + thông tin chính xác chủ nhà / người thuê + sự kiện
      expect(contractDetail.landlordId).toBe(landlordUser.id);
      expect(contractDetail.tenantId).toBe(tenantUser.id);
      expect(contractDetail.periods.length).toBe(12);
      expect(contractDetail.events.some((e) => e.action === "CONTRACT_CREATED" && e.summary.includes(uniqueRoom))).toBe(
        true,
      );

      // 5. Hồ sơ Chủ nhà & Người thuê đều tăng contractCount +1 và liệt kê hợp đồng mới
      expect(landlordAfterCreate.contractCount).toBe(landlordBefore.contractCount + 1);
      expect(landlordAfterCreate.contracts.some((c) => c.id === created.id)).toBe(true);
      expect(tenantAfterCreate.contractCount).toBe(tenantBefore.contractCount + 1);
      expect(tenantAfterCreate.contracts.some((c) => c.id === created.id)).toBe(true);

      // 6. Lưu ký, Báo cáo, Trực tiếp & Nhật ký kiểm toán đồng nhất
      const escrowRow = escrowAfterCreate.contracts.find((c) => c.contractId === created.id);
      expect(escrowRow).toBeDefined();
      expect(escrowRow?.landlordId).toBe(landlordUser.id);
      expect(escrowRow?.tenantId).toBe(tenantUser.id);
      expect(escrowRow?.depositStatus).toBe("UNPAID");
      expect(reportsAfterCreate.totals.contracts).toBe(overviewAfterCreate.kpis.contracts.total);
      expect(reportsAfterCreate.totals.properties).toBe(propsAfterCreate.summary.total);
      expect(liveAfterCreate.events.some((e) => e.action === "CONTRACT_CREATED" && e.target?.id === created.id)).toBe(
        true,
      );
      expect(auditAfterCreate.items.some((a) => a.action === "CONTRACT_CREATED" && a.entityId === created.id)).toBe(
        true,
      );

      // ------------------------------------------------------------------
      // BƯỚC 2: Người thuê xác nhận hợp đồng -> PENDING_CONFIRMATION => ACTIVE
      // ------------------------------------------------------------------
      await confirmContract(repo, created.id, tenantUser);

      const [syncAfterConfirm, overviewAfterConfirm, propsAfterConfirm, detailAfterConfirm] = await Promise.all([
        getSyncWatermark(admin),
        overview(admin),
        listProperties(admin),
        getContract(admin, created.id),
      ]);

      expect(syncAfterConfirm.revision).not.toBe(syncAfterCreate.revision);
      expect(detailAfterConfirm.status).toBe("ACTIVE");
      expect(overviewAfterConfirm.kpis.contracts.byStatus.ACTIVE).toBe(
        overviewAfterCreate.kpis.contracts.byStatus.ACTIVE + 1,
      );
      expect(propsAfterConfirm.summary.occupied).toBe(propsAfterCreate.summary.occupied + 1);
      expect(overviewAfterConfirm.kpis.properties?.occupied).toBe(propsAfterConfirm.summary.occupied);
      const newProp = propsAfterConfirm.items.find((p) => p.currentContractId === created.id);
      expect(newProp?.occupancyStatus).toBe("OCCUPIED");
      expect(newProp?.landlordId).toBe(landlordUser.id);
      expect(newProp?.tenantId).toBe(tenantUser.id);

      // ------------------------------------------------------------------
      // BƯỚC 3: Người thuê nạp tiền cọc (mô phỏng) -> đối chiếu Lưu ký / Thanh toán / Doanh thu / Báo cáo
      // ------------------------------------------------------------------
      const depositPay = await createDepositPayment(
        { contractId: created.id, user: tenantUser, provider: "SIMULATED" },
        { repo: paymentRepo },
      );
      createdPaymentIds.push(depositPay.id);

      await simulatePaymentConfirm(
        { paymentId: depositPay.id, user: tenantUser, scenario: "FULL" },
        { repo: paymentRepo, settlePaymentFn: (_db, pid) => settlePayment(admin, pid) },
      );

      // ------------------------------------------------------------------
      // BƯỚC 4: Người thuê thanh toán tiền thuê kỳ 1 (mô phỏng)
      // ------------------------------------------------------------------
      const rentPay = await createRentPayment(
        { contractId: created.id, periodNo: 1, user: tenantUser, provider: "SIMULATED" },
        { repo: paymentRepo },
      );
      createdPaymentIds.push(rentPay.id);

      await simulatePaymentConfirm(
        { paymentId: rentPay.id, user: tenantUser, scenario: "FULL" },
        { repo: paymentRepo, settlePaymentFn: (_db, pid) => settlePayment(admin, pid) },
      );

      const [
        overviewAfterPay,
        escrowAfterPay,
        revenueAfterPay,
        reportsAfterPay,
        paymentsAfterPay,
        detailAfterPay,
        usersSearchByPhone,
      ] = await Promise.all([
        overview(admin),
        getEscrowOverview(admin),
        getRevenueOverview(admin),
        getReportsSummary(admin, adminUser),
        listPayments(admin, { page: 1, pageSize: 20, q: uniqueRoom }),
        getContract(admin, created.id),
        listUsers(admin, { page: 1, pageSize: 10, q: "0002" }),
      ]);

      // Tiền cọc đang giữ tăng đúng 11.000.000 đ và khớp tuyệt đối giữa Overview, Lưu ký, Doanh thu (loại trừ) và Báo cáo
      const expectedHeld = BigInt(escrowBefore.balances.depositHeld) + BigInt(depositAmount);
      expect(BigInt(overviewAfterPay.kpis.deposits.heldAmount)).toBe(expectedHeld);
      expect(BigInt(escrowAfterPay.balances.depositHeld)).toBe(expectedHeld);
      expect(BigInt(revenueAfterPay.excludedPassThrough.depositHeld)).toBe(expectedHeld);
      expect(BigInt(reportsAfterPay.totals.escrowHeldAmount)).toBe(expectedHeld);

      // Giao dịch thanh toán xuất hiện đủ 2 lệnh (DEPOSIT + RENT) với đúng businessAmount
      expect(paymentsAfterPay.total).toBe(2);
      const depRow = paymentsAfterPay.items.find((p) => p.id === depositPay.id);
      const rentRow = paymentsAfterPay.items.find((p) => p.id === rentPay.id);
      expect(depRow?.status).toBe("CONFIRMED");
      expect(depRow?.businessAmount).toBe(depositAmount);
      expect(rentRow?.status).toBe("CONFIRMED");
      expect(rentRow?.businessAmount).toBe(rentAmount);

      // Chi tiết hợp đồng phản ánh đúng cọc RECORDED + kỳ 1 PAID đủ tiền thuê
      expect(detailAfterPay.depositStatus).toBe("RECORDED");
      expect(detailAfterPay.periods[0].status).toBe("PAID");
      expect(detailAfterPay.periods[0].amountPaid).toBe(rentAmount);

      // Tìm kiếm người dùng theo 4 số cuối SĐT hoạt động chính xác mà vẫn che SĐT
      expect(usersSearchByPhone.items.some((u) => u.id === tenantUser.id && u.phoneMasked === "090***0002")).toBe(
        true,
      );
    } finally {
      if (createdContractId) {
        if (createdPaymentIds.length > 0) {
          await admin.from("audit_logs").delete().in("entity_id", createdPaymentIds);
        }
        await admin.from("audit_logs").delete().eq("entity_id", createdContractId);
        await admin.from("audit_logs").delete().like("entity_id", `${createdContractId}:%`);
        await admin.from("rental_contracts").delete().eq("id", createdContractId);
      }
    }
  });
});
