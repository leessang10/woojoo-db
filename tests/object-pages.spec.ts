import { chooseLanguage } from './select-control';
import { test, expect } from './fixtures';

test('schema list opens searchable table details and returns to existing editable data', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('Alex Morgan', { exact: true })).toBeVisible();
  await page.getByText('Alex Morgan', { exact: true }).dblclick();
  await page.getByLabel('셀 값').fill('Keep pending');
  await page.getByRole('button', { name: '변경 대기열에 추가' }).click();
  await page.locator('.tree-schema').click({ button: 'right' });
  await page.getByRole('menuitem', { name: '스키마 상세' }).click();
  await expect(page.getByRole('tab', { name: 'public', exact: true })).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('.object-heading')).toHaveCount(0);
  await expect(page.locator('.object-view-bar .view-option')).toHaveText(['상세','테이블','뷰','루틴','트리거','ERD']);
  await page.locator('.object-view-bar').getByRole('button',{name:'상세',exact:true}).click();
  await expect(page.locator('.object-table-scroll .details-table')).toContainText('소유자');
  await expect(page.locator('.object-table')).toHaveCount(0);
  await page.screenshot({path:'test-results/schema-details-compact.png'});
  await page.locator('.object-view-bar').getByRole('button',{name:'뷰',exact:true}).click();
  await expect(page.getByLabel('스키마 내 테이블 검색')).toHaveCount(0);
  await page.locator('.object-view-bar').getByRole('button',{name:'테이블',exact:true}).click();
  await page.getByLabel('스키마 내 테이블 검색').fill('missing');
  await expect(page.locator('.object-table tbody tr')).toHaveCount(0);
  await page.getByLabel('스키마 내 테이블 검색').fill('users');
  await page.locator('.object-table .object-name').click();
  await expect(page.getByRole('tab', { name: 'users', exact: true })).toHaveAttribute('aria-selected', 'true');
  // A table's name opens its data; the columns are one view over.
  await expect(page.locator('.data-grid').getByText('Keep pending', { exact: true })).toBeVisible();
  await page.locator('.object-view-bar').getByRole('button', { name: '컬럼', exact: true }).click();
  await expect(page.locator('.object-table tbody tr')).toHaveCount(6);
  await expect(page.locator('.object-table tbody tr').first()).toContainText('PK');
  await page.getByLabel('컬럼 검색').fill('email');
  await expect(page.locator('.object-table tbody tr')).toHaveCount(1);
  await page.locator('.object-view-bar').getByRole('button', { name: '데이터', exact: true }).click();
  await expect(page.locator('.data-grid').getByText('Keep pending', { exact: true })).toBeVisible();
  await page.locator('.object-view-bar').getByRole('button', { name:'컬럼', exact: true }).click();
  await expect(page.getByLabel('컬럼 검색')).toHaveValue('email');
  await page.locator('.object-view-bar').getByRole('button',{name:'상세',exact:true}).click();
  await expect(page.locator('.object-table-scroll .details-table')).toContainText('추정 행 수');
  await page.screenshot({path:'test-results/table-details-compact.png'});
  await page.getByRole('tabpanel').getByRole('button', { name: 'public', exact: true }).click();
  await expect(page.getByLabel('스키마 내 테이블 검색')).toHaveValue('users');
  await expect(page.locator('.tab-list').getByRole('tab')).toHaveCount(2);
});

test('object pages translate and SELECT opens a separate query tab', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('Alex Morgan', { exact: true })).toBeVisible();
  await chooseLanguage(page, 'en');
  await page.locator('.tree-table').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'View structure' }).click();
  await expect(page.getByRole('columnheader', { name: 'Nullable' })).toBeVisible();
  await expect(page.locator('.object-table tbody tr')).toHaveCount(6);
  await page.locator('.tree-table').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Open SELECT query' }).click();
  await expect(page.locator('.cm-content')).toContainText('SELECT *');
  await expect(page.locator('.tab-list').getByRole('tab')).toHaveCount(2);
  await page.getByRole('tab', { name: 'users', exact: true }).click();
  await page.getByRole('button', { name: 'Refresh details' }).click();
  await expect(page.locator('.object-table tbody tr')).toHaveCount(6);
});

test('native metadata errors can be retried without reading table data again', async ({ page }) => {
  await page.addInitScript(() => {
    let reads = 0;
    Object.defineProperty(window, 'isTauri', { value: true });
    Object.defineProperty(window, '__TAURI_INTERNALS__', { value: {
      invoke: async (command: string) => {
        if (command === 'connect_db') return 'metadata-test';
        if (command === 'list_tables') return [{ schema: 'app', name: 'widgets' }];
        if (command === 'read_table') {
          if (++reads > 1) throw new Error('Unexpected data read');
          return { columns: [], rows: [], elapsedMs: 0, affected: 0, truncated: false };
        }
        if (command === 'schema_info') return {info:{name:'app'},tables:[{schema:'app',name:'widgets'}]};
        if (command === 'table_info') return {indexes:[],constraints:[]};
        if (command === 'describe_table') {
          if (!(window as any).allowMetadata) throw new Error('Metadata unavailable');
          return [{ name: 'widget_id', dataType: 'uuid', primary: true, editable: false, nullable: false, defaultValue: 'gen_random_uuid()' }];
        }
        throw new Error(`Unexpected command: ${command}`);
      },
    } });
  });
  await page.goto('/');
  await page.getByLabel('새 연결').click();
  await page.getByRole('button', { name: '연결하기', exact: true }).click();
  await expect(page.locator('.tree-table')).toHaveText('widgets');
  await page.locator('.tree-table').click({ button: 'right' });
  await page.getByRole('menuitem', { name: '구조 보기' }).click();
  await expect(page.getByRole('alert')).toContainText('Metadata unavailable');
  await page.evaluate(()=>{(window as any).allowMetadata=true;});
  await page.getByRole('button', { name: '상세 새로고침' }).click();
  await expect(page.getByRole('alert')).not.toBeVisible();
  await expect(page.locator('.object-table tbody')).toContainText('gen_random_uuid()');
  await expect(page.locator('.object-table tbody')).toContainText('허용 안 함');
});
