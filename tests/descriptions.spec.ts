import { test, expect } from './fixtures';

const view = (page: import('@playwright/test').Page, name: string) => page.locator('.object-view-bar').getByRole('button', { name, exact: true });

test('table and column descriptions appear in the data grid, row details and ERD', async ({ page }) => {
  await page.addInitScript(() => {
    const columns = [
      { name: 'id', dataType: 'bigint', primary: true, editable: false },
      { name: 'grade', dataType: 'text', primary: false, editable: true, comment: '회원 등급 코드 (A: 우수, B: 일반)' },
    ];
    Object.defineProperty(window, 'isTauri', { value: true });
    Object.defineProperty(window, '__TAURI_INTERNALS__', { value: { invoke: async (command: string) => {
      if (command === 'connect_db') return 'commented';
      if (command === 'list_tables') return [{ schema: 'public', name: 'members' }];
      if (command === 'read_table') return { columns, rows: [{ id: '1', grade: 'A' }], elapsedMs: 1, affected: 0, truncated: false };
      if (command === 'describe_table') return columns.map((c, i) => ({ ...c, nullable: !c.primary, defaultValue: null, comment: c.comment ?? '', ordinal: i + 1 }));
      if (command === 'read_erd') return { tables: [{ table: { schema: 'public', name: 'members' }, columns, comment: '서비스 가입 회원' }], foreignKeys: [] };
      if (command === 'schema_info') return { info: { name: 'public' }, tables: [{ schema: 'public', name: 'members', comment: '서비스 가입 회원' }] };
      if (command === 'table_info') return { indexes: [], constraints: [] };
      if (command === 'credential_status') return { supported: false, saved: false, available: false };
      if (command.startsWith('plugin:event|')) return 1;
      throw new Error(command);
    } } });
  });
  await page.goto('/');
  await page.getByLabel('새 연결', { exact: true }).click();
  await page.getByRole('button', { name: '연결하기', exact: true }).click();
  await page.locator('.tree-table').click();

  const grade = page.locator('.data-grid thead th').nth(2);
  await expect(grade.locator('.col-comment')).toHaveText('회원 등급 코드 (A: 우수, B: 일반)');
  await expect(grade).toHaveAttribute('title', 'grade — 회원 등급 코드 (A: 우수, B: 일반)');
  await expect(page.locator('.data-grid thead th').nth(1).locator('.col-comment')).toHaveCount(0);
  await expect(page.locator('.grid-table-comment')).toHaveText('서비스 가입 회원');

  await page.getByRole('button', { name: '행 상세 패널', exact: true }).click();
  await expect(page.locator('.row-inspector-comment')).toHaveText('회원 등급 코드 (A: 우수, B: 일반)');

  await view(page, '관계').click();
  await page.getByRole('button', { name: '스키마 ERD에서 보기' }).click();
  await expect(page.locator('.erd-table-node')).toHaveCount(1);
  await expect(page.locator('.erd-table-comment')).toHaveText('서비스 가입 회원');
  await expect(page.locator('.erd-column[data-column="grade"] .erd-column-comment')).toHaveText('회원 등급 코드 (A: 우수, B: 일반)');
  await page.getByLabel('설명 표시').uncheck();
  await expect(page.locator('.erd-table-comment')).toHaveCount(0);
  await expect(page.locator('.erd-column-comment')).toHaveCount(0);
  await expect(page.locator('.erd-column[data-column="grade"]')).toHaveAttribute('title', 'grade — 회원 등급 코드 (A: 우수, B: 일반)');
});
