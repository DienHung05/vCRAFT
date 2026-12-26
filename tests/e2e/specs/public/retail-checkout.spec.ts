import { expect, test } from '@playwright/test';

/**
 * A guest buys from the cart in four steps (ADR-0030), against the real API: cash on delivery ends on the
 * receipt, and the private link and the phone number both open it again on another device.
 */
test('a guest fills the cart, checks out with cash on delivery and opens the receipt again', async ({
  page,
  browser,
  request,
}) => {
  const { data } = (await (await request.get('/api/v1/products?limit=48')).json()) as {
    data: { slug: string; name: string; priceVnd: number; stock: number; status: string }[];
  };
  const product = data.find((p) => p.priceVnd > 0 && p.stock >= 5 && p.status === 'PUBLISHED');
  test.skip(!product, 'No product with enough stock in this data set');

  await page.goto(`/vi/san-pham/${product?.slug}`);
  await expect(
    page.getByRole('main').getByRole('link', { name: 'Mua', exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Thêm vào giỏ hàng' }).click();
  const cart = page.getByRole('banner').getByRole('link', { name: /^Giỏ hàng, 1 món/ });
  await expect(cart).toBeVisible();
  await cart.click();
  await page.getByRole('main').getByRole('link', { name: 'Đặt hàng', exact: true }).click();

  // Step 1. A phone of its own, so repeated runs do not meet the open-order limit of one number.
  const phone = `09${String(Date.now()).slice(-8)}`;
  await page.getByLabel('Họ và tên người nhận').fill('Khách Thử');
  await page.getByLabel('Số điện thoại').fill(phone);
  await page.getByLabel('Tỉnh, thành phố').selectOption('Thành phố Hà Nội');
  await page.getByLabel('Phường, xã').selectOption({ index: 1 });
  await page.getByLabel('Địa chỉ cụ thể').fill('Số 12, ngõ 5');
  await page.getByRole('button', { name: 'Chọn cách thanh toán' }).click();

  // Step 2, and the browser's back button returns to a form that is still filled in.
  await expect(page.getByRole('heading', { name: 'Phương thức thanh toán' })).toBeVisible();
  await page.goBack();
  await expect(page.getByLabel('Họ và tên người nhận')).toHaveValue('Khách Thử');
  await expect(page.getByLabel('Tỉnh, thành phố')).toHaveValue('Thành phố Hà Nội');
  await expect(page.getByLabel('Phường, xã')).not.toHaveValue('');
  await page.getByRole('button', { name: 'Chọn cách thanh toán' }).click();
  await page.getByRole('radio', { name: /COD/ }).check();
  await page.getByRole('button', { name: 'Xem lại và xác nhận' }).click();

  // Step 3.
  await expect(page.getByRole('heading', { name: 'Xác nhận thanh toán' })).toBeVisible();
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Xác nhận đặt hàng' }).click();

  // Step 4.
  await page.waitForURL(/\/vi\/don-hang\/VCM/);
  await expect(page.getByRole('heading', { name: 'Cảm ơn bạn, đơn đã được đặt' })).toBeVisible();
  const code = await page.getByTestId('order-code').innerText();
  await expect(page.getByRole('banner').getByRole('link', { name: 'Giỏ hàng' })).toBeVisible();

  // Someone else sees nothing without the phone number.
  const other = await browser.newContext();
  const stranger = await other.newPage();
  await stranger.goto(new URL(`/vi/don-hang/${code}`, page.url()).href);
  await expect(stranger.getByLabel('Số điện thoại đã đặt')).toBeVisible();
  await expect(stranger.getByText('Khách Thử')).toHaveCount(0);
  await stranger.getByLabel('Số điện thoại đã đặt').fill(phone);
  await stranger.getByRole('button', { name: 'Mở biên nhận' }).click();
  await expect(stranger.getByRole('article', { name: 'Biên nhận' })).toBeVisible();
  await other.close();

  // Put the piece back on sale, so the data set stays usable.
  await page.getByRole('button', { name: 'Hủy đơn' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Hủy đơn' }).click();
  await expect(page.getByRole('heading', { name: 'Đơn đã hủy' })).toBeVisible();
});

for (const [path, heading] of [
  ['/vi/huong-dan', 'Hướng dẫn sử dụng'],
  ['/vi/hoi-dap', 'Hỏi đáp thường gặp'],
  ['/en/guide', 'User guide'],
  ['/en/faq', 'Frequently asked questions'],
] as const)
  test(`${path} opens without errors`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text());
    });
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
    expect(errors).toEqual([]);
  });
