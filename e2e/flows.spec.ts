import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { zipSync } from 'fflate';

const id = (page: Page, dataId: string) => page.locator(`[data-id="${dataId}"]`);

function frameZip(): Buffer {
  const files: Record<string, Uint8Array> = {};
  for (const p of ['index.html', 'base.css', 'hanh-vi.js']) files[`khung/${p}`] = readFileSync(`du-an/${p}`);
  return Buffer.from(zipSync(files));
}

// Each test gets a fresh browser context, so IndexedDB (PGlite + files) starts empty.
test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(id(page, 'o-nhap-key')).toBeVisible({ timeout: 30_000 });
});

test('AC-03 empty key and AC-05 no-key popup', async ({ page }) => {
  await id(page, 'nut-luu-key').click();
  await expect(page.getByText('Bạn chưa dán key')).toBeVisible();
  await id(page, 'nut-create-website').click();
  await expect(page).toHaveURL(/\/bat-dau-tao$/);
  await expect(id(page, 'o-chua-co-key')).toBeVisible();
  await id(page, 'nut-ve-nhap-key').click();
  await expect(page).toHaveURL(/\/$/);
  await expect(id(page, 'o-nhap-key')).toBeFocused();
});

test('UC-22 add a frame, AC-10 select it creates a project', async ({ page }) => {
  await page.goto('/khung/them');
  await id(page, 'o-ten-khung').fill('Quán cà phê');
  await id(page, 'o-mo-ta-khung').fill('Menu thẻ, giỏ hàng, đặt món');
  await expect(id(page, 'ma-khung-moi')).toContainText('BH-01');
  await id(page, 'chon-file-khung').setInputFiles({ name: 'khung.zip', mimeType: 'application/zip', buffer: frameZip() });
  await id(page, 'nut-luu-khung').click();
  await expect(id(page, 'ds-khung-co-san')).toContainText('BH-01 · Quán cà phê');

  await id(page, 'nut-quay-lai-kho-khung').click();
  await expect(page).toHaveURL(/\/du-an\/moi\/tao$/);
  await page.locator('.the-khung').first().click();
  await expect(page).toHaveURL(/\/du-an\/[0-9a-f-]{36}\/tao$/);
  await expect(page.getByText('Đang dùng khung BH-01')).toBeVisible();
  await expect(id(page, 'khu-lam-tiep')).toContainText('Khung BH-01');
});

test('UC-07 → UC-19 create, draw, edit, undo, carry to spec', async ({ page }) => {
  await id(page, 'o-nhap-key').fill('sk-ant-demo-1234');
  await id(page, 'nut-luu-key').click();
  await expect(id(page, 'trang-thai-key')).toHaveText('Đã có key ••••1234');

  await id(page, 'nut-create-website').click();
  await id(page, 'the-tao-giao-dien').click();
  await id(page, 'o-nhap-chat-tao').fill('Quán cà phê Gió Biển, khách xem menu và đặt món');
  await id(page, 'nut-gui-chat-tao').click();

  // AC-15, AC-16
  await expect(id(page, 'dong-chat-tao')).toContainText('Đã thêm chức năng: 1. Xem menu · 2. Đặt món · 3. Liên hệ');
  await id(page, 'nut-dong-y-tao').click();

  // AC-17
  await expect(page).toHaveURL(/\/ban-lam-viec$/, { timeout: 30_000 });
  await expect(id(page, 'ten-du-an')).toContainText('Cà phê Gió Biển');
  await expect(id(page, 'muc-luc')).toContainText('Đặt món');
  const site = page.frameLocator('iframe[sandbox="allow-scripts"]').first();
  await expect(site.locator('[data-id="xem-phan-dat-mon"]')).toBeVisible();

  // AC-24 test mode runs the site's own behaviours
  await site.locator('[data-id="xem-nut-gio"]').click();
  await expect(site.locator('[data-id="xem-gio-hang"]')).toBeVisible();
  await site.locator('[data-id="xem-dong-gio"]').click();

  // AC-26 duplicate + AC-30 undo
  await page.getByText('✎ Sửa').click();
  await site.locator('[data-id="xem-phan-dat-mon"] h3').click();
  await page.waitForTimeout(300);
  await site.getByText('Nhân đôi', { exact: true }).click();
  await expect(site.locator('[data-id="xem-phan-dat-mon-2"]')).toHaveCount(1, { timeout: 15_000 });
  await id(page, 'nut-hoan-tac').click();
  await expect(site.locator('[data-id="xem-phan-dat-mon-2"]')).toHaveCount(0, { timeout: 15_000 });
  await expect(id(page, 'nut-hoan-tac')).toBeDisabled();

  // AC-36 carry to spec, AC-38 spec produced
  await id(page, 'nut-tai-ve').click();
  await expect(id(page, 'o-tai-ve')).toContainText('giao-dien-ca-phe-gio-bien.zip · 3 chức năng');
  await id(page, 'nut-mang-sang-trien-khai').click();
  await expect(page).toHaveURL(/\/trien-khai$/);
  await expect(id(page, 'ds-file-giao-dien')).toContainText('giao-dien-ca-phe-gio-bien.zip');
  await id(page, 'o-nhap-trien-khai').fill('Chị Lan thu ngân nhận đơn');
  await id(page, 'nut-gui-trien-khai').click();
  await expect(id(page, 'dong-chat-trien-khai')).toContainText('ideas_ca-phe-gio-bien.md', { timeout: 15_000 });

  // AC-49 reload keeps state
  await page.reload();
  await expect(id(page, 'dong-chat-trien-khai')).toContainText('Chị Lan thu ngân nhận đơn', { timeout: 30_000 });
});
