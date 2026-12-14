import "@/../tests/setup";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { POST as recoveryRequestPost } from "@/app/api/recovery/request/route";
import { POST as recoveryVerifyOtpPost } from "@/app/api/recovery/verify-otp/route";
import { POST as recoveryEkycPost } from "@/app/api/recovery/ekyc/route";
import { POST as recoveryApprovePost } from "@/app/api/recovery/approve/route";
import { POST as recoveryApproveByIdPost } from "@/app/api/recovery/[id]/approve/route";
import { POST as recoveryReissuePost } from "@/app/api/recovery/reissue/route";
import { GET as recoveryGet } from "@/app/api/recovery/route";
import * as sessionMod from "@/lib/supabase/session";
import * as adminAuthMod from "@/lib/admin/auth";
import { createAdminSupabase } from "@/lib/supabase/admin";

describe("Account Recovery Flow (Simulated OTP, eKYC, Admin Approval, Passkey Revocation & Reissue)", () => {
  const admin = createAdminSupabase();
  const originalDemoMode = process.env.DEMO_MODE;

  const testPhone = "0900000002"; // Demo Tenant 1
  const adminOperator = {
    id: "00000000-0000-0000-0000-000000000004",
    role: "ADMIN_DEMO" as const,
    adminScope: "OPERATOR" as const,
    fullName: "Quản trị viên Demo",
    phone: "0900000004",
  };
  let testUserId = "";
  let requestId = "";

  afterEach(() => {
    vi.restoreAllMocks();
  });

  beforeAll(async () => {
    process.env.DEMO_MODE = "true";

    // Ensure test user profile exists
    const { data: profile } = await admin
      .from("profiles")
      .select("id")
      .eq("phone", testPhone)
      .maybeSingle();

    if (profile) {
      testUserId = profile.id;
    } else {
      testUserId = "00000000-0000-0000-0000-000000000002";
      await admin.from("profiles").upsert({
        id: testUserId,
        phone: testPhone,
        full_name: "Test Tenant Recovery",
        role: "TENANT",
      });
    }

    // Insert dummy passkey credential to prove it gets revoked upon approval
    await admin.from("passkey_credentials").upsert({
      user_id: testUserId,
      credential_id: `test_old_cred_${Date.now()}`,
      public_key: "old_public_key_data",
      counter: 10,
    });
  });

  it("Step 1: POST /api/recovery/request initiates recovery and issues simulated OTP", async () => {
    const req = new Request("http://localhost:3000/api/recovery/request", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        phone: testPhone,
        note: "Mất điện thoại, cần khôi phục Passkey",
      }),
    });

    const dummyCtx = { params: Promise.resolve({}) } as unknown as { params: Promise<Record<string, string>> };
    const res = await recoveryRequestPost(req, dummyCtx);
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.data.status).toBe("PENDING");
    expect(json.data.isSimulated).toBe(true);
    expect(json.data.requestId).toBeDefined();

    requestId = json.data.requestId;
  });

  it("Step 1b: POST /api/recovery/ekyc blocks skipping OTP verification", async () => {
    const req = new Request("http://localhost:3000/api/recovery/ekyc", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ requestId, biometricMatchSimulated: true }),
    });
    const dummyCtx = { params: Promise.resolve({}) } as unknown as { params: Promise<Record<string, string>> };
    const res = await recoveryEkycPost(req, dummyCtx);
    expect(res.status).toBe(400);
  });

  it("Step 2: POST /api/recovery/verify-otp verifies OTP for the recovery request", async () => {
    const req = new Request("http://localhost:3000/api/recovery/verify-otp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        requestId: requestId,
        code: "123456",
      }),
    });

    const dummyCtx = { params: Promise.resolve({}) } as unknown as { params: Promise<Record<string, string>> };
    const res = await recoveryVerifyOtpPost(req, dummyCtx);
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.data.otpVerified).toBe(true);
  });

  it("Step 3: POST /api/recovery/ekyc simulates eKYC verification and updates request", async () => {
    const req = new Request("http://localhost:3000/api/recovery/ekyc", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        requestId: requestId,
        idCardNumber: "001234567890",
        biometricMatchSimulated: true,
      }),
    });

    const dummyCtx = { params: Promise.resolve({}) } as unknown as { params: Promise<Record<string, string>> };
    const res = await recoveryEkycPost(req, dummyCtx);
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.data.ekycVerified).toBe(true);
  });

  it("Step 4: GET /api/recovery blocks unauthenticated callers, scopes regular users to own requests, and allows Admin", async () => {
    const dummyCtx = { params: Promise.resolve({}) } as unknown as { params: Promise<Record<string, string>> };

    // Unauthenticated -> 401
    const unauthRes = await recoveryGet(new Request("http://localhost:3000/api/recovery"), dummyCtx);
    expect(unauthRes.status).toBe(401);

    // Other tenant -> cannot see testUserId's request
    vi.spyOn(sessionMod, "requireUser").mockResolvedValue({
      id: "00000000-0000-0000-0000-000000000003",
      role: "TENANT",
      fullName: "Other Tenant",
      phone: "0900000003",
    });
    const otherRes = await recoveryGet(new Request("http://localhost:3000/api/recovery"), dummyCtx);
    const otherJson = await otherRes.json();
    expect(otherRes.status).toBe(200);
    expect(otherJson.data.find((r: { id: string }) => r.id === requestId)).toBeUndefined();

    // Admin -> sees all pending requests including requestId
    vi.spyOn(sessionMod, "requireUser").mockResolvedValue(adminOperator);
    const res = await recoveryGet(new Request("http://localhost:3000/api/recovery"), dummyCtx);
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(Array.isArray(json.data)).toBe(true);

    const found = json.data.find((r: { id: string; phone: string }) => r.id === requestId);
    expect(found).toBeDefined();
    expect(found.phone).toBe(testPhone);
  });

  it("Step 5: POST /api/recovery/approve & /[id]/approve reject unauthenticated callers and approve only for Admin OPERATOR", async () => {
    const dummyCtx = { params: Promise.resolve({}) } as unknown as { params: Promise<Record<string, string>> };

    // Unauthenticated -> 401 on both legacy approve routes
    const unauthApprove1 = await recoveryApprovePost(
      new Request("http://localhost:3000/api/recovery/approve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ requestId }),
      }),
      dummyCtx,
    );
    expect(unauthApprove1.status).toBe(401);

    const unauthApprove2 = await recoveryApproveByIdPost(
      new Request(`http://localhost:3000/api/recovery/${requestId}/approve`, { method: "POST" }),
      { params: Promise.resolve({ id: requestId }) },
    );
    expect(unauthApprove2.status).toBe(401);

    // Verify old passkey exists before approval
    const { data: beforeCreds } = await admin
      .from("passkey_credentials")
      .select("id")
      .eq("user_id", testUserId);
    expect(beforeCreds && beforeCreds.length > 0).toBe(true);

    // Authenticated Admin OPERATOR approves
    vi.spyOn(adminAuthMod, "requireAdmin").mockResolvedValue(adminOperator);
    const req = new Request("http://localhost:3000/api/recovery/approve", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        requestId: requestId,
      }),
    });

    const res = await recoveryApprovePost(req, dummyCtx);
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.data.status).toBe("APPROVED");
    expect(json.data.revokedPasskeysCount).toBeGreaterThan(0);
    expect(json.data.resetToken).toBeDefined();

    // Verify old passkey credentials have been revoked/deleted
    const { data: afterCreds } = await admin
      .from("passkey_credentials")
      .select("id")
      .eq("user_id", testUserId);
    expect(afterCreds).toHaveLength(0);
  });

  it("Step 6: POST /api/recovery/reissue blocks unauthenticated / other users and completes for owner", async () => {
    const dummyCtx = { params: Promise.resolve({}) } as unknown as { params: Promise<Record<string, string>> };

    // Unauthenticated -> 401
    const unauthRes = await recoveryReissuePost(
      new Request("http://localhost:3000/api/recovery/reissue", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ requestId }),
      }),
      dummyCtx,
    );
    expect(unauthRes.status).toBe(401);

    // Wrong user -> 403
    vi.spyOn(sessionMod, "requireUser").mockResolvedValue({
      id: "00000000-0000-0000-0000-000000000003",
      role: "TENANT",
      fullName: "Other Tenant",
      phone: "0900000003",
    });
    const wrongUserRes = await recoveryReissuePost(
      new Request("http://localhost:3000/api/recovery/reissue", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ requestId }),
      }),
      dummyCtx,
    );
    expect(wrongUserRes.status).toBe(403);

    // Owner -> 200 COMPLETED
    vi.spyOn(sessionMod, "requireUser").mockResolvedValue({
      id: testUserId,
      role: "TENANT",
      fullName: "Test Tenant",
      phone: testPhone,
    });
    const req = new Request("http://localhost:3000/api/recovery/reissue", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        requestId: requestId,
      }),
    });

    const res = await recoveryReissuePost(req, dummyCtx);
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.data.status).toBe("COMPLETED");

    // Check DB status is COMPLETED
    const { data: check } = await admin
      .from("recovery_requests")
      .select("status")
      .eq("id", requestId)
      .single();
    expect(check?.status).toBe("COMPLETED");
  });

  afterAll(async () => {
    process.env.DEMO_MODE = originalDemoMode;
    if (requestId) {
      await admin.from("recovery_requests").delete().eq("id", requestId);
    }
  });
});
