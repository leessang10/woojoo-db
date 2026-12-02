import { test as base, expect } from '@playwright/test';
export type { Page } from '@playwright/test';

// Data interaction tests opt in; ordinary app startup never shows fixture data.
export const test = base.extend({
  page: async ({ page }, use) => {
    await page.addInitScript(() => localStorage.setItem('woojoo-test-fixtures', 'enabled'));
    await use(page);
  },
});
export { expect };

/** Table tabs have no SQL editor; the users tab's menu opens its SELECT in a query tab. */
export async function openQueryTab(page: import('@playwright/test').Page) {
  await expect(page.getByText('Alex Morgan', { exact: true })).toBeVisible();
  await page.getByRole('tab', { name: 'users', exact: true }).click({ button: 'right' }); await page.getByRole('menuitem', { name: '쿼리로 열기', exact: true }).click();
  await expect(page.locator('.cm-content')).toBeVisible();
}
