import "@/../tests/setup";
import { describe, it, expect, beforeEach, afterEach, beforeAll, afterAll, vi } from "vitest";
import { GET as getContractOnchain } from "@/app/api/contracts/[id]/onchain/route";
import { POST as retryOnchain } from "@/app/api/onchain/[id]/retry/route";
import { POST as flushOnchainJob } from "@/app/api/jobs/flush-onchain/route";
import { GET as getPublicFeed } from "@/app/api/public/onchain-feed/route";
import * as sessionMod from "@/lib/supabase/session";
import * as adminAuthMod from "@/lib/admin/auth";
import { ApiError } from "@/lib/api/http";
import type { SessionUser } from "@/domain/dto";
import { createTestAdminClient } from "./helpers";

describe("Stellar On-chain Route Handlers", () => {
  const admin = createTestAdminClient();
  let testLandlordId = "";
  let testContractId = "";
  let testFailedTxId = "";
  const nonExistentContractId = "00000000-0000-0000-0000-000000000000";
  const dummyTxId = "00000000-0000-0000-0000-000000000001";

  function mockUser(user: SessionUser | null) {
    vi.spyOn(sessionMod, "requireUser").mockImplementation(async () => {
      if (!user) throw new ApiError("UNAUTHENTICATED");
      return user;
    });
  }

  afterEach(() => {
    vi.restoreAllMocks();
  });

  beforeAll(async () => {
    // Tạo landlord và hợp đồng thật trong DB để kiểm thử quyền truy cập
    const email = `landlord_routes_${Date.now()}@rentflow.local`;
    const res = await admin.auth.admin.createUser({
      email,
      password: "test-password-123",
      email_confirm: true,
      user_metadata: { role: "LANDLORD", full_name: "Stellar Landlord Routes" },
    });
    testLandlordId = res.data.user!.id;

    await admin.from("profiles").upsert({
      id: testLandlordId,
      phone: `09${Date.now().toString().slice(-8)}`,
      full_name: "Stellar Landlord Routes",
      role: "LANDLORD",
    });

    const cRes = await admin
      .from("rental_contracts")
      .insert({
        landlord_id: testLandlordId,
        room_label: "Phòng 101 Test Routes",
        rent_amount: 5000000,
        deposit_amount: 10000000,
        start_date: "2026-01-01",
        end_date: "2026-12-31",
        due_day: 5,
        late_fee_bps_per_day: 50,
        status: "ACTIVE",
      })
      .select("id")
      .single();

    testContractId = cRes.data!.id;

    const txRes = await admin
      .from("onchain_txs")
      .insert({
        contract_id: testContractId,
        action: "create_contract",
        payload_hash: `test-hash-${Date.now()}`,
        args: [testContractId],
        signer: { kind: "PLATFORM" },
        status: "FAILED",
        retry_count: 1,
        error: "Simulated failure for ownership test",
      })
      .select("id")
      .single();

    testFailedTxId = txRes.data!.id;
  });

  afterAll(async () => {
    if (testContractId) {
      await admin.from("onchain_txs").delete().eq("contract_id", testContractId);
      await admin.from("rental_contracts").delete().eq("id", testContractId);
    }
    if (testLandlordId) {
      await admin.from("profiles").delete().eq("id", testLandlordId);
      await admin.auth.admin.deleteUser(testLandlordId);
    }
  });

  describe("GET /api/contracts/[id]/onchain", () => {
    it("trả về 401 khi không có thông tin xác thực (kể cả khi gửi header giả x-test-user-role)", async () => {
      const req = new Request(`http://localhost/api/contracts/${testContractId}/onchain`, {
        headers: {
          "x-test-user-id": "00000000-0000-0000-0000-000000000004",
          "x-test-user-role": "ADMIN_DEMO",
        },
      });
      const context = { params: Promise.resolve({ id: testContractId }) };

      const res = await getContractOnchain(req, context);
      expect(res.status).toBe(401);
      const json = await res.json();
      expect(json.error.code).toBe("UNAUTHENTICATED");
    });

    it("trả về 404 khi hợp đồng không tồn tại", async () => {
      mockUser({ id: testLandlordId, role: "LANDLORD", fullName: "Landlord", phone: "0900000001" });
      const req = new Request(`http://localhost/api/contracts/${nonExistentContractId}/onchain`);
      const context = { params: Promise.resolve({ id: nonExistentContractId }) };

      const res = await getContractOnchain(req, context);
      expect(res.status).toBe(404);
      const json = await res.json();
      expect(json.error.code).toBe("NOT_FOUND");
    });

    it("trả về 403 khi người dùng không phải là bên tham gia hợp đồng", async () => {
      mockUser({ id: "stranger-user-id", role: "TENANT", fullName: "Stranger", phone: "0900000099" });
      const req = new Request(`http://localhost/api/contracts/${testContractId}/onchain`);
      const context = { params: Promise.resolve({ id: testContractId }) };

      const res = await getContractOnchain(req, context);
      expect(res.status).toBe(403);
      const json = await res.json();
      expect(json.error.code).toBe("FORBIDDEN");
    });

    it("trả về 200 và danh sách giao dịch khi đã xác thực là chủ nhà hợp lệ", async () => {
      mockUser({ id: testLandlordId, role: "LANDLORD", fullName: "Landlord", phone: "0900000001" });
      const req = new Request(`http://localhost/api/contracts/${testContractId}/onchain`);
      const context = { params: Promise.resolve({ id: testContractId }) };

      const res = await getContractOnchain(req, context);
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(Array.isArray(json.data)).toBe(true);
    });

    it("trả về 200 khi người gọi là ADMIN_DEMO đã xác thực", async () => {
      mockUser({
        id: "00000000-0000-0000-0000-000000000004",
        role: "ADMIN_DEMO",
        adminScope: "OPERATOR",
        fullName: "Admin Demo",
        phone: "0900000004",
      });
      const req = new Request(`http://localhost/api/contracts/${testContractId}/onchain`);
      const context = { params: Promise.resolve({ id: testContractId }) };

      const res = await getContractOnchain(req, context);
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(Array.isArray(json.data)).toBe(true);
    });
  });

  describe("POST /api/onchain/[id]/retry", () => {
    it("trả về 401 khi không có thông tin xác thực (chặn header giả x-test-user-role)", async () => {
      const req = new Request(`http://localhost/api/onchain/${testFailedTxId}/retry`, {
        method: "POST",
        headers: {
          "x-test-user-id": testLandlordId,
          "x-test-user-role": "ADMIN_DEMO",
        },
      });
      const context = { params: Promise.resolve({ id: testFailedTxId }) };

      const res = await retryOnchain(req, context);
      expect(res.status).toBe(401);
    });

    it("trả về 403 khi người lạ hoặc ADMIN VIEWER cố gắng retry giao dịch", async () => {
      mockUser({ id: "stranger-user-id", role: "TENANT", fullName: "Stranger", phone: "0900000099" });
      const req1 = new Request(`http://localhost/api/onchain/${testFailedTxId}/retry`, { method: "POST" });
      const res1 = await retryOnchain(req1, { params: Promise.resolve({ id: testFailedTxId }) });
      expect(res1.status).toBe(403);

      mockUser({
        id: "00000000-0000-0000-0000-000000000005",
        role: "ADMIN_DEMO",
        adminScope: "VIEWER",
        fullName: "Viewer",
        phone: "0900000005",
      });
      const req2 = new Request(`http://localhost/api/onchain/${testFailedTxId}/retry`, { method: "POST" });
      const res2 = await retryOnchain(req2, { params: Promise.resolve({ id: testFailedTxId }) });
      expect(res2.status).toBe(403);
    });

    it("trả về 404 khi không tìm thấy giao dịch", async () => {
      mockUser({ id: testLandlordId, role: "LANDLORD", fullName: "Landlord", phone: "0900000001" });
      const req = new Request(`http://localhost/api/onchain/${dummyTxId}/retry`, {
        method: "POST",
      });
      const context = { params: Promise.resolve({ id: dummyTxId }) };

      const res = await retryOnchain(req, context);
      expect(res.status).toBe(404);
      const json = await res.json();
      expect(json.error.code).toBe("NOT_FOUND");
    });
  });

  describe("POST /api/jobs/flush-onchain", () => {
    beforeEach(() => {
      process.env.CRON_SECRET = "super-secret-cron-key";
    });

    const dummyContext = {} as unknown as { params: Promise<Record<string, string>> };

    it("trả về 403 khi gọi job mà không có CRON_SECRET hoặc khi gửi header giả x-test-user-role", async () => {
      const req = new Request("http://localhost/api/jobs/flush-onchain", {
        method: "POST",
        headers: {
          "x-test-user-role": "ADMIN_DEMO",
        },
      });

      const res = await flushOnchainJob(req, dummyContext);
      expect(res.status).toBe(403);
    });

    it("trả về 200 khi có Bearer token khớp CRON_SECRET", async () => {
      const req = new Request("http://localhost/api/jobs/flush-onchain", {
        method: "POST",
        headers: {
          authorization: "Bearer super-secret-cron-key",
        },
      });

      const res = await flushOnchainJob(req, dummyContext);
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.data).toHaveProperty("confirmed");
      expect(json.data).toHaveProperty("failed");
    });

    it("trả về 200 khi người gọi là ADMIN_DEMO quyền OPERATE đã xác thực phiên", async () => {
      vi.spyOn(adminAuthMod, "requireAdmin").mockResolvedValue({
        id: "00000000-0000-0000-0000-000000000004",
        role: "ADMIN_DEMO",
        adminScope: "OPERATOR",
        fullName: "Admin Demo",
        phone: "0900000004",
      });
      const req = new Request("http://localhost/api/jobs/flush-onchain", {
        method: "POST",
      });

      const res = await flushOnchainJob(req, dummyContext);
      expect(res.status).toBe(200);
    });
  });

  describe("GET /api/public/onchain-feed", () => {
    const feedContext = {} as unknown as { params: Promise<Record<string, string>> };

    it("trả về 200 cho người dùng công khai mà không cần xác thực", async () => {
      const req = new Request("http://localhost/api/public/onchain-feed?limit=5");
      const res = await getPublicFeed(req, feedContext);
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(Array.isArray(json.data)).toBe(true);
      expect(res.headers.get("cache-control")).toContain("public");
    });
  });
});
