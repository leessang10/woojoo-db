import { test, expect } from './fixtures';

test('clicking a connection opens its tab, which lists its details and schemas and opens a schema tab', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('Alex Morgan', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '연결 전환', exact: true }).click();
  await page.locator('[data-connection-option]').filter({ hasText: 'Woojoo playground' }).click();
  const tab = page.getByRole('tab', { name: 'Woojoo playground', exact: true });
  await expect(tab).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('.object-view-bar .view-option')).toHaveText(['상세', '스키마']);
  const details = page.getByRole('table', { name: '연결 상세' });
  await expect(details.getByRole('row', { name: /엔진/ })).toContainText('PostgreSQL');
  await expect(details.getByRole('row', { name: /서버 버전/ })).toContainText('Demo');
  await page.locator('.object-view-bar').getByRole('button', { name: '스키마', exact: true }).click();
  await page.locator('.object-table .object-name', { hasText: 'public' }).click();
  await expect(page.getByRole('tab', { name: 'public', exact: true })).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('.object-view-bar .view-option')).toHaveText(['상세', '테이블', '뷰', '루틴', '트리거', 'ERD']);
  // Reopening the connection reuses its single tab.
  await page.getByRole('button', { name: '연결 전환', exact: true }).click();
  await page.locator('[data-connection-option]').filter({ hasText: 'Woojoo playground' }).click();
  await expect(tab).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('.tab-list').getByRole('tab')).toHaveCount(3);
});
