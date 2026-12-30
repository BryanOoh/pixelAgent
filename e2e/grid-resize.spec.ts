import { test, expect } from '@playwright/test';

const TOOLBAR = '[data-pixelagent-toolbar-portal]';
const TILE = '.bx-work';
const HANDLE = '.pa-resize-handle';

test.describe('Grid resize', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await page.locator(TOOLBAR).getByRole('button', { name: 'Edit' }).click();
    await page.locator(`${TILE} .bx-title`).click({ force: true });
  });

  test('dragging the handle one column over widens the tile by one track', async ({ page }) => {
    const tile = page.locator(TILE);
    const before = (await tile.boundingBox())!;
    const handle = (await page.locator(HANDLE).boundingBox())!;
    const x = handle.x + handle.width / 2;
    const y = handle.y + handle.height / 2;

    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + before.width / 2, y, { steps: 8 });
    await page.mouse.up();

    await expect(tile).toHaveCSS('grid-column-start', 'span 3');
    const after = (await tile.boundingBox())!;
    expect(after.width).toBeGreaterThan(before.width * 1.4);
    expect(after.height).toBe(before.height);
    await expect(page.locator(HANDLE)).toHaveAccessibleName(/3 columns by 1 row/);
  });

  test('dragging a left corner moves the line the tile starts on and keeps its right edge', async ({ page }) => {
    const tile = page.locator(TILE);
    const west = page.locator('.pa-span-target .pa-size-handle--nw');
    await expect(page.locator('.pa-span-target .pa-size-handle')).toHaveCount(4);
    const wide = (await tile.boundingBox())!;
    const dragWest = async (by: number) => {
      const handle = (await west.boundingBox())!;
      const x = handle.x + handle.width / 2;
      const y = handle.y + handle.height / 2;
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + by, y, { steps: 8 });
      await page.mouse.up();
    };

    await dragWest(wide.width / 2);
    await expect(page.locator('.pa-span-target .pa-size-handle')).toHaveCount(8);
    await expect(tile).toHaveCSS('grid-column-end', 'span 1');
    await expect(tile).not.toHaveCSS('grid-column-start', 'auto');
    const narrow = (await tile.boundingBox())!;
    expect(Math.round(narrow.x + narrow.width)).toBe(Math.round(wide.x + wide.width));
    expect(narrow.x).toBeGreaterThan(wide.x + 50);

    await dragWest(-wide.width / 2);
    await expect(tile).toHaveCSS('grid-column-end', 'span 2');
    expect(Math.round((await tile.boundingBox())!.x)).toBe(Math.round(wide.x));
  });

  test('arrow keys on the handle change the span and stop at both ends', async ({ page }) => {
    const tile = page.locator(TILE);
    const handle = page.locator(HANDLE);

    await handle.focus();
    for (let press = 0; press < 4; press++) await handle.press('ArrowDown');
    await expect(tile).toHaveCSS('grid-row-start', 'span 2');

    await handle.press('ArrowUp');
    await handle.press('ArrowUp');
    await expect(handle).toHaveAccessibleName(/2 columns by 1 row/);
  });
  test('a tile of an uneven grid gets the handle, a part of a row inside it does not', async ({ page }) => {
    await page.addStyleTag({
      content: `
        .site-agent-bento .bx-grid { grid-template-columns: 2fr 1fr 1fr 1fr 1fr 2fr !important; }
        .site-agent-bento .bx-row { display: grid !important; grid-template-columns: 40px 1fr auto; }
      `,
    });
    const handle = page.locator(HANDLE);
    const cornerOf = async (selector: string) => {
      const box = (await page.locator(selector).boundingBox())!;
      return { x: box.x + box.width, y: box.y + box.height };
    };
    const handleCentre = async () => {
      const box = (await handle.boundingBox())!;
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    };

    await page.keyboard.press('Escape');
    await page.locator('.site-agent-bento .bx-guard .bx-row-text').first().click({ force: true });
    await expect(handle).toHaveAccessibleName(/2 columns by 1 row/);
    await expect
      .poll(async () => {
        const [centre, corner] = [await handleCentre(), await cornerOf('.site-agent-bento .bx-guard')];
        return Math.hypot(centre.x - corner.x, centre.y - corner.y);
      })
      .toBeLessThan(8);

    await handle.focus();
    await handle.press('ArrowRight');
    await expect(page.locator('.site-agent-bento .bx-guard')).toHaveCSS('grid-column-start', 'span 3');
  });

  test('a span chosen on a wide screen leaves the narrower layouts alone and comes back', async ({ page }) => {
    const handle = page.locator(HANDLE);
    await handle.focus();
    await handle.press('ArrowRight');
    await expect(page.locator(TILE)).toHaveCSS('grid-column-start', 'span 3');

    const narrowest = () =>
      page.evaluate(() =>
        Math.min(
          ...Array.from(document.querySelectorAll('.site-agent-bento .bx-tile'), (tile) =>
            tile.getBoundingClientRect().width
          )
        )
      );
    for (const width of [800, 375]) {
      await page.setViewportSize({ width, height: 720 });
      await expect.poll(narrowest).toBeGreaterThan(200);
    }

    await page.setViewportSize({ width: 1280, height: 720 });
    await expect(page.locator(TILE)).toHaveCSS('grid-column-start', 'span 3');
  });
});
