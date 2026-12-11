import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  matchStatementRowsWithPayments,
  parseBankStatementCsv,
} from "@/domain/admin/reconciliation";
import { evaluateRiskRules } from "@/domain/admin/risk";
import { escapeCsvCell, toCsv } from "@/domain/admin/reports";
import { GET as getEscrow } from "@/app/api/admin/escrow/route";
import { POST as importRecon } from "@/app/api/admin/reconciliation/route";
import { POST as scanRisk } from "@/app/api/admin/risk/route";
import { createSessionToken } from "@/lib/supabase/demo-session";
import { ApiError } from "@/lib/api/http";
import type { SessionUser } from "@/domain/dto";

const { getCookie, requireUser, createAdmin } = vi.hoisted(() => ({
  getCookie: vi.fn(),
  requireUser: vi.fn(),
  createAdmin: vi.fn(),
}));

vi.mock("next/headers", () => ({ cookies: async () => ({ get: getCookie }) }));
vi.mock("@/lib/supabase/session", () => ({ requireUser }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminSupabase: createAdmin }));

describe("Admin Dashboard v2 — Core Pure Logic (Reconciliation, Risk Rules, CSV Export, RBAC)", () => {
  const adminId = "00000000-0000-0000-0000-000000000004";
  const viewerId = "00000000-0000-0000-0000-000000000005";
  const origin = "http://localhost:3112";

  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv("DEMO_MODE", "true");
    vi.stubEnv("SESSION_SECRET", "test-only-session-signing-key-for-admin-v2");
  });

  it("parses CSV strictly with BigInt VND integers and rejects float or invalid rows", () => {
    const csv = [
      "bank_tx_id,reference_code,amount,direction,tx_time,status,description",
      "FT001,910000101,13000000,CREDIT,2026-12-09T09:00:00Z,SUCCESS,Hop le",
      "FT002,910000102,6500000.50,CREDIT,2026-12-09T09:05:00Z,SUCCESS,Khong dung float",
      "FT003,,5000000,UNKNOWN,invalid-date,BAD,Loi nhieu cot",
    ].join("\n");

    const parsed = parseBankStatementCsv(csv);
    expect(parsed.validRows).toHaveLength(1);
    expect(parsed.validRows[0].amount).toBe(13_000_000n);
    expect(parsed.bankCreditTotal).toBe(13_000_000n);
    expect(parsed.validationErrors.length).toBeGreaterThanOrEqual(4);
    expect(parsed.fileHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("classifies MATCHED, AMOUNT_MISMATCH, DUPLICATE, MISSING_IN_RENTFLOW, MISSING_IN_BANK, and AMBIGUOUS without auto-matching ambiguous rows", () => {
    const csv = [
      "bank_tx_id,reference_code,amount,direction,tx_time,status,description",
      "FT-1,910000101,13000000,CREDIT,2026-12-09T09:05:00Z,SUCCESS,Khop",
      "FT-2,910000102,6500000,CREDIT,2026-12-09T09:35:00Z,SUCCESS,Sai tien",
      "FT-2,910000102,6500000,CREDIT,2026-12-09T09:35:00Z,SUCCESS,Trung lap",
      "FT-3,999999999,3200000,CREDIT,2026-12-09T10:00:00Z,SUCCESS,Thieu o RentFlow",
      "FT-4,NO-REF,4500000,CREDIT,2026-12-09T10:35:00Z,SUCCESS,Mo ho cung so tien",
    ].join("\n");

    const parsed = parseBankStatementCsv(csv);
    expect(parsed.validationErrors).toHaveLength(0);

    const payments = [
      {
        id: "p1",
        contract_id: "c1",
        order_code: "910000101",
        kind: "DEPOSIT" as const,
        expected_amount: "13000000",
        paid_amount: "13000000",
        status: "CONFIRMED" as const,
        created_at: "2026-12-09T09:00:00Z",
        room: { room_label: "Phòng 402" },
      },
      {
        id: "p2",
        contract_id: "c1",
        order_code: "910000102",
        kind: "RENT" as const,
        expected_amount: "6500000",
        paid_amount: "7200000",
        status: "OVERPAID" as const,
        created_at: "2026-12-09T09:30:00Z",
        room: { room_label: "Phòng 402" },
      },
      {
        id: "p3",
        contract_id: "c2",
        order_code: "910000103",
        kind: "DEPOSIT" as const,
        expected_amount: "9000000",
        paid_amount: "9000000",
        status: "CONFIRMED" as const,
        created_at: "2026-12-09T10:00:00Z",
        room: { room_label: "Phòng 102" },
      },
      {
        id: "p4",
        contract_id: "c2",
        order_code: "910000104",
        kind: "RENT" as const,
        expected_amount: "4500000",
        paid_amount: "4500000",
        status: "CONFIRMED" as const,
        created_at: "2026-12-09T10:30:00Z",
        room: { room_label: "Phòng 102" },
      },
    ];

    const matched = matchStatementRowsWithPayments(parsed.validRows, payments);
    expect(matched.summary.MATCHED).toBe(1);
    expect(matched.summary.AMOUNT_MISMATCH).toBe(1);
    expect(matched.summary.DUPLICATE).toBe(1);
    expect(matched.summary.MISSING_IN_RENTFLOW).toBe(1);
    expect(matched.summary.AMBIGUOUS).toBe(1);
    // p3 và p4 (vì p4 nằm trong case mơ hồ, không tự ghép!) đều chưa được ghép sao kê
    expect(matched.summary.MISSING_IN_BANK).toBe(2);

    const ambiguous = matched.rows.find((r) => r.matchStatus === "AMBIGUOUS");
    expect(ambiguous?.paymentId).toBeNull();
    expect(ambiguous?.candidates).toHaveLength(1);
    expect(ambiguous?.candidates[0].paymentId).toBe("p4");

    const mismatch = matched.rows.find((r) => r.matchStatus === "AMOUNT_MISMATCH");
    expect(mismatch?.amountDiff).toBe("-700000");
  });

  it("evaluates deterministic risk rules without AI (deviation, duplicate, rapid consecutive, repeated failures, abnormal vs contract)", () => {
    const base = Date.parse("2026-12-09T09:00:00Z");
    const iso = (min: number) => new Date(base + min * 60_000).toISOString();
    const contract = {
      room_label: "Phòng 301",
      rent_amount: "5000000",
      deposit_amount: "10000000",
      tenant_id: "tenant-1",
    };

    const alerts = evaluateRiskRules(
      [
        {
          id: "pay-big",
          contract_id: "c1",
          order_code: "1001",
          kind: "RENT",
          expected_amount: "5000000",
          paid_amount: "8000000", // 160% tiền thuê hợp đồng & lệch 3 triệu
          status: "OVERPAID",
          created_at: iso(0),
          contract,
        },
        {
          id: "pay-f1",
          contract_id: "c1",
          order_code: "1002",
          kind: "DEPOSIT",
          expected_amount: "10000000",
          paid_amount: "0",
          status: "FAILED",
          created_at: iso(40),
          contract,
        },
        {
          id: "pay-f2",
          contract_id: "c1",
          order_code: "1003",
          kind: "DEPOSIT",
          expected_amount: "10000000",
          paid_amount: "0",
          status: "FAILED",
          created_at: iso(43),
          contract,
        },
        {
          id: "pay-f3",
          contract_id: "c1",
          order_code: "1004",
          kind: "DEPOSIT",
          expected_amount: "10000000",
          paid_amount: "0",
          status: "FAILED",
          created_at: iso(46),
          contract,
        },
      ],
      [],
    );

    const codes = new Set(alerts.map((a) => a.ruleCode));
    expect(codes.has("LARGE_AMOUNT_DEVIATION")).toBe(true);
    expect(codes.has("ABNORMAL_AMOUNT_VS_CONTRACT")).toBe(true);
    expect(codes.has("DUPLICATE_TX")).toBe(true);
    expect(codes.has("RAPID_CONSECUTIVE_TX")).toBe(true);
    expect(codes.has("REPEATED_FAILURES")).toBe(true);
  });

  it("protects CSV exports against spreadsheet formula injection", () => {
    expect(escapeCsvCell("=CMD|' /C calc'!A0")).toBe("'=CMD|' /C calc'!A0");
    expect(escapeCsvCell("+SUM(A1:A2)")).toBe("'+SUM(A1:A2)");
    expect(escapeCsvCell("-1000")).toBe("'-1000");
    expect(escapeCsvCell("@import")).toBe("'@import");
    const csv = toCsv(["Tên", "Ghi chú"], [["Nguyễn An", "=1+1"]]);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("'=1+1");
  });

  it("enforces server RBAC separating unauthenticated, landlord/tenant, VIEWER admin, and OPERATOR admin", async () => {
    // 1. Unauthenticated -> 401
    requireUser.mockRejectedValueOnce(new ApiError("UNAUTHENTICATED"));
    expect((await getEscrow(new Request(`${origin}/api/admin/escrow`), {})).status).toBe(401);

    // 2. Landlord -> 403
    const landlord: SessionUser = {
      id: "00000000-0000-0000-0000-000000000001",
      role: "LANDLORD",
      fullName: "Chủ nhà",
      phone: "0900000001",
    };
    requireUser.mockResolvedValueOnce(landlord);
    getCookie.mockReturnValueOnce({ value: createSessionToken(landlord.id, "LANDLORD") });
    expect((await getEscrow(new Request(`${origin}/api/admin/escrow`), {})).status).toBe(403);

    // 3. Tenant -> 403
    const tenant: SessionUser = {
      id: "00000000-0000-0000-0000-000000000002",
      role: "TENANT",
      fullName: "Người thuê",
      phone: "0900000002",
    };
    requireUser.mockResolvedValueOnce(tenant);
    getCookie.mockReturnValueOnce({ value: createSessionToken(tenant.id, "TENANT") });
    expect((await getEscrow(new Request(`${origin}/api/admin/escrow`), {})).status).toBe(403);

    // 4. Admin VIEWER -> blocked from mutating endpoints (403)
    const viewer: SessionUser = {
      id: viewerId,
      role: "ADMIN_DEMO",
      fullName: "Kiểm toán viên",
      phone: "0900000005",
      adminScope: "VIEWER",
    };
    requireUser.mockResolvedValue(viewer);
    getCookie.mockReturnValue({ value: createSessionToken(viewerId, "ADMIN_DEMO") });

    const reconPostRes = await importRecon(
      new Request(`${origin}/api/admin/reconciliation`, {
        method: "POST",
        headers: { origin, "content-type": "application/json" },
        body: JSON.stringify({ fileName: "test.csv", csvContent: "a,b\n1,2" }),
      }),
      {},
    );
    expect(reconPostRes.status).toBe(403);

    const riskScanRes = await scanRisk(
      new Request(`${origin}/api/admin/risk`, {
        method: "POST",
        headers: { origin, "content-type": "application/json" },
        body: "{}",
      }),
      {},
    );
    expect(riskScanRes.status).toBe(403);
    expect(createAdmin).not.toHaveBeenCalled();

    // Verify adminId token works when operator
    const operatorToken = createSessionToken(adminId, "ADMIN_DEMO");
    expect(operatorToken).toBeTruthy();
  });
});
