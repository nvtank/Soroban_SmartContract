import type { SupabaseClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET as getSync } from "@/app/api/admin/sync/route";
import { summarizePropertyOccupancy } from "@/domain/admin/properties";
import { fullDisplayName } from "@/domain/admin/read";
import { ApiError } from "@/lib/api/http";
import { createSessionToken } from "@/lib/supabase/demo-session";
import type { SessionUser } from "@/domain/dto";

const { getCookie, requireUser, createAdmin } = vi.hoisted(() => ({
  getCookie: vi.fn(),
  requireUser: vi.fn(),
  createAdmin: vi.fn(),
}));

vi.mock("next/headers", () => ({ cookies: async () => ({ get: getCookie }) }));
vi.mock("@/lib/supabase/session", () => ({ requireUser }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminSupabase: createAdmin }));

function mockSyncDb(tables: Record<string, Record<string, unknown>[]>) {
  const from = vi.fn((table: string) => {
    let rows = [...(tables[table] ?? [])];
    let head = false;
    let single = false;
    const builder = {
      select: (_fields: string, options?: { head?: boolean }) => {
        head = Boolean(options?.head);
        return builder;
      },
      eq: (field: string, value: unknown) => {
        rows = rows.filter((r) => r[field] === value);
        return builder;
      },
      in: (field: string, values: unknown[]) => {
        rows = rows.filter((r) => values.includes(r[field]));
        return builder;
      },
      not: (field: string, _op: string, value: unknown) => {
        rows = rows.filter((r) => r[field] !== value && r[field] !== undefined);
        return builder;
      },
      order: () => builder,
      limit: (n: number) => {
        rows = rows.slice(0, n);
        return builder;
      },
      maybeSingle: () => {
        single = true;
        return builder;
      },
      then: (resolve: (result: unknown) => void) =>
        resolve({
          data: head ? null : single ? (rows[0] ?? null) : rows,
          count: rows.length,
          error: null,
        }),
    };
    return builder;
  });
  return { from } as unknown as SupabaseClient;
}

describe("Admin live-sync watermark, RBAC, and cross-reference helpers", () => {
  const origin = "http://localhost:3112";
  const adminId = "00000000-0000-0000-0000-000000000004";
  const viewerId = "00000000-0000-0000-0000-000000000005";

  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv("DEMO_MODE", "true");
    vi.stubEnv("SESSION_SECRET", "test-only-session-signing-key-for-admin-sync");
  });

  it("enforces RBAC on /api/admin/sync and changes revision when contract or audit changes", async () => {
    // 401 unauthenticated
    requireUser.mockRejectedValueOnce(new ApiError("UNAUTHENTICATED"));
    expect((await getSync(new Request(`${origin}/api/admin/sync`), {})).status).toBe(401);

    // 403 tenant
    const tenant: SessionUser = {
      id: "00000000-0000-0000-0000-000000000002",
      role: "TENANT",
      fullName: "Trần Thị Bình",
      phone: "0900000002",
    };
    requireUser.mockResolvedValueOnce(tenant);
    expect((await getSync(new Request(`${origin}/api/admin/sync`), {})).status).toBe(403);

    // 200 VIEWER allowed
    const viewer: SessionUser = {
      id: viewerId,
      role: "ADMIN_DEMO",
      fullName: "Kiểm toán viên",
      phone: "0900000005",
      adminScope: "VIEWER",
    };
    requireUser.mockResolvedValue(viewer);
    getCookie.mockReturnValue({ value: createSessionToken(viewerId, "ADMIN_DEMO") });

    createAdmin.mockReturnValueOnce(
      mockSyncDb({
        profiles: [{ id: adminId, last_active_at: "2026-12-13T08:00:00Z" }],
        rental_contracts: [{ id: "c1", status: "ACTIVE", created_at: "2026-12-13T08:00:00Z" }],
        audit_logs: [{ id: "a1", created_at: "2026-12-13T08:00:00Z" }],
      }),
    );

    const res1 = await getSync(new Request(`${origin}/api/admin/sync`), {});
    expect(res1.status).toBe(200);
    expect(res1.headers.get("cache-control")).toBe("private, no-store");
    const body1 = await res1.json();
    expect(body1.data.counts.contracts).toBe(1);

    // Thêm 1 hợp đồng mới -> revision phải đổi ngay lập tức
    createAdmin.mockReturnValueOnce(
      mockSyncDb({
        profiles: [{ id: adminId, last_active_at: "2026-12-13T08:00:00Z" }],
        rental_contracts: [
          { id: "c2", status: "PENDING_CONFIRMATION", created_at: "2026-12-13T08:01:00Z" },
          { id: "c1", status: "ACTIVE", created_at: "2026-12-13T08:00:00Z" },
        ],
        audit_logs: [{ id: "a2", created_at: "2026-12-13T08:01:00Z" }],
      }),
    );

    const res2 = await getSync(new Request(`${origin}/api/admin/sync`), {});
    const body2 = await res2.json();
    expect(body2.data.counts.contracts).toBe(2);
    expect(body2.data.revision).not.toBe(body1.data.revision);
  });

  it("reconciles property occupancy identically across properties table and newly created contracts", () => {
    const now = new Date("2026-12-13T00:00:00Z");
    const props = [
      { room_label: "Phòng 301", occupancy_status: "VACANT" as const, current_contract_id: "c1" },
      { room_label: "Phòng 205", occupancy_status: "VACANT" as const, current_contract_id: null },
    ];
    const contracts = [
      // c1 đã được tenant xác nhận sang ACTIVE -> phải tính OCCUPIED dù bảng properties còn VACANT
      { id: "c1", room_label: "Phòng 301", status: "ACTIVE" as const, end_date: "2026-12-25" },
      // c-new là hợp đồng mới chủ nhà vừa tạo (chưa có dòng trong bảng properties) -> phải được cộng vào total & vacant
      { id: "c-new", room_label: "Phòng 505", status: "PENDING_CONFIRMATION" as const, end_date: "2027-12-01" },
    ];

    const summary = summarizePropertyOccupancy(props, contracts, now);
    expect(summary).toEqual({
      total: 3,
      occupied: 1,
      vacant: 2,
      maintenance: 0,
      expiringSoon: 1,
    });
  });

  it("preserves accurate Vietnamese full names while stripping demo suffix and masking PII", () => {
    expect(fullDisplayName("Nguyễn Văn An (Chủ nhà Demo)")).toBe("Nguyễn Văn An");
    expect(fullDisplayName("Trần Thị Bình (Người thuê Demo 1)")).toBe("Trần Thị Bình");
    expect(fullDisplayName("Lê Minh 0901234567")).toBe("Lê Minh ***");
    expect(fullDisplayName(null)).toBeNull();
  });
});
