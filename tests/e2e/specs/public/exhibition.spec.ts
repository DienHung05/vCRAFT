import { expect, test } from '@playwright/test';

/**
 * Issue #8 / vCRAFT-9hg.6: biến thể A (trang hộ, đọc liền một mạch) và biến thể C (trang QR, mở bằng
 * ấn và nhật ký mới nhất trước) cùng hiện trên dữ liệu minh họa.
 */
test.describe('Triển lãm công khai', () => {
  test.use({ locale: 'vi-VN' });

  test('biến thể A: hộ → người làm → món đồ → bằng chứng → ghé thăm → đặt hàng số lượng', async ({
    page,
  }) => {
    await page.goto('/vi/nghe-nhan/gom-minh-hai');
    const headings = await page.locator('article h2').allTextContents();
    const order = [
      'Câu chuyện của hộ',
      'Những người làm',
      'Sản phẩm của hộ',
      'Bằng chứng quá trình làm',
      'Ghé thăm',
      'Đặt hàng số lượng',
    ].map((h) => headings.indexOf(h));
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);

    await expect(page.getByText(/do ban điều hành hộ Gốm Minh Hải đăng/)).toBeVisible();
    await expect(page.getByTestId('showrooms')).toContainText('Gốm Minh Hải');
    await expect(page.getByRole('figure', { name: 'Bản đồ làng' })).toBeVisible();
    await expect(page.getByTestId('place-list').getByRole('listitem').first()).toBeVisible();
  });

  test('biến thể C: trang QR mở bằng ấn, nhật ký theo thứ tự thời gian, có liên kết về trang chủ', async ({
    page,
  }) => {
    await page.goto('/vi/truy-xuat/BT7K2QXM');
    await expect(page.locator('[data-state="ok"]')).toBeVisible();
    await expect(page.locator('#story-title')).toHaveText('Câu chuyện của món đồ');
    await expect(page.locator('[data-trust="ok"]').getByRole('status')).toHaveText(
      'Nhật ký được giữ nguyên từ ngày ghi',
    );
    const logs = await page.locator('li[id^="log-"]').evaluateAll((els) => els.map((e) => e.id));
    // Seed data has 7 milestones, shown oldest first (FR-TRC-04); corrections are covered by the journal integration test.
    expect(logs[0]).toBe('log-1');
    expect(logs.at(-1)).toBe('log-7');
    await expect(page.getByRole('link', { name: 'Về trang chủ triển lãm' })).toBeVisible();
    await expect(page.getByTestId('place-list')).toBeVisible();
  });
});

test.describe('artisan page on a 360 px phone (GH#149)', () => {
  test.use({ viewport: { width: 360, height: 780 } });

  test('a long featured product name wraps instead of scrolling the page sideways', async ({
    page,
  }) => {
    await page.goto('/en/artisans/gom-hanh-thuy');
    await expect(page.getByRole('link', { name: /Read the journal of/ })).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBe(0);
  });
});

test.describe('product page on a phone', () => {
  for (const width of [360, 412]) {
    test(`the journey stage labels do not scroll the page sideways at ${width} px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 800 });
      await page.goto('/vi/san-pham/chen-tong-men-lam-cumjfvdf');
      const overflow = () =>
        page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
      const stages = page.locator('.journey-summary a');
      await expect(stages.first()).toBeVisible();
      expect(await overflow()).toBe(0);
      // Each label must also fit the screen while it is shown.
      for (const stage of await stages.all()) {
        await stage.focus();
        const label = page.locator('.journey-summary li:focus-within .journey-summary-label');
        await expect(label).toBeVisible();
        const box = await label.boundingBox();
        expect(box?.x ?? -1).toBeGreaterThanOrEqual(0);
        expect((box?.x ?? 0) + (box?.width ?? width + 1)).toBeLessThanOrEqual(width);
      }
    });
  }
});
