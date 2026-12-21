import { expect, test } from '@playwright/test';
import { StatesPage } from '../app';

const NE_MATCHES = [
  'Nebraska', 'Nevada', 'New Hampshire', 'New Jersey', 'New Mexico', 'New York',
  'Connecticut', 'Maine', 'Minnesota', 'Tennessee',
];

test.describe('filter for list 2', () => {
  let app: StatesPage;

  test.beforeEach(async ({ page }) => {
    app = new StatesPage(page);
    await app.open();
  });

  test('matches partial text anywhere, case-insensitively, while typing, prefix matches first', async () => {
    await app.search.pressSequentially('n');
    await expect(app.list2.getByRole('button')).not.toHaveCount(51);
    await app.search.pressSequentially('e');
    await expect(app.list2.locator('.state-name')).toHaveText(NE_MATCHES);

    for (const query of ['NE', 'nE']) {
      await app.search.fill(query);
      await expect(app.list2.locator('.state-name')).toHaveText(NE_MATCHES);
    }
  });

  test('does not affect list 1', async () => {
    await app.search.fill('ne');
    await expect(app.list2.getByRole('button')).toHaveCount(10);
    await expect(app.list1.getByRole('button')).toHaveCount(51);
  });

  test('shows an empty state and recovers when cleared', async () => {
    await app.search.fill('zzz');
    await expect(app.page.getByText('No states match the filter.')).toBeVisible();
    await app.page.getByRole('button', { name: 'Clear filter' }).click();
    await expect(app.list2.getByRole('button')).toHaveCount(51);
  });

  test('filtered list keeps highlights and its clicks work', async () => {
    await app.state(app.list1, 'Nevada').dblclick();
    await app.search.fill('ne');
    await expect(app.list2.locator('.highlighted .state-name')).toHaveText(['Nevada']);

    await app.state(app.list2, 'Maine').dblclick();
    await expect(app.list1.locator('.highlighted .state-name')).toHaveText(['Maine', 'Nevada']);
    await app.state(app.list2, 'New Mexico').click();
    await expect(app.detail.getByTestId('detail-name')).toHaveText('New Mexico');
  });
});
