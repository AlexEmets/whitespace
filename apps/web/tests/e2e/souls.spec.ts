import { expect, test, type Page } from '@playwright/test';
import { decodeFunctionData, encodeFunctionResult, multicall3Abi, parseEther, toHex, zeroAddress, type Hex } from 'viem';
import {
  IS_VERIFIED_ATTRIBUTE,
  SOULDROP_ABI,
  SOULDROP_LENS_ABI,
  SOULDROP_LENS_ADDRESS,
  SOUL_ATTRIBUTES_ABI,
  SOUL_REGISTRY_ABI,
  SOUL_REGISTRY_ADDRESS,
} from '../../src/lib/souls';
import { installMockBackend } from './mockBackend';
import { TestState } from './testState';

/**
 * /souls in a real browser. Only what lies outside the app is stood in for: the cached
 * snapshot the page fetches from /souls/data, and Whitechain mainnet's RPC, answered with what
 * the real contracts return for soul #1337 (encoded with the same ABIs the page decodes with).
 */

const OWNER = '0x4aF478e0B14Abd6106766247061DEfccDb9ad859';
const SECOND = '0x00000000000000000000000000000000000000AA';
const e = (n: string) => parseEther(n).toString();
const RATES = [0, 1053578705, 1053588519, 1053600000, 1053700000, 1054000000, 1055237112, 1057000000, 1061000000, 1068000000, 1078063582, 1151063100, 1342270810];

const SNAPSHOT = {
  updatedAt: Math.floor(Date.now() / 1000),
  totals: { souls: '22058', earning: 1037, totalHold: e('3676158.78'), pool: e('671986.19') },
  rates: RATES.map((p, level) => ({ level, min: e(String([0, 10, 200, 1500, 4000, 10000, 16000, 30000, 60000, 100000, 160000, 2000000, 6000000][level])), max: null, percent: String(p) })),
  leaderboard: [{ rank: 1, soulId: '21978', hold: e('900000'), level: 10, unclaimed: '0' }],
  recentClaims: [{ soulId: '677', amount: e('1.77'), at: Math.floor(Date.now() / 1000) - 3 * 3600, txHash: `0x${'94'.repeat(32)}` }],
  weekly: [{ start: 1, total: e('4253'), count: 56 }],
  claimed30d: e('19912.78'),
};

/** Answers one eth_call the page makes, as the mainnet contracts would for soul #1337. */
function answer(to: string, data: Hex): Hex {
  if (to.toLowerCase() === SOULDROP_LENS_ADDRESS.toLowerCase()) {
    return encodeFunctionResult({
      abi: SOULDROP_LENS_ABI,
      functionName: 'getSoulDropInfo',
      result: {
        soulId: 1337n,
        holdWbtAmount: parseEther('200'),
        holdLevel: 2n,
        nextReward: 0n,
        nextRewardCountdown: 1_851_168n,
        nextRewardAt: BigInt(Math.floor(Date.now() / 1000) + 1_851_168),
        availableUnclaimedReward: parseEther('18.612654632259112715'),
      },
    });
  }
  if (to.toLowerCase() === SOUL_REGISTRY_ADDRESS.toLowerCase()) {
    const call = decodeFunctionData({ abi: SOUL_REGISTRY_ABI, data });
    const known = call.args?.[0] === 1337n;
    if (call.functionName === 'soulPrimaryAddress') {
      return encodeFunctionResult({ abi: SOUL_REGISTRY_ABI, functionName: 'soulPrimaryAddress', result: known ? OWNER : zeroAddress });
    }
    return encodeFunctionResult({ abi: SOUL_REGISTRY_ABI, functionName: 'soulAddresses', result: known ? [OWNER, SECOND] : [] });
  }
  try {
    const call = decodeFunctionData({ abi: SOUL_ATTRIBUTES_ABI, data });
    if (call.functionName === 'soulAttributeValue' && (call.args[1] as string).toLowerCase() === IS_VERIFIED_ATTRIBUTE.toLowerCase()) {
      return encodeFunctionResult({ abi: SOUL_ATTRIBUTES_ABI, functionName: 'soulAttributeValue', result: toHex(1, { size: 20 }) });
    }
  } catch {}
  const call = decodeFunctionData({ abi: SOULDROP_ABI, data });
  if (call.functionName === 'claimedAtBySoul') return encodeFunctionResult({ abi: SOULDROP_ABI, functionName: 'claimedAtBySoul', result: 1_777_842_678n });
  if (call.functionName === 'percentByHoldLevelAt') return encodeFunctionResult({ abi: SOULDROP_ABI, functionName: 'percentByHoldLevelAt', result: 1_053_588_519n });
  throw new Error(`unmocked call to ${to}`);
}

async function mockMainnet(page: Page) {
  await page.route('**/souls/data', (route) => route.fulfill({ json: SNAPSHOT }));
  await page.route('https://rpc.whitechain.io/**', async (route) => {
    const body = route.request().postDataJSON() as { id: number; method: string; params: Array<{ to: string; data: Hex }> };
    const reply = (result: unknown) => route.fulfill({ json: { jsonrpc: '2.0', id: body.id, result } });
    if (body.method === 'eth_chainId') return reply('0x753');
    if (body.method !== 'eth_call') return reply(null);
    const { to, data } = body.params[0]!;
    try {
      const calls = decodeFunctionData({ abi: multicall3Abi, data });
      if (calls.functionName === 'aggregate3') {
        const results = (calls.args[0] as readonly { target: string; callData: Hex }[]).map((c) => ({ success: true, returnData: answer(c.target, c.callData) }));
        return reply(encodeFunctionResult({ abi: multicall3Abi, functionName: 'aggregate3', result: results }));
      }
    } catch {}
    return reply(answer(to, data));
  });
}

test('/souls: shows the programme, then a wallet’s SoulDrop ready to claim', async ({ page, baseURL }) => {
  await installMockBackend(page, new TestState(), `${baseURL}/__api`);
  await mockMainnet(page);
  await page.goto('/souls');

  await expect(page.getByTestId('souls-total')).toContainText('22,058', { timeout: 30_000 });
  await expect(page.getByTestId('souls-pool')).toContainText('672.0K');
  await expect(page.getByTestId('souls-levels')).toContainText('1.342%');
  await expect(page.getByTestId('souls-recent')).toContainText('Soul #677');

  await page.getByTestId('soul-address').fill(OWNER);
  await page.getByTestId('soul-lookup').click();
  await expect(page.getByTestId('soul-available')).toHaveText('18.6127 WBT');
  await expect(page.getByTestId('soul-id')).toHaveText('#1337');
  await expect(page.getByTestId('soul-connect')).toBeVisible();
  await expect(page.getByTestId('calc-amount')).toHaveValue('200');
  await expect(page.locator('[data-current="true"]')).toContainText('you');
});

test('/souls: finds a soul by its ID, and says when there is none', async ({ page, baseURL }) => {
  await installMockBackend(page, new TestState(), `${baseURL}/__api`);
  await mockMainnet(page);
  await page.goto('/souls');
  await expect(page.getByTestId('souls-total')).toContainText('22,058', { timeout: 30_000 });

  await page.getByTestId('soul-address').fill('99999');
  await page.getByTestId('soul-address').press('Enter');
  await expect(page.getByTestId('soul-missing')).toContainText('There is no Soul #99999');

  await page.getByTestId('soul-address').fill('#1337');
  await page.getByTestId('soul-lookup').click();
  await expect(page.getByTestId('soul-available')).toHaveText('18.6127 WBT');
  await expect(page.getByTestId('soul-wallets')).toContainText('0x4aF4…d859');
  await expect(page.getByTestId('soul-wallets')).toContainText('0x0000…00AA');
});

test('/souls: the nav links to it, and it shows no wrong-network banner', async ({ page, baseURL }) => {
  await installMockBackend(page, new TestState(), `${baseURL}/__api`);
  await mockMainnet(page);
  await page.goto('/points');
  await page.getByTestId('nav-wbt').first().click();
  await expect(page).toHaveURL(/\/souls$/);
  await expect(page.getByRole('heading', { name: 'Claim your SoulDrop' })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('chain-guard-banner')).toHaveCount(0);
});

test('/souls: fits a phone without sideways scrolling', async ({ page, baseURL }) => {
  await installMockBackend(page, new TestState(), `${baseURL}/__api`);
  await mockMainnet(page);
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/souls');
  await expect(page.getByTestId('souls-levels')).toBeVisible({ timeout: 30_000 });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});
