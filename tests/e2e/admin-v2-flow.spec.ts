import * as fs from "node:fs";
import * as path from "node:path";
import { expect, test, type Page } from "@playwright/test";

function readEnvValue(key: string): string {
  for (const file of [".env.agents.local", ".env.local"]) {
    const p = path.resolve(process.cwd(), file);
    if (!fs.existsSync(p)) continue;
    const raw = fs.readFileSync(p, "utf8");
    const val = raw
      .match(new RegExp(`^${key}=(.*)$`, "m"))?.[1]
      ?.trim()
      .replace(/^["']|["']$/g, "");
    if (val) return val;
  }
  return "";
}

async function loginByOtp(page: Page, base: string, phone: string, code: string) {
  const res = await page.request.post(`${base}/api/auth/otp/verify`, {
    data: { phone, code },
    headers: { origin: base },
  });
  return res;
}

test.describe("Admin Dashboard v2 — Full Local Acceptance Flow", () => {
  const adminOtp = process.env.DEMO_ADMIN_OTP || readEnvValue("DEMO_ADMIN_OTP");

  test("1. Landlord và Tenant bị chặn truy cập trang /admin và mọi API /api/admin/**", async ({
    page,
    baseURL,
  }) => {
    const base = baseURL ?? "http://localhost:3112";

    // Landlord (0900000001)
    const landlordLogin = await loginByOtp(page, base, "0900000001", "123456");
    expect(landlordLogin.ok()).toBeTruthy();

    await page.goto("/admin");
    await expect(page).toHaveURL(/\/admin\/dang-nhap/);

    for (const apiPath of [
      "/api/admin/overview",
      "/api/admin/reconciliation",
      "/api/admin/risk",
      "/api/admin/escrow",
      "/api/admin/revenue",
      "/api/admin/reports",
      "/api/admin/reports/export?dataset=users",
      "/api/admin/security",
    ]) {
      const res = await page.request.get(`${base}${apiPath}`);
      expect(res.status(), `Landlord must get 403 on ${apiPath}`).toBe(403);
    }

    // Tenant (0900000002)
    const tenantLogin = await loginByOtp(page, base, "0900000002", "123456");
    expect(tenantLogin.ok()).toBeTruthy();

    await page.goto("/admin/doi-soat");
    await expect(page).toHaveURL(/\/admin\/dang-nhap/);

    const tenantRecon = await page.request.get(`${base}/api/admin/reconciliation`);
    expect(tenantRecon.status()).toBe(403);
  });

  test("2. Admin VIEWER (0900000005) xem được dữ liệu & xuất CSV nhưng bị chặn 403 với mọi thao tác ghi", async ({
    page,
    baseURL,
  }) => {
    const base = baseURL ?? "http://localhost:3112";
    expect(adminOtp.length, "Cần DEMO_ADMIN_OTP trong môi trường local").toBeGreaterThanOrEqual(8);

    const loginRes = await loginByOtp(page, base, "0900000005", adminOtp);
    expect(loginRes.ok()).toBeTruthy();

    // Xem OK
    await page.goto("/admin/bao-mat");
    await expect(page.getByText(/Kiểm toán chỉ xem \(VIEWER\)/)).toBeVisible();

    const exportRes = await page.request.get(`${base}/api/admin/reports/export?dataset=revenue`);
    expect(exportRes.status()).toBe(200);
    expect(await exportRes.text()).toContain("CONTRACT_SERVICE_FEE");

    // Mutate -> 403
    const postRecon = await page.request.post(`${base}/api/admin/reconciliation`, {
      headers: { origin: base },
      data: {
        fileName: "viewer-blocked.csv",
        csvContent:
          "bank_tx_id,reference_code,amount,direction,tx_time,status,description\nFT-X,910000101,13000000,CREDIT,2026-12-09T09:00:00Z,SUCCESS,Test",
      },
    });
    expect(postRecon.status()).toBe(403);

    const scanRisk = await page.request.post(`${base}/api/admin/risk`, {
      headers: { origin: base },
      data: {},
    });
    expect(scanRisk.status()).toBe(403);
  });

  test("3. Luồng demo đầy đủ của Admin OPERATOR: KPI -> Đối soát CSV (chống trùng + xử lý thủ công) -> Cảnh báo rủi ro -> Lưu ký & Doanh thu tách biệt -> Tải lại giữ nguyên trạng thái", async ({
    page,
    baseURL,
  }) => {
    const base = baseURL ?? "http://localhost:3112";
    const loginRes = await loginByOtp(page, base, "0900000004", adminOtp);
    expect(loginRes.ok()).toBeTruthy();

    // Bước 1: Trang Tổng quan -> bấm KPI Sai lệch đối soát để drill-down
    await page.goto("/admin");
    await expect(page.getByRole("heading", { name: "Tổng quan hệ thống" })).toBeVisible();
    await expect(page.getByText("Sai lệch đối soát")).toBeVisible();
    await expect(page.getByText("Cảnh báo rủi ro đang mở")).toBeVisible();
    await expect(page.getByText("Doanh thu phí (mô phỏng)")).toBeVisible();

    await page.getByText("Sai lệch đối soát").click();
    await expect(page).toHaveURL(/\/admin\/doi-soat/);
    await expect(page.getByRole("heading", { name: /Đối soát ngân hàng/i })).toBeVisible();

    // Bước 2: Nhập CSV thử nghiệm -> Xem trước -> Lưu -> Nhập lặp lại (không nhân đôi)
    const uniqueTx = `FT-E2E-${Date.now()}`;
    const testCsv = [
      "bank_tx_id,reference_code,amount,direction,tx_time,status,description",
      `${uniqueTx},910000101,13000000,CREDIT,2026-12-09T09:05:00Z,SUCCESS,E2E Khop`,
      `${uniqueTx}-DIFF,910000102,6000000,CREDIT,2026-12-09T09:35:00Z,SUCCESS,E2E Sai tien`,
    ].join("\n");

    await page.getByLabel("Tên tệp sao kê").fill(`e2e-${Date.now()}.csv`);
    await page.getByLabel(/Nội dung CSV/i).fill(testCsv);
    await page.getByRole("button", { name: "Kiểm tra & Xem trước đối soát" }).click();
    await expect(page.getByText(/Kết quả xem trước/i)).toBeVisible();

    await page.getByRole("button", { name: "Xác nhận lưu đợt đối soát" }).click();
    await expect(page.getByRole("status")).toContainText("Đã lưu đợt đối soát thành công");

    // Nhập lại đúng tệp vừa lưu -> phải báo đã tồn tại (chống nhân đôi)
    await page.getByRole("button", { name: "Kiểm tra & Xem trước đối soát" }).click();
    await expect(page.getByRole("status")).toContainText("đã được nhập trước đó");

    // Bước 3: Xử lý thủ công 1 sai lệch + lưu audit + reload kiểm chứng bền vững
    const manualBtn = page.getByRole("button", { name: /Xử lý thủ công|Cập nhật lý do/ }).first();
    await manualBtn.click();
    const noteText = `E2E xác minh sai lệch thủ công lúc ${Date.now()}`;
    await page.getByLabel(/Lý do xử lý thủ công/i).fill(noteText);
    await page.getByRole("button", { name: "Lưu ghi nhận & Audit" }).click();
    await expect(page.locator("dialog[open]")).toHaveCount(0);
    await expect(page).not.toHaveURL(/resolutionStatus=PENDING/);
    await expect(page.locator("table").getByText(noteText)).toBeVisible();

    await page.reload();
    await expect(page.locator("table").getByText(noteText)).toBeVisible();

    // Bước 4: Giám sát giao dịch & cập nhật trạng thái cảnh báo có lịch sử + tải lại trang giữ nguyên
    await page.goto("/admin/giam-sat");
    await expect(page.getByRole("heading", { name: /Giám sát giao dịch/i })).toBeVisible();
    await expect(page.getByText(/Không dùng AI tự kết luận gian lận/i)).toBeVisible();

    await page.getByRole("button", { name: "Chi tiết & Xử lý" }).first().click();
    const riskReason = `E2E đã rà soát biên lai và ghi nhận lúc ${Date.now()}`;
    await page.getByLabel(/Lý do & kết luận rà soát/i).fill(riskReason);
    await page.getByRole("button", { name: "Lưu trạng thái & Lịch sử" }).click();
    await expect(page.getByRole("status")).toContainText("Đã cập nhật cảnh báo");
    await expect(page.getByText(riskReason).first()).toBeVisible();
    await page.reload();
    await expect(page.getByText(riskReason).first()).toBeVisible();

    // Bước 5: Theo dõi tiền lưu ký — 3 cột đối chiếu + KHÔNG có nút chuyển/rút/giải ngân
    await page.goto("/admin/luu-ky");
    await expect(page.getByRole("heading", { name: /Theo dõi tiền lưu ký/i })).toBeVisible();
    await expect(page.getByText("1. Số dư theo sao kê mô phỏng")).toBeVisible();
    await expect(page.getByText("2. Số RentFlow ghi nhận")).toBeVisible();
    await expect(page.getByText("3. Khoản chưa đối soát & Chênh lệch")).toBeVisible();

    const escrowButtons = await page.locator("main button").allInnerTexts();
    for (const label of escrowButtons) {
      expect(label).not.toMatch(/Chuyển tiền|Rút tiền|Giải ngân/i);
    }

    // Bước 6: Doanh thu tách biệt tiền thuê & tiền cọc
    await page.goto("/admin/doanh-thu");
    await expect(page.getByRole("heading", { name: "Doanh thu phí RentFlow" })).toBeVisible();
    await expect(page.getByText("Tiền cọc lưu ký (Loại trừ)")).toBeVisible();
    await expect(page.getByText("Tiền thuê thu hộ (Loại trừ)")).toBeVisible();
    await expect(page.getByText("300.000 đ").first()).toBeVisible();

    // Bước 7: Fee Pool XLM trên /admin/on-chain
    await page.goto("/admin/on-chain");
    await expect(page.getByRole("heading", { name: /Fee Pool XLM/i })).toBeVisible();
    await expect(page.getByText("Testnet đã xác minh").first()).toBeVisible();
    await expect(page.getByText("Fixture ghi rõ nguồn").first()).toBeVisible();

    // Bước 8: Báo cáo & Xuất CSV
    await page.goto("/admin/bao-cao");
    await expect(page.getByRole("heading", { name: "Báo cáo & Xuất CSV" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Xuất CSV" })).toHaveCount(8);

    // Bước 9: Nhật ký kiểm toán ghi nhận các hành động mới
    await page.goto("/admin/nhat-ky");
    await expect(page.getByText("ADMIN_RECONCILIATION_RESOLVE").first()).toBeVisible();
  });

  test("4. Responsive 390px không tràn ngang trên toàn bộ trang Admin mới", async ({ page, baseURL }) => {
    const base = baseURL ?? "http://localhost:3112";
    const loginRes = await loginByOtp(page, base, "0900000004", adminOtp);
    expect(loginRes.ok()).toBeTruthy();

    await page.setViewportSize({ width: 390, height: 844 });
    for (const route of [
      "/admin",
      "/admin/doi-soat",
      "/admin/giam-sat",
      "/admin/luu-ky",
      "/admin/doanh-thu",
      "/admin/bao-cao",
      "/admin/bao-mat",
    ]) {
      await page.goto(route);
      await expect(page.locator("h1").first()).toBeVisible();
      const dims = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
      }));
      expect(dims.scrollWidth, `Tràn ngang tại ${route}`).toBeLessThanOrEqual(dims.clientWidth + 1);
    }
  });
});
