import { expect, test, type Route } from '@playwright/test';
import { StatesPage } from '../app';

test.describe('detail panel', () => {
  let app: StatesPage;

  test.beforeEach(async ({ page }) => {
    app = new StatesPage(page);
  });

  test('Iowa: county totals differ from the state record by +1', async () => {
    await app.open();
    await app.state(app.list1, 'Iowa').click();
    await expect(app.detail.getByTestId('state-population')).toHaveText('3,090,415');
    await expect(app.detail.getByTestId('county-count')).toHaveText('99');
    await expect(app.detail.getByTestId('county-total')).toHaveText('3,090,416');
    await expect(app.detail.getByTestId('population-match')).toContainText('differ from the state population by +1');
    await expect(app.detail.locator('tbody tr')).toHaveCount(99);
  });

  test('Alabama: 67 counties whose total matches', async () => {
    await app.open();
    await app.state(app.list1, 'Alabama').click();
    await expect(app.detail.getByTestId('county-count')).toHaveText('67');
    await expect(app.detail.getByTestId('population-match')).toContainText('match the state population');
    await expect(app.detail.locator('tbody tr').first()).toContainText(['Autauga County']);
  });

  test('non-ASCII county names and multi-word state names work end to end', async () => {
    await app.open();
    await app.state(app.list1, 'New Mexico').click();
    await expect(app.detail.getByRole('cell', { name: 'Doña Ana County' })).toBeVisible();

    await app.state(app.list1, 'District of Columbia').click();
    await expect(app.detail.getByTestId('detail-name')).toHaveText('District of Columbia');
    await expect(app.detail.getByTestId('county-count')).toHaveText('1');
  });

  test('details are fetched from the detail link the API returned', async ({ page }) => {
    await page.route('**/states', async (route) => {
      const response = await route.fetch();
      const states = (await response.json()) as { state: string; detail: string }[];
      const patched = states.map((s) => (s.state === 'Iowa' ? { ...s, detail: `${s.detail}?probe=from-api` } : s));
      await route.fulfill({ response, json: patched });
    });
    await app.open();

    const request = page.waitForRequest((req) => req.url().includes('/state/Iowa'));
    await app.state(app.list1, 'Iowa').click();
    expect(new URL((await request).url()).search).toBe('?probe=from-api');
    await expect(app.detail.getByTestId('detail-name')).toHaveText('Iowa');
  });

  test('the detail panel scrolls instead of growing the page', async ({ page }) => {
    await app.open();
    const pageHeight = () => page.evaluate(() => document.documentElement.scrollHeight);

    await app.state(app.list1, 'Delaware').click();
    await expect(app.detail.locator('tbody tr')).toHaveCount(3);
    const small = await pageHeight();

    await app.state(app.list1, 'Texas').click();
    await expect(app.detail.locator('tbody tr')).toHaveCount(254);
    expect(await pageHeight()).toBe(small);
    const panel = await app.detail.evaluate((el) => ({ scroll: el.scrollHeight, client: el.clientHeight }));
    expect(panel.scroll).toBeGreaterThan(panel.client);
  });

  test('switching states starts the detail panel at the top, also for cached details', async () => {
    await app.open();
    for (const [name, rows] of [['Iowa', 99], ['Texas', 254]] as const) {
      await app.state(app.list1, name).click();
      await expect(app.detail.locator('tbody tr')).toHaveCount(rows);
    }

    await app.detail.evaluate((el) => (el.scrollTop = el.scrollHeight));
    await app.state(app.list1, 'Iowa').click();
    await expect(app.detail.getByTestId('detail-name')).toHaveText('Iowa');
    expect(await app.detail.evaluate((el) => el.scrollTop)).toBe(0);
  });

  test('a slow earlier response never overwrites the latest selection', async ({ page }) => {
    let releaseAlabama!: () => void;
    const alabamaHeld = new Promise<void>((resolve) => (releaseAlabama = resolve));
    await page.route('**/state/Alabama', async (route: Route) => {
      await alabamaHeld;
      await route.continue().catch(() => undefined);
    });
    await app.open();

    await app.state(app.list1, 'Alabama').click();
    await app.state(app.list1, 'Iowa').click();
    await expect(app.detail.getByTestId('detail-name')).toHaveText('Iowa');
    releaseAlabama();
    await page.waitForTimeout(300);
    await expect(app.detail.getByTestId('detail-name')).toHaveText('Iowa');
  });

  test('API errors are shown with a retry', async ({ page }) => {
    let fail = true;
    await page.route('**/state/Texas', async (route) => {
      if (fail) await route.fulfill({ status: 500, json: { error: { code: 'INTERNAL_ERROR', message: 'Internal server error' } } });
      else await route.continue();
    });
    await app.open();

    await app.state(app.list1, 'Texas').click();
    await expect(app.detail.getByRole('alert')).toContainText('Internal server error');
    fail = false;
    await app.detail.getByRole('button', { name: 'Retry' }).click();
    await expect(app.detail.getByTestId('detail-name')).toHaveText('Texas');
  });
});
