import { expect, test, type Page } from "@playwright/test";

const ADMIN_TABS: Array<{ path: string; label: string }> = [
  { path: "/admin", label: "Tổng quan" },
  { path: "/admin/truc-tiep", label: "Trực tiếp" },
  { path: "/admin/doi-soat", label: "Đối soát ngân hàng" },
  { path: "/admin/giam-sat", label: "Giám sát giao dịch" },
  { path: "/admin/luu-ky", label: "Tiền lưu ký" },
  { path: "/admin/doanh-thu", label: "Doanh thu phí" },
  { path: "/admin/nguoi-dung", label: "Người dùng" },
  { path: "/admin/hop-dong", label: "Bất động sản & Hợp đồng" },
  { path: "/admin/thanh-toan", label: "Giao dịch & Thanh toán" },
  { path: "/admin/on-chain", label: "On-chain & Quỹ phí" },
  { path: "/admin/bao-cao", label: "Báo cáo & Xuất CSV" },
  { path: "/admin/bao-mat", label: "Bảo mật & Phiên" },
  { path: "/admin/nhat-ky", label: "Nhật ký kiểm toán" },
  { path: "/admin/khoi-phuc", label: "Khôi phục tài khoản" },
  { path: "/admin/he-thong", label: "Hệ thống" },
];

async function loginOperator(page: Page) {
  const base = process.env.E2E_BASE_URL ?? "http://localhost:3112";
  const otp = process.env.DEMO_ADMIN_OTP ?? "12345678";
  const res = await page.request.post(`${base}/api/auth/otp/verify`, {
    data: { phone: "0900000004", code: otp },
    headers: { origin: base },
  });
  expect(res.ok(), "Đăng nhập Admin OPERATOR thất bại").toBeTruthy();
}

test.describe("Admin Guided Tour & nút ? trên toàn bộ 15 tab quản trị", () => {
  test("1. Tự mở lần đầu trên /admin, focus spotlight, bấm Tiếp tục / Quay lại / Bỏ qua và mở lại bằng nút ?", async ({
    page,
  }) => {
    await loginOperator(page);
    await page.addInitScript(() => {
      if (window.sessionStorage.getItem("__e2e_tour_reset_done") === "1") return;
      window.sessionStorage.setItem("__e2e_tour_reset_done", "1");
      window.localStorage.removeItem("rentflow.tour.disabled");
      window.localStorage.removeItem("rentflow.admin.tour.overview.v1");
      window.localStorage.removeItem("rentflow.admin.tour.auto.muted.v1");
    });

    await page.goto("/admin");

    const popup = page.locator('[data-admin-tour-popup="1"]');
    await expect(popup).toBeVisible({ timeout: 10_000 });
    await expect(popup.locator('[data-admin-tour-counter="1"]')).toContainText("Bước 1/");
    await expect(page.locator('[data-tour-spotlight="1"]')).toBeVisible();

    // Bấm Tiếp tục sang Bước 2
    await popup.getByRole("button", { name: "Tiếp tục" }).click();
    await expect(popup.locator('[data-admin-tour-counter="1"]')).toContainText("Bước 2/");
    await expect(page.locator('[data-tour-spotlight="1"]')).toBeVisible();

    // Bấm Quay lại về Bước 1
    await popup.getByRole("button", { name: "Quay lại" }).click();
    await expect(popup.locator('[data-admin-tour-counter="1"]')).toContainText("Bước 1/");

    // Bấm Bỏ qua để đóng
    await popup.getByRole("button", { name: "Bỏ qua" }).click();
    await expect(popup).toHaveCount(0);

    // Tải lại trang không tự mở lại nữa
    await page.reload();
    await expect(page.locator('[data-admin-tour="topbar-help"]')).toBeVisible();
    await page.waitForTimeout(700);
    await expect(popup).toHaveCount(0);

    // Bấm nút ? để mở lại bất cứ lúc nào
    await page.locator('[data-admin-tour="topbar-help"]').click();
    await expect(popup).toBeVisible();
    await expect(popup.locator('[data-admin-tour-counter="1"]')).toContainText("Bước 1/");
  });

  test("2. Đủ 15 tab quản trị đều có nút ? mở hướng dẫn spotlight riêng và không hiện màn che chuyển trang", async ({
    page,
  }) => {
    await loginOperator(page);

    for (const tab of ADMIN_TABS) {
      await page.goto(tab.path);
      const helpBtn = page.locator('[data-admin-tour="topbar-help"]');
      await expect(helpBtn, `Thiếu nút ? ở ${tab.path}`).toBeVisible();

      await helpBtn.click();
      const popup = page.locator('[data-admin-tour-popup="1"]');
      await expect(popup, `Hướng dẫn không mở ở ${tab.path}`).toBeVisible({ timeout: 10_000 });
      await expect(popup).toContainText(tab.label);
      await expect(popup.locator('[data-admin-tour-counter="1"]')).toContainText("Bước 1/");
      await expect(page.locator('[data-tour-spotlight="1"]')).toBeVisible();

      // Tiến ít nhất 1 bước bằng nút Tiếp tục rồi Bỏ qua
      await popup.getByRole("button", { name: "Tiếp tục" }).click();
      await expect(popup.locator('[data-admin-tour-counter="1"]')).toContainText("Bước 2/");

      await popup.getByRole("button", { name: "Bỏ qua" }).click();
      await expect(popup).toHaveCount(0);
    }
  });
});
