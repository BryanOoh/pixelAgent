import { test, expect } from '@playwright/test';

const TOOLBAR = '[data-pixelagent-toolbar-portal]';
const TARGET = '.lab-press';

test.describe('Motion', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await page.locator(TOOLBAR).getByRole('button', { name: 'Edit' }).click();
    await page.locator(TARGET).scrollIntoViewIfNeeded();
    await page.locator(TARGET).click({ force: true });
    await page.getByRole('button', { name: 'Motion' }).click();
  });

  test('preview speed stretches a replay and leaves nothing to apply', async ({ page }) => {
    await page.locator(TARGET).evaluate((el) => {
      const marks: number[] = [];
      Object.assign(window, { marks });
      el.addEventListener('transitionrun', () => marks.push(performance.now()));
      el.addEventListener('transitionend', () => marks.push(performance.now()));
    });
    const speed = page.getByRole('button', { name: 'Preview speed' });
    await speed.click();
    await speed.click();
    await expect(speed).toHaveText('5%');
    await page.getByRole('button', { name: 'Replay' }).click();

    await expect
      .poll(() => page.evaluate(() => (window as unknown as { marks: number[] }).marks.length))
      .toBeGreaterThanOrEqual(2);
    const [started, ended] = await page.evaluate(() => (window as unknown as { marks: number[] }).marks);
    expect(ended - started).toBeGreaterThan(2000);
    await expect(page.getByLabel('Duration value')).toHaveValue('120ms');
    await expect(page.getByRole('button', { name: 'Apply 0 pending changes' })).toBeDisabled();
  });

  test('a spring overshoots the pressed size and comes back to it', async ({ page }) => {
    await page.locator('.pa-motion-easing select').selectOption({ label: 'spring' });
    await page.getByLabel('Bounce value').fill('0.5');
    await page.getByLabel('Duration value').fill('600ms');
    await page.getByLabel('Duration value').press('Enter');
    await expect(page.locator(TARGET)).toHaveCSS('transition-timing-function', /^linear\(/);

    await page.locator(TARGET).evaluate((el) => {
      const scales: number[] = [];
      Object.assign(window, { scales });
      const read = () => {
        scales.push(parseFloat(getComputedStyle(el).scale) || 1);
        if (scales.length < 90) requestAnimationFrame(read);
      };
      requestAnimationFrame(read);
    });
    await page.getByRole('button', { name: 'Replay' }).click();
    await expect
      .poll(() => page.evaluate(() => (window as unknown as { scales: number[] }).scales.length))
      .toBe(90);
    const scales = await page.evaluate(() => (window as unknown as { scales: number[] }).scales);
    expect(Math.min(...scales)).toBeLessThan(0.935);
    expect(scales.at(-1)).toBe(1);
  });
});
