import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { StyleChange } from '@pixelagent/shared';
import { patchCssRulesBySelector, patchGlobalCssFile } from './global-css-patcher.js';

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'pixelagent-gcss-'));
  await mkdir(join(dir, 'src'), { recursive: true });
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const cssPath = () => join(dir, 'src/index.css');
const writeCss = (content: string) => writeFile(cssPath(), content, 'utf-8');
const readCss = () => readFile(cssPath(), 'utf-8');
const change = (property: string, oldValue: string, newValue: string): StyleChange => ({
  property,
  oldValue,
  newValue,
});

describe('patchGlobalCssFile — media', () => {
  const css =
    '.grid {\n  gap: 16px;\n}\n\n@media (max-width:600px) {\n  .other {\n    gap: 1px;\n  }\n}\n\n@media (min-width:900px) {\n  .grid {\n    gap: 32px;\n  }\n}\n';

  it('patches the rule inside the named @media block and leaves the base rule', async () => {
    await writeCss(css);

    const res = await patchGlobalCssFile(dir, 'div.grid', [change('gap', '32px', '48px')], {
      state: 'normal',
      targetScope: 'all-instances',
      media: '(min-width: 900px)',
    });

    expect(res?.linesChanged).toEqual([13]);
    expect(await readCss()).toBe(css.replace('gap: 32px', 'gap: 48px'));
  });

  it('adds an @media rule after the base rule when the class has none for that condition', async () => {
    await writeCss(css);

    const res = await patchGlobalCssFile(dir, 'div.grid', [change('gap', '16px', '8px')], {
      state: 'hover',
      targetScope: 'all-instances',
      media: '(max-width: 600px)',
    });

    expect(res?.warnings).toEqual([]);
    expect(await readCss()).toBe(
      css.replace(
        '.grid {\n  gap: 16px;\n}\n',
        '.grid {\n  gap: 16px;\n}\n\n@media (max-width: 600px) {\n  .grid:hover {\n    gap: 8px;\n  }\n}\n'
      )
    );
  });
});

describe('patchGlobalCssFile — container', () => {
  const css =
    '.bento {\n  container-type: inline-size;\n\n  & .wide {\n    color: red;\n  }\n\n  @container (min-width: 560px) {\n    & .wide {\n      grid-column: span 2;\n    }\n  }\n\n  @container (min-width: 1000px) {\n    & .wide {\n      grid-column: span 3;\n    }\n  }\n}\n';
  const ctx = { state: 'normal', targetScope: 'this-instance', container: '(min-width: 1000px)' } as const;

  it('patches the span inside the named @container block and leaves the narrower ones', async () => {
    await writeCss(css);

    const res = await patchGlobalCssFile(dir, 'div.wide', [change('grid-column', 'span 3', 'span 4')], ctx);

    expect(res?.linesChanged).toEqual([16]);
    expect(await readCss()).toBe(css.replace('span 3', 'span 4'));
  });

  it('adds an @container rule when the class has none for that condition', async () => {
    const bare = css.replace('    & .wide {\n      grid-column: span 3;\n    }\n', '    & .other {\n      gap: 0;\n    }\n');
    await writeCss(bare);

    await patchGlobalCssFile(dir, 'div.wide', [change('grid-column', 'span 2', 'span 4')], ctx);

    expect(await readCss()).toBe(
      bare.replace(
        '  & .wide {\n    color: red;\n  }\n',
        '  & .wide {\n    color: red;\n  }\n\n@container (min-width: 1000px) {\n  .wide {\n    grid-column: span 4;\n  }\n}\n'
      )
    );
  });
});

describe('patchGlobalCssFile — pseudo-state', () => {
  it('creates a :hover rule without touching the resting rule', async () => {
    await writeCss('.btn {\n  color: black;\n  background-color: white;\n}\n');

    const res = await patchGlobalCssFile(
      dir,
      'button.btn',
      [change('background-color', 'white', 'red')],
      { state: 'hover', targetScope: 'all-instances' }
    );

    expect(res?.linesChanged.length).toBeGreaterThan(0);
    const css = await readCss();
    // Base/normal rule must be left intact — this is the bug being guarded.
    expect(css).toMatch(/\.btn\s*\{[^}]*background-color:\s*white/);
    // A dedicated :hover rule should be created for the hover edit.
    expect(css).toMatch(/\.btn:hover\s*\{[^}]*background-color:\s*red/);
  });

  it('patches an existing :hover rule in place rather than creating a duplicate', async () => {
    await writeCss('.btn {\n  color: black;\n}\n\n.btn:hover {\n  color: blue;\n}\n');

    await patchGlobalCssFile(dir, 'button.btn', [change('color', 'blue', 'green')], {
      state: 'hover',
      targetScope: 'all-instances',
    });

    const css = await readCss();
    expect(css).toMatch(/\.btn\s*\{[^}]*color:\s*black/);
    expect(css).toMatch(/\.btn:hover\s*\{[^}]*color:\s*green/);
    expect(css).not.toMatch(/color:\s*blue/);
  });

  it('patches the resting rule for the normal state', async () => {
    await writeCss('.btn {\n  color: black;\n}\n');

    await patchGlobalCssFile(dir, 'button.btn', [change('color', 'black', 'red')], {
      state: 'normal',
      targetScope: 'all-instances',
    });

    const css = await readCss();
    expect(css).toMatch(/\.btn\s*\{[^}]*color:\s*red/);
    expect(css).not.toMatch(/:hover/);
  });
});

describe('patchGlobalCssFile — several classes', () => {
  it('patches the rule of an earlier class when the last class has no rule of its own', async () => {
    const css = '.logo {\n  height: 6em;\n}\n\n.logo.react:hover {\n  filter: none;\n}\n';
    await writeCss(css);

    const res = await patchGlobalCssFile(dir, 'a:nth-of-type(2) > img.logo.react', [
      change('height', '6em', '8em'),
    ]);

    expect(res?.warnings).toEqual([]);
    expect(await readCss()).toBe(css.replace('height: 6em', 'height: 8em'));
  });
});

describe('patchGlobalCssFile — stylesheet lookup', () => {
  const css = '.headline {\n  color: black;\n}\n';
  const add = async (rel: string, content: string) => {
    await mkdir(dirname(join(dir, rel)), { recursive: true });
    await writeFile(join(dir, rel), content, 'utf-8');
  };
  const recolor = [change('color', 'black', 'red')];

  it('finds a component stylesheet at any depth and never the built copy', async () => {
    const rel = 'src/features/checkout/ui/sections/hero/Hero.css';
    await add('build/assets/index.css', css);
    await add(rel, css);

    const res = await patchGlobalCssFile(dir, 'h1.headline', recolor);

    expect(res?.patchedFile).toBe(rel);
    expect(await readFile(join(dir, rel), 'utf-8')).toBe(css.replace('black', 'red'));
  });

  it('prefers the stylesheet the component imports when two define the class', async () => {
    await writeCss(css);
    await add('src/Card.css', css);
    await add('src/Hero.css', css);
    await add('src/Hero.tsx', "import './Hero.css';\n");

    const res = await patchGlobalCssFile(dir, 'h1.headline', recolor, undefined, 'src/Hero.tsx');

    expect(res?.patchedFile).toBe('src/Hero.css');
  });
});

describe('patchCssRulesBySelector', () => {
  it('picks the stylesheet that defines the variable when several have the rule', async () => {
    await writeCss(':root {\n  --ink: #111;\n}\n');
    await writeFile(join(dir, 'src/tokens.css'), ':root {\n  --brand: red;\n}\n', 'utf-8');

    const res = await patchCssRulesBySelector(dir, [
      { ...change('--brand', 'red', 'blue'), ruleSelector: ':root' },
    ]);

    expect(res.patchedFile).toBe('src/tokens.css');
  });

  it('rewrites a variable in the rule that defines it', async () => {
    await writeCss(':root {\n  --gap: 8px;\n}\n\n[data-theme=dark] {\n  --gap: 4px;\n}\n');

    const res = await patchCssRulesBySelector(dir, [
      { ...change('--gap', '4px', '6px'), ruleSelector: '[data-theme="dark"]' },
    ]);

    expect(res.linesChanged).toEqual([6]);
    expect(await readCss()).toBe(
      ':root {\n  --gap: 8px;\n}\n\n[data-theme=dark] {\n  --gap: 6px;\n}\n'
    );
  });

  it('keeps a variable edit at one width inside that width, after the rule for every width', async () => {
    const wide = '@media (min-width: 900px)';
    const gap = (value: string) => ({ ...change('--gap', '8px', value), ruleSelector: ':root' });
    await writeCss(':root {\n  --gap: 8px;\n}\n');

    await patchCssRulesBySelector(dir, [gap('20px')], null, wide);
    await patchCssRulesBySelector(dir, [gap('24px')], null, wide);
    await patchCssRulesBySelector(dir, [gap('10px')]);

    expect(await readCss()).toBe(
      `:root {\n  --gap: 10px;\n}\n\n${wide} {\n  :root {\n    --gap: 24px;\n  }\n}\n`
    );
  });

  it('adds a new variable to the rule it names', async () => {
    await writeCss(':root {\n  --ink: #111;\n}\n');

    const res = await patchCssRulesBySelector(dir, [
      { ...change('--brand', '', '#c2410c'), ruleSelector: ':root' },
    ]);

    expect(res.unwritten).toEqual([]);
    expect(await readCss()).toBe(':root {\n  --ink: #111;\n  --brand: #c2410c;\n}\n');
  });

  it('creates the variant rule after the base rule when it does not exist yet', async () => {
    await writeCss('.btn {\n  color: black;\n}\n\n.card {\n  color: black;\n}\n');

    await patchCssRulesBySelector(dir, [
      { ...change('color', 'black', 'white'), ruleSelector: 'html[data-theme="dark"] .btn:hover' },
    ]);

    expect(await readCss()).toBe(
      '.btn {\n  color: black;\n}\n\nhtml[data-theme="dark"] .btn:hover {\n  color: white;\n}\n\n.card {\n  color: black;\n}\n'
    );
  });

  it('keeps a theme edit at one width inside that width, and one for every width out of it', async () => {
    const dark = 'html[data-theme="dark"] .btn';
    const wide = '@media (min-width: 900px)';
    const size = (value: string) => ({ ...change('font-size', '16px', value), ruleSelector: dark });
    await writeCss('.btn {\n  color: black;\n}\n');

    await patchCssRulesBySelector(dir, [size('20px'), { ...size('1px'), property: 'gap' }], null, wide);
    const atWidth = `${wide} {\n  ${dark} {\n    font-size: 20px;\n    gap: 1px;\n  }\n}`;
    expect(await readCss()).toBe(`.btn {\n  color: black;\n}\n\n${atWidth}\n`);

    await patchCssRulesBySelector(dir, [size('18px')]);
    const css = await readCss();
    expect(css.indexOf(`${dark} {\n  font-size: 18px;`)).toBeLessThan(css.indexOf(wide));
    expect(css).toContain('font-size: 20px;');
  });

  it('puts a width of a theme after its rule for every width, which would win otherwise', async () => {
    const dark = 'html.dark .btn';
    await writeCss(`.btn {\n  color: black;\n}\n\n${dark} {\n  color: white;\n}\n`);

    await patchCssRulesBySelector(
      dir,
      [{ ...change('color', 'white', 'red'), ruleSelector: dark }],
      null,
      '@media (min-width: 900px)'
    );

    expect(await readCss()).toBe(
      `.btn {\n  color: black;\n}\n\n${dark} {\n  color: white;\n}\n\n@media (min-width: 900px) {\n  ${dark} {\n    color: red;\n  }\n}\n`
    );
  });

  it('adds a longhand to a grouped hover rule that sets the shorthand', async () => {
    await writeCss(
      '.peek {\n  transition: opacity 0.3s;\n}\n\n.link:hover .peek,\n.link:focus-visible .peek {\n  transition: opacity 0.3s 0.15s;\n}\n'
    );

    await patchCssRulesBySelector(dir, [
      {
        ...change('transition-duration', '0.3s', '500ms'),
        ruleSelector: '.link:hover .peek, .link:focus-visible .peek',
      },
    ]);

    expect(await readCss()).toBe(
      '.peek {\n  transition: opacity 0.3s;\n}\n\n.link:hover .peek,\n.link:focus-visible .peek {\n  transition: opacity 0.3s 0.15s;\n  transition-duration: 500ms;\n}\n'
    );
  });
});
