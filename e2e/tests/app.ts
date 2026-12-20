import { expect, type Locator, type Page } from '@playwright/test';

export class StatesPage {
  readonly list1: Locator;
  readonly list2: Locator;
  readonly search: Locator;
  readonly detail: Locator;

  constructor(readonly page: Page) {
    this.list1 = page.getByTestId('list-1').getByTestId('state-list');
    this.list2 = page.getByTestId('list-2').getByTestId('state-list');
    this.search = page.getByLabel('Filter list 2');
    this.detail = page.getByTestId('detail-panel');
  }

  async open(): Promise<void> {
    await this.page.goto('/');
    await expect(this.list1.getByRole('button')).toHaveCount(51);
  }

  state(list: Locator, name: string): Locator {
    return list.getByRole('button', { name: new RegExp(`^${name}( \\(highlighted\\))?$`) });
  }

  async names(list: Locator): Promise<string[]> {
    return list.locator('.state-name').allTextContents();
  }

  async highlighted(list: Locator): Promise<string[]> {
    return list.locator('.highlighted .state-name').allTextContents();
  }
}
