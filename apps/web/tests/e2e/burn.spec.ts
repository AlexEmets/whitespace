import { expect, test, type Page } from '@playwright/test';
import { installMockBackend } from './mockBackend';
import { TestState } from './testState';

/**
 * /burn in a real browser. Only the cached snapshot the page fetches from /burn/data is stood in
 * for: a year and a half of weekly 30K WBT burns at a flat $2, today's price $10, and the 53M
 * one-off WhiteBIT's own history leaves out.
 */

const DAY = 86_400;
const NOW = Math.floor(Date.now() / 1000);
const WBT = 10n ** 8n;
const hash = (n: number) => `0x${n.toString(16).padStart(64, '0')}`;
const ONE_OFF = '0xc36d68c68f87a9704d3121c1c5ddc0f7f2cdb148aeba6c6fab5e862fd7eaa1b8';

const SNAPSHOT = {
  updatedAt: NOW,
  burns: [
    ...Array.from({ length: 78 }, (_, i) => ({ at: NOW - i * 7 * DAY - DAY, amount: (30_000n * WBT).toString(), txHash: hash(i + 1) })),
    { at: NOW - 300 * DAY, amount: (53_000_000n * WBT).toString(), txHash: ONE_OFF },
  ],
  burner: '0xd77d461d51d356569ee281795Afd5eb62e2e8f0c',
  prices: [[NOW - (NOW % DAY) - 600 * DAY, 2]],
  priceNow: 10,
};

async function open(page: Page, baseURL: string | undefined) {
  await installMockBackend(page, new TestState(), `${baseURL}/__api`);
  await page.route('**/burn/data', (route) => route.fulfill({ json: SNAPSHOT }));
  await page.goto('/burn');
  await expect(page.getByTestId('burn-total')).toContainText('2.34M', { timeout: 30_000 });
}

test('/burn: totals in WBT and dollars, the one-off apart, and the history to any day', async ({ page, baseURL }) => {
  await open(page, baseURL);
  await expect(page.getByTestId('burn-total')).toContainText('in 78 burns');
  await expect(page.getByTestId('burn-spent')).toContainText('$4.68M');
  await expect(page.getByTestId('burn-worth')).toContainText('$23.4M');
  await expect(page.getByTestId('burn-oneoff')).toContainText('53,000,000 WBT');

  const readout = page.getByTestId('history-readout');
  await expect(page.getByTestId('history-wbt')).toHaveText('2,340,000 WBT');
  const plot = page.getByTestId('history-plot');
  await plot.hover({ position: { x: 1, y: 40 } });
  await expect(page.getByTestId('history-wbt')).toHaveText('30,000 WBT');
  const box = (await plot.boundingBox())!;
  await plot.hover({ position: { x: box.width / 2, y: 40 } });
  await expect(page.getByTestId('history-wbt')).not.toHaveText('30,000 WBT');
  await expect(page.getByTestId('history-wbt')).not.toHaveText('2,340,000 WBT');
  await expect(readout).toContainText('Value when burned');

  await page.getByTestId('history-mode-usd').click();
  await expect(page.getByTestId('history-worth-line')).toBeVisible();

  await page.getByTestId('forecast-preset-156').click();
  await expect(page.getByTestId('forecast-more')).toContainText('WBT');
  await expect(page.getByTestId('burn-table').locator('tbody tr').first()).toContainText('$60,000');
});

test('/burn: the monthly bars zoom with the handles and pan with the window', async ({ page, baseURL }) => {
  await open(page, baseURL);
  const bars = page.getByTestId('burn-bar');
  const label = page.getByTestId('burn-range-label');
  const all = await bars.count();
  const nav = page.getByTestId('burn-nav');
  await nav.scrollIntoViewIfNeeded();
  const box = (await nav.boundingBox())!;
  const mid = box.y + box.height / 2;

  const from = (await page.getByTestId('burn-range-from').boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, mid);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, mid, { steps: 8 });
  await page.mouse.up();
  const zoomed = await bars.count();
  expect(zoomed).toBeLessThan(all);
  expect(zoomed).toBeGreaterThan(2);

  const before = await label.innerText();
  const win = (await page.getByTestId('burn-nav-window').boundingBox())!;
  await page.mouse.move(win.x + win.width / 2, mid);
  await page.mouse.down();
  await page.mouse.move(win.x + win.width / 2 - box.width / 4, mid, { steps: 8 });
  await page.mouse.up();
  await expect(label).not.toHaveText(before);
  await expect(bars).toHaveCount(zoomed);

  await page.getByTestId('burn-year-all').click();
  await expect(bars).toHaveCount(all);
});

test('/burn: the WBT tabs move between SoulDrop and Burn', async ({ page, baseURL }) => {
  await open(page, baseURL);
  await expect(page.getByTestId('nav-wbt').first()).toHaveClass(/active/);
  await expect(page.getByTestId('wbt-tab-burn')).toHaveAttribute('aria-current', 'page');
  await page.route('**/souls/data', (route) => route.fulfill({ status: 503, json: { error: 'souls data unavailable' } }));
  await page.getByTestId('wbt-tab-souls').click();
  await page.waitForURL('**/souls', { timeout: 30_000 });
});

test('/burn: fits a phone without sideways scrolling', async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await open(page, baseURL);
  await expect(page.getByTestId('burn-history')).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});
