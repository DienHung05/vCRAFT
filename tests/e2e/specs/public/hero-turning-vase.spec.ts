import { expect, type Page, test } from '@playwright/test';

/**
 * The home hero is a film of one vase being made (BRAND §6.3 #1). It plays on phones and desktops alike, after the
 * page has loaded; a visitor can pause it, and reduced motion gets a still of the finished vase and no download.
 */
const filmRequests = (page: Page) => {
  const seen: string[] = [];
  page.on('request', (request) => {
    if (/\/films\/hero[^/]*\.(webm|mp4)/.test(request.url())) seen.push(request.url());
  });
  return seen;
};

for (const [device, viewport] of [
  ['mobile', { width: 375, height: 800 }],
  ['desktop', { width: 1440, height: 900 }],
] as const) {
  test(`hero film plays and can be paused on ${device}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto('/vi');
    const film = page.getByTestId('hero-film');
    await film.scrollIntoViewIfNeeded();
    await expect(film).toHaveAttribute('data-scene', 'story', { timeout: 15_000 });
    const story = film.locator('video').nth(1);
    const time = () => story.evaluate((video: HTMLVideoElement) => video.currentTime);
    await expect.poll(time).toBeGreaterThan(0.5);

    await film.getByRole('button', { name: 'Dừng phim' }).click();
    await expect.poll(() => story.evaluate((video: HTMLVideoElement) => video.paused)).toBe(true);
    const stopped = await time();
    await page.waitForTimeout(400);
    expect(await time()).toBe(stopped);
    await expect(film.getByRole('button', { name: 'Phát phim' })).toBeVisible();
  });
}

test('the finished vase keeps turning after the story', async ({ page }) => {
  await page.goto('/vi');
  const film = page.getByTestId('hero-film');
  await expect(film).toHaveAttribute('data-scene', 'story', { timeout: 15_000 });
  await film
    .locator('video')
    .nth(1)
    .evaluate((video: HTMLVideoElement) => {
      video.currentTime = video.duration - 0.3;
    });
  await expect(film).toHaveAttribute('data-scene', 'turn');
  const turn = film.locator('video').first();
  await expect
    .poll(() => turn.evaluate((video: HTMLVideoElement) => !video.paused && video.currentTime > 0))
    .toBe(true);
});

test('reduced motion shows a still and downloads no film', async ({ page }) => {
  const requests = filmRequests(page);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/vi', { waitUntil: 'networkidle' });
  const still = page.getByTestId('hero-film').locator('img');
  await expect(still).toBeVisible();
  expect(await still.evaluate((img: HTMLImageElement) => img.currentSrc)).toContain('hero-end');
  expect(requests).toEqual([]);
});
