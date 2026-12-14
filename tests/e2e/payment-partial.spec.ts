import { expect, test, type Locator, type Page } from "@playwright/test";

const TENANT1 = "0900000002";

async function loginViaUi(page: Page, phone: string) {
  await page.goto("/dang-nhap");
  const quickBtn = page.locator("button", { hasText: phone }).first();
  if (await quickBtn.isVisible({ timeout: 2000 }).catch(() => false)) {
    await quickBtn.click();
    await expect(page).toHaveURL(/\/app/);
    return;
  }
  await page.getByRole("textbox").first().fill(phone);
  await page
    .getByRole("button", { name: /OTP|Tiếp tục|Gửi/i })
    .first()
    .click();
  const otpInput = page.locator('input[placeholder="123456"]');
  await expect(otpInput).toBeVisible();
  await otpInput.fill("123456");
  await page.getByRole("button", { name: "Xác nhận & Vào ứng dụng" }).click();
  await expect(page).toHaveURL(/\/app/);
}

async function openContract(page: Page, room: string) {
  await page.goto("/app");
  const link: Locator = page
    .locator("div", { hasText: room })
    .filter({ has: page.locator('a:has-text("Xem chi tiết")') })
    .last()
    .locator('a:has-text("Xem chi tiết")');
  await link.click();
  await expect(page).toHaveURL(/\/app\/hop-dong\//);
  await expect(page.getByRole("heading", { level: 1 })).toContainText(room);
}

test.describe("E2E: Thanh toán mô phỏng VietQR", () => {
  test("người thuê xác nhận thanh toán đủ 8.000đ và không hiển thị nút giả lập nộp thiếu", async ({ page }) => {
    await loginViaUi(page, TENANT1);
    await openContract(page, "Phòng 301");
    await page.getByRole("button", { name: /Tiền thuê/ }).first().click();

    // Tìm nút Nộp tiền; nếu Phòng 301 chưa ký (0 kỳ) thì chuyển sang Phòng 402 đang hiệu lực
    let payBtn = page.getByRole("button", { name: "Nộp tiền" }).first();
    if (!(await payBtn.isVisible({ timeout: 2500 }).catch(() => false))) {
      await openContract(page, "Phòng 402");
      await page.getByRole("button", { name: /Tiền thuê/ }).first().click();
      payBtn = page.getByRole("button", { name: "Nộp tiền" }).first();
    }
    await expect(payBtn).toBeVisible();
    await payBtn.click();

    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText("Thanh toán qua VietQR")).toBeVisible();
    await expect(dialog.getByText(/mức thu thử nghiệm:\s*8\.000\s*đ/i)).toBeVisible();

    // Không còn hiển thị nút giả lập nộp thiếu tiền trên giao diện thanh toán
    await expect(dialog.getByRole("button", { name: /Nộp thiếu tiền/i })).toHaveCount(0);

    // Giả lập nộp đủ tiền
    const fullPayBtn = dialog.getByRole("button", { name: "Giả lập: Đã nhận đủ tiền" });
    await expect(fullPayBtn).toBeVisible();
    await fullPayBtn.click();

    // Nhãn trạng thái nộp đủ thành công phải hiển thị đúng
    await expect(dialog.getByText(/Giao dịch đã xác nhận thành công|Thanh toán thành công/i).first()).toBeVisible({
      timeout: 10_000,
    });
  });
});
