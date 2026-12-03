import { chooseLanguage } from './select-control';
import { test, expect, openQueryTab } from './fixtures';

test('sidebar can be collapsed, restored by keyboard, and remembers its state', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.sidebar')).toBeVisible();
  await page.getByRole('button', { name: '사이드바 접기', exact: true }).click();
  await expect(page.locator('.sidebar')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '사이드바 펼치기', exact: true })).toBeVisible();
  await page.reload();
  await expect(page.locator('.sidebar')).toHaveCount(0);
  await page.keyboard.press('Control+b');
  await expect(page.locator('.sidebar')).toBeVisible();
  await page.reload();
  await expect(page.locator('.sidebar')).toBeVisible();
});

test('English covers workspace, dialogs, errors and persists without changing SQL', async ({ page }) => {
  await page.goto('/');
  await openQueryTab(page);
  const sql = await page.locator('.cm-content').innerText();
  await chooseLanguage(page, 'en');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.getByRole('button', { name: 'Run', exact: true })).toBeVisible();
  await expect(page.locator('.cm-content')).toHaveText(sql, { useInnerText: true });
  await page.getByRole('button', { name: 'New connection', exact: true }).click();
  await expect(page.getByLabel('Host', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Test connection', exact: true })).toBeDisabled();
  await expect(page.locator('.connection-availability')).toContainText('desktop');
  await page.keyboard.press('Escape');
  await page.getByRole('tab', { name: 'users', exact: true }).click();
  await page.getByText('Alex Morgan', { exact: true }).dblclick();
  await expect(page.getByRole('heading', { name: 'Edit cell' })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('tab', { name: 'Query 1', exact: true }).click();
  await page.getByRole('button', { name: 'Help', exact: true }).click();
  await expect(page.locator('.help-content')).not.toContainText(/[가-힣]/);
  await page.keyboard.press('Escape');
  await page.reload();
  await page.keyboard.press('Control+,');
  await expect(page.getByLabel('언어 / Language')).toHaveAttribute('data-value', 'en');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Run', exact: true })).toBeVisible();
  await chooseLanguage(page, 'ko');
  await expect(page.getByRole('button', { name: '실행', exact: true })).toBeVisible();
});

test('new connection opens as a tab that keeps its draft across tab switches', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('새 연결').click();
  const form = page.locator('.connection-editor');
  await form.getByLabel('연결 이름', { exact: true }).fill('Draft profile');
  const draft = page.getByRole('tab', { name: '새 연결' });
  await expect(draft).toHaveAttribute('aria-selected', 'true');
  await page.getByRole('tab').first().click();
  await expect(form).toHaveCount(0);
  await draft.click();
  await expect(form.getByLabel('연결 이름', { exact: true })).toHaveValue('Draft profile');
  await form.getByRole('button', { name: '취소', exact: true }).click();
  await expect(draft).toHaveCount(0);
});

test('result search matches staged cell values', async ({ page }) => {
  await page.goto('/');
  await page.getByText('Alex Morgan', { exact: true }).dblclick();
  await page.getByLabel('셀 값').fill('Staged Name');
  await page.getByRole('button', { name: '변경 대기열에 추가' }).click();
  await page.getByLabel('결과 필터').fill('Staged Name');
  await expect(page.locator('.data-grid').getByText('Staged Name', { exact: true })).toBeVisible();
});
