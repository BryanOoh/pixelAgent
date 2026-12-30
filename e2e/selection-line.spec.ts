import { expect, test } from '@playwright/test';

test('the selection line ignores a pointer that is on the Edit rail in front of it', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Edit' }).first().click();
  const heading = page.locator('h1 span').first();
  await heading.click({ force: true });
  const box = (await heading.boundingBox())!;
  const joined = () =>
    page
      .locator('.pa-edit-outlines svg')
      .first()
      .evaluate((svg) => svg.parentElement!.style.getPropertyValue('--pa-line-join'));

  const handle = (await page.getByRole('button', { name: 'Drag edit panel' }).boundingBox())!;
  await page.mouse.move(handle.x + 15, handle.y + 15);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width - 4, box.y + box.height / 2, { steps: 20 });
  await page.mouse.up();
  await expect.poll(joined).toBe('0.00');

  await page.mouse.move(box.x + 30, box.y + box.height + 6, { steps: 8 });
  await expect.poll(joined).toBe('1.00');
});
