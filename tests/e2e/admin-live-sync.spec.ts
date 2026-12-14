import * as fs from "node:fs";
import * as path from "node:path";
import { createClient } from "@supabase/supabase-js";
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
  expect(res.ok(), `OTP login failed for ${phone}: ${res.status()}`).toBeTruthy();
}

async function signStepUpWithOtp(page: Page) {
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: /OTP \(mô phỏng\)/ }).click();
  await dialog.getByRole("button", { name: /Xác nhận & Ký/ }).click();
  await expect(dialog).toBeHidden({ timeout: 30_000 });
}

test.describe("Admin Dashboard — Real-Time Cross-Referenced Data Flow (2 Browser Contexts)", () => {
  const adminOtp = process.env.DEMO_ADMIN_OTP || readEnvValue("DEMO_ADMIN_OTP");

  test("chủ nhà tạo hợp đồng và người thuê ký/thanh toán thì dashboard admin hiện lập tức không cần reload, đối chiếu chính xác chủ nhà và người thuê", async ({
    browser,
    baseURL,
  }) => {
    const base = baseURL ?? "http://localhost:3112";
    expect(adminOtp.length, "Cần DEMO_ADMIN_OTP trong môi trường local").toBeGreaterThanOrEqual(8);

    const uniqueTag = Date.now().toString(36).toUpperCase();
    const roomLabel = `Phòng 909 - LiveSync ${uniqueTag}`;
    const rentAmount = "6200000";
    const depositAmount = "12400000";

    const adminContext = await browser.newContext({
      baseURL: base,
      viewport: { width: 1366, height: 820 },
      storageState: {
        cookies: [],
        origins: [{ origin: new URL(base).origin, localStorage: [{ name: "rentflow.tour.disabled", value: "1" }] }],
      },
    });
    const userContext = await browser.newContext({
      baseURL: base,
      viewport: { width: 1366, height: 820 },
      storageState: {
        cookies: [],
        origins: [{ origin: new URL(base).origin, localStorage: [{ name: "rentflow.tour.disabled", value: "1" }] }],
      },
    });

    const adminPage = await adminContext.newPage();
    const userPage = await userContext.newPage();

    let createdContractId: string | null = null;
    const createdPaymentIds: string[] = [];

    try {
      // 1. Admin mở sẵn trang Danh sách hợp đồng (/admin/hop-dong) và ĐỨNG YÊN (không reload)
      await loginByOtp(adminPage, base, "0900000004", adminOtp);
      await adminPage.goto("/admin/hop-dong");
      await expect(adminPage.getByRole("heading", { name: "Hợp đồng" })).toBeVisible();
      await expect(adminPage.getByTestId("admin-live-sync-pill")).toBeVisible();
      // Đảm bảo phòng chưa tồn tại trước khi chủ nhà tạo
      await expect(adminPage.getByText(roomLabel)).toHaveCount(0);

      // 2. Ở trình duyệt khác, Chủ nhà (0900000001) mở /app/hop-dong/moi và tạo hợp đồng thật
      await loginByOtp(userPage, base, "0900000001", "123456");
      await userPage.goto("/app/hop-dong/moi");
      await expect(userPage.getByRole("heading", { name: "Tạo hợp đồng mới" })).toBeVisible();

      await userPage.locator('input[placeholder*="Phòng 302"]').fill(roomLabel);
      await userPage.locator('input[placeholder="0900000002"]').fill("0900000002");
      await userPage.locator('input[placeholder="6.500.000"]').nth(0).fill(rentAmount);
      await userPage.locator('input[placeholder="6.500.000"]').nth(1).fill(depositAmount);
      await userPage.getByRole("button", { name: "Ký & Tạo hợp đồng" }).click();
      await signStepUpWithOtp(userPage);

      await expect(userPage).toHaveURL(/\/app\/hop-dong\/[0-9a-f-]+$/);
      createdContractId = userPage.url().split("/").pop() ?? null;
      expect(createdContractId).toMatch(/^[0-9a-f-]{36}$/);

      // 3. KHÔNG RELOAD trang Admin -> hợp đồng mới phải tự xuất hiện lập tức với đầy đủ thông tin Chủ nhà & Người thuê
      const newContractRow = adminPage.locator("tr", { hasText: roomLabel }).first();
      await expect(newContractRow).toBeVisible({ timeout: 12_000 });
      await expect(newContractRow).toContainText("Nguyễn Văn An");
      await expect(newContractRow).toContainText("090***0001");
      await expect(newContractRow).toContainText("Trần Thị Bình");
      await expect(newContractRow).toContainText("090***0002");
      await expect(newContractRow).toContainText("6.200.000 đ");
      await expect(newContractRow).toContainText("12.400.000 đ");

      // 4. Bấm tên Chủ nhà để đối chiếu chéo hồ sơ chủ nhà -> thấy đúng hợp đồng mới
      await newContractRow.getByRole("link", { name: "Nguyễn Văn An" }).click();
      await expect(adminPage).toHaveURL(/\/admin\/nguoi-dung\/00000000-0000-0000-0000-000000000001/);
      await expect(adminPage.getByRole("link", { name: roomLabel })).toBeVisible();

      // 5. Bấm thẳng vào hợp đồng mới trên hồ sơ chủ nhà -> mở Chi tiết hợp đồng và giữ nguyên tab (không reload)
      await adminPage.getByRole("link", { name: roomLabel }).click();
      await expect(adminPage).toHaveURL(new RegExp(`/admin/hop-dong/${createdContractId}$`));
      await expect(adminPage.getByRole("heading", { name: roomLabel })).toBeVisible();
      await expect(adminPage.getByRole("link", { name: "Nguyễn Văn An" }).first()).toBeVisible();
      await expect(adminPage.getByRole("link", { name: "Trần Thị Bình" }).first()).toBeVisible();
      await expect(adminPage.getByText(`Tạo hợp đồng · ${roomLabel}`).first()).toBeVisible();

      // 6. Ở trình duyệt thứ 2, Người thuê (0900000002) xác nhận hợp đồng + nạp cọc + nộp tiền thuê kỳ 1
      await loginByOtp(userPage, base, "0900000002", "123456");

      // Xin step-up token cho người thuê (OTP mô phỏng) để ký xác nhận hợp đồng
      const stepUpRes = await userPage.request.post(`${base}/api/auth/step-up`, {
        headers: { origin: base },
        data: { method: "otp", action: "SIGN_CONTRACT", code: "123456" },
      });
      expect(stepUpRes.ok()).toBeTruthy();
      const { data: stepUpData } = await stepUpRes.json();

      const confirmRes = await userPage.request.post(`${base}/api/contracts/${createdContractId}/confirm`, {
        headers: { origin: base, "x-step-up-token": stepUpData.stepUpToken },
      });
      expect(confirmRes.ok()).toBeTruthy();

      // Tạo và xác nhận thanh toán cọc (mô phỏng FULL)
      const depCreateRes = await userPage.request.post(`${base}/api/contracts/${createdContractId}/deposit/pay`, {
        headers: { origin: base },
        data: { provider: "SIMULATED" },
      });
      expect(depCreateRes.ok()).toBeTruthy();
      const depPay = (await depCreateRes.json()).data;
      createdPaymentIds.push(depPay.id);

      const depConfirmRes = await userPage.request.post(`${base}/api/payments/${depPay.id}/simulate-confirm`, {
        headers: { origin: base },
        data: { scenario: "FULL" },
      });
      expect(depConfirmRes.ok()).toBeTruthy();

      // Tạo và xác nhận thanh toán tiền thuê kỳ 1 (mô phỏng FULL)
      const rentCreateRes = await userPage.request.post(`${base}/api/contracts/${createdContractId}/rent/1/pay`, {
        headers: { origin: base },
        data: { provider: "SIMULATED" },
      });
      expect(rentCreateRes.ok()).toBeTruthy();
      const rentPay = (await rentCreateRes.json()).data;
      createdPaymentIds.push(rentPay.id);

      const rentConfirmRes = await userPage.request.post(`${base}/api/payments/${rentPay.id}/simulate-confirm`, {
        headers: { origin: base },
        data: { scenario: "FULL" },
      });
      expect(rentConfirmRes.ok()).toBeTruthy();

      // 7. KHÔNG RELOAD trang Chi tiết hợp đồng Admin -> tự động cập nhật trạng thái Hiệu lực, Cọc đã ghi nhận, Kỳ 1 đã thanh toán
      await expect(adminPage.getByText(`Xác nhận hợp đồng · ${roomLabel}`).first()).toBeVisible({ timeout: 12_000 });
      await expect(adminPage.getByText("Đã ghi nhận").first()).toBeVisible({ timeout: 12_000 });
      await expect(adminPage.getByText("Đã thanh toán").first()).toBeVisible({ timeout: 12_000 });
      await expect(adminPage.getByText("HĐ: 12.400.000 đ").first()).toBeVisible({ timeout: 12_000 });
      await expect(adminPage.getByText("HĐ: 6.200.000 đ").first()).toBeVisible({ timeout: 12_000 });

      // 8. Đối chiếu chéo sang Hồ sơ Người thuê, Lưu ký và Trực tiếp
      await adminPage.getByRole("link", { name: "Trần Thị Bình" }).first().click();
      await expect(adminPage).toHaveURL(/\/admin\/nguoi-dung\/00000000-0000-0000-0000-000000000002/);
      await expect(adminPage.getByRole("link", { name: roomLabel }).first()).toBeVisible();

      await adminPage.goto("/admin/luu-ky");
      const escrowRow = adminPage.locator("tr", { hasText: roomLabel }).first();
      await expect(escrowRow).toBeVisible();
      await expect(escrowRow).toContainText("Nguyễn Văn An");
      await expect(escrowRow).toContainText("Trần Thị Bình");
      await expect(escrowRow).toContainText("12.400.000 đ");

      await adminPage.goto("/admin/truc-tiep");
      await expect(adminPage.getByText(`Tạo hợp đồng · ${roomLabel}`).first()).toBeVisible();
      await expect(adminPage.getByText(`Xác nhận hợp đồng · ${roomLabel}`).first()).toBeVisible();
    } finally {
      await adminContext.close();
      await userContext.close();

      // Dọn dữ liệu kiểm thử khỏi DB local cô lập
      const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || readEnvValue("NEXT_PUBLIC_SUPABASE_URL");
      const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || readEnvValue("SUPABASE_SERVICE_ROLE_KEY");
      if (createdContractId && /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?/.test(supabaseUrl) && serviceKey) {
        const db = createClient(supabaseUrl, serviceKey);
        if (createdPaymentIds.length > 0) {
          await db.from("audit_logs").delete().in("entity_id", createdPaymentIds);
        }
        await db.from("audit_logs").delete().eq("entity_id", createdContractId);
        await db.from("audit_logs").delete().like("entity_id", `${createdContractId}:%`);
        await db.from("rental_contracts").delete().eq("id", createdContractId);
      }
    }
  });
});
