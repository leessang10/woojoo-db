import { test, expect } from './fixtures';

test('result columns can be widened by dragging, keyed, fitted and reset', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('Alex Morgan', { exact: true })).toBeVisible();
  const heading = page.locator('.data-grid thead th').nth(2);
  const handle = heading.locator('.column-resizer');
  const before = (await heading.boundingBox())!.width;

  const box = (await handle.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + 300, box.y + box.height / 2, { steps: 5 });
  await page.mouse.up();
  const widened = (await heading.boundingBox())!.width;
  expect(widened).toBeGreaterThan(before + 200);
  // Releasing the drag must not also toggle sorting on the heading.
  await expect(heading).toHaveAttribute('aria-sort', 'none');
  // Cells in the column follow the heading width instead of the default 320px cap.
  const cell = page.locator('.data-grid tbody tr:not(.spacer-row)').first().locator('td').nth(2);
  expect(Math.round((await cell.boundingBox())!.width)).toBe(Math.round(widened));

  await handle.focus();
  await page.keyboard.press('ArrowLeft');
  expect((await heading.boundingBox())!.width).toBeLessThan(widened);

  await handle.press('Escape');
  await expect(heading).not.toHaveAttribute('data-resized');

  await handle.dblclick();
  await expect(heading).toHaveAttribute('data-resized', 'true');
  await expect(heading).toHaveAttribute('aria-sort', 'none');
});
