import { expect, test } from '@playwright/test';
import { StatesPage } from '../app';

test.describe('state lists', () => {
  let app: StatesPage;

  test.beforeEach(async ({ page }) => {
    app = new StatesPage(page);
    await app.open();
  });

  test('both lists show all 51 entries (50 states + DC) and are small enough to scroll', async () => {
    await expect(app.list2.getByRole('button')).toHaveCount(51);
    for (const list of [app.list1, app.list2]) {
      const { scrollHeight, clientHeight } = await list.evaluate((el) => ({
        scrollHeight: el.scrollHeight,
        clientHeight: el.clientHeight,
      }));
      expect(scrollHeight).toBeGreaterThan(clientHeight * 2);
    }
  });

  test('single click shows details without highlighting', async () => {
    await app.state(app.list1, 'Alabama').click();
    await expect(app.detail.getByTestId('detail-name')).toHaveText('Alabama');
    expect(await app.highlighted(app.list1)).toEqual([]);
  });

  test('double click in either list toggles the highlight in both lists', async () => {
    await app.state(app.list1, 'Ohio').dblclick();
    await expect(app.list1.locator('.highlighted')).toHaveText(['Ohio (highlighted)']);
    await expect(app.list2.locator('.highlighted')).toHaveText(['Ohio (highlighted)']);

    await app.state(app.list2, 'Utah').dblclick();
    expect(await app.highlighted(app.list1)).toEqual(['Ohio', 'Utah']);
    expect(await app.highlighted(app.list2)).toEqual(['Ohio', 'Utah']);

    await app.state(app.list2, 'Ohio').dblclick();
    await expect(app.list1.locator('.highlighted .state-name')).toHaveText(['Utah']);
    await expect(app.list2.locator('.highlighted .state-name')).toHaveText(['Utah']);
  });

  test('double click on the already selected state does not refetch details', async ({ page }) => {
    const detailRequests: string[] = [];
    page.on('request', (req) => {
      if (new URL(req.url()).pathname.startsWith('/state/')) detailRequests.push(req.url());
    });

    await app.state(app.list1, 'Iowa').click();
    await expect(app.detail.getByTestId('detail-name')).toHaveText('Iowa');
    await app.state(app.list1, 'Iowa').dblclick();
    await expect(app.list1.locator('.highlighted .state-name')).toHaveText(['Iowa']);
    expect(detailRequests).toHaveLength(1);
  });

  test('keyboard: Enter selects, Shift+Enter toggles the highlight', async () => {
    await app.state(app.list1, 'Kansas').focus();
    await app.page.keyboard.press('Enter');
    await expect(app.detail.getByTestId('detail-name')).toHaveText('Kansas');

    await app.state(app.list1, 'Maine').focus();
    await app.page.keyboard.press('Shift+Enter');
    await expect(app.list2.locator('.highlighted .state-name')).toHaveText(['Maine']);
    await expect(app.detail.getByTestId('detail-name')).toHaveText('Kansas');
  });
});
