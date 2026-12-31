/** @vitest-environment jsdom */
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  applyTailwindStatePreview,
  captureTextSnapshot,
  changesByScope,
  clearTailwindStatePreview,
  getPreviewTargets,
  PA_PREVIEW_CLASSES_ATTR,
  PA_PREVIEW_DISABLED_CLASS,
  restoreTextSnapshot,
  PA_PIN_ATTR,
  pinState,
  pinnedRuleSelector,
  readElementVariables,
  readRootVariables,
  readRootVariants,
  setRootVariant,
  variantRuleSelector,
} from './edit-preview.js';
import { readStateRuleDeclarations } from './dom.js';

describe('getPreviewTargets', () => {
  it('returns only the selected element for this-instance', () => {
    const el = document.createElement('button');
    el.className = 'alpha';
    document.body.appendChild(el);

    const other = document.createElement('button');
    other.className = 'alpha';
    document.body.appendChild(other);

    const targets = getPreviewTargets(el, 'this-instance');
    expect(targets).toEqual([el]);

    el.remove();
    other.remove();
  });

  it('returns all matching elements for all-instances', () => {
    const a = document.createElement('span');
    a.className = 'beta';
    const b = document.createElement('span');
    b.className = 'beta';
    document.body.append(a, b);

    const targets = getPreviewTargets(a, 'all-instances');
    expect(targets).toHaveLength(2);

    a.remove();
    b.remove();
  });
});

describe('applyTailwindStatePreview', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('is a no-op for the normal state', () => {
    const el = document.createElement('div');
    el.className = 'hover:opacity-50';
    document.body.appendChild(el);

    applyTailwindStatePreview([el], 'normal');

    expect(el.classList.contains('opacity-50')).toBe(false);
    expect(el.getAttribute(PA_PREVIEW_CLASSES_ATTR)).toBeNull();
  });

  it('strips the hover: variant prefix so the base utility renders', () => {
    const el = document.createElement('div');
    el.className = 'hover:opacity-50 hover:bg-red';
    document.body.appendChild(el);

    applyTailwindStatePreview([el], 'hover');

    expect(el.classList.contains('opacity-50')).toBe(true);
    expect(el.classList.contains('bg-red')).toBe(true);
    expect(el.getAttribute(PA_PREVIEW_CLASSES_ATTR)).toBe('opacity-50 bg-red');
  });

  it('does not re-add a base utility that is already present', () => {
    const el = document.createElement('div');
    el.className = 'opacity-50 hover:opacity-50';
    document.body.appendChild(el);

    applyTailwindStatePreview([el], 'hover');

    // opacity-50 was already on the element, so nothing should be tracked.
    expect(el.getAttribute(PA_PREVIEW_CLASSES_ATTR)).toBeNull();
    expect(el.className).toBe('opacity-50 hover:opacity-50');
  });

  it('focuses the element for the focus state', () => {
    const btn = document.createElement('button');
    document.body.appendChild(btn);

    applyTailwindStatePreview([btn], 'focus');

    expect(document.activeElement).toBe(btn);
  });

  it('disables form controls for the disabled state', () => {
    const btn = document.createElement('button');
    document.body.appendChild(btn);

    applyTailwindStatePreview([btn], 'disabled');

    expect(btn.disabled).toBe(true);
  });

  it('uses aria-disabled + a marker class for non-form elements', () => {
    const el = document.createElement('div');
    document.body.appendChild(el);

    applyTailwindStatePreview([el], 'disabled');

    expect(el.getAttribute('aria-disabled')).toBe('true');
    expect(el.classList.contains(PA_PREVIEW_DISABLED_CLASS)).toBe(true);
  });

  it('re-applying a new state clears the previous one first', () => {
    const el = document.createElement('div');
    el.className = 'hover:opacity-50';
    document.body.appendChild(el);

    applyTailwindStatePreview([el], 'hover');
    expect(el.classList.contains('opacity-50')).toBe(true);

    applyTailwindStatePreview([el], 'disabled');
    expect(el.classList.contains('opacity-50')).toBe(false);
    expect(el.getAttribute(PA_PREVIEW_CLASSES_ATTR)).toBeNull();
    expect(el.getAttribute('aria-disabled')).toBe('true');
  });
});

describe('clearTailwindStatePreview', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('removes injected variant classes and restores the original className', () => {
    const el = document.createElement('div');
    el.className = 'hover:opacity-50';
    document.body.appendChild(el);

    applyTailwindStatePreview([el], 'hover');
    clearTailwindStatePreview([el]);

    expect(el.classList.contains('opacity-50')).toBe(false);
    expect(el.getAttribute(PA_PREVIEW_CLASSES_ATTR)).toBeNull();
    expect(el.className).toBe('hover:opacity-50');
  });

  it('re-enables a disabled form control and clears disabled markers', () => {
    const btn = document.createElement('button');
    const div = document.createElement('div');
    document.body.append(btn, div);

    applyTailwindStatePreview([btn, div], 'disabled');
    clearTailwindStatePreview([btn, div]);

    expect(btn.disabled).toBe(false);
    expect(div.getAttribute('aria-disabled')).toBeNull();
    expect(div.classList.contains(PA_PREVIEW_DISABLED_CLASS)).toBe(false);
  });

  it('takes focus back off an element the focus preview focused, and only that one', () => {
    const previewed = document.createElement('button');
    const own = document.createElement('button');
    document.body.append(previewed, own);

    applyTailwindStatePreview([previewed], 'focus');
    clearTailwindStatePreview([previewed]);
    expect(document.activeElement).not.toBe(previewed);

    own.focus();
    clearTailwindStatePreview([own]);
    expect(document.activeElement).toBe(own);
  });
});

describe('readStateRuleDeclarations', () => {
  afterEach(() => {
    document.head.innerHTML = '';
    document.body.innerHTML = '';
  });

  it('returns declarations from a matching :hover rule', () => {
    const style = document.createElement('style');
    style.textContent = '.btn:hover { opacity: 0.5; color: rgb(1, 2, 3); }';
    document.head.appendChild(style);

    const el = document.createElement('button');
    el.className = 'btn';
    document.body.appendChild(el);

    const decls = readStateRuleDeclarations(el, 'hover');
    expect(decls.opacity).toBe('0.5');
    expect(decls.color).toBe('rgb(1, 2, 3)');
  });

  it('ignores rules for a different pseudo-state', () => {
    const style = document.createElement('style');
    style.textContent = '.btn:focus { outline: 2px solid red; }';
    document.head.appendChild(style);

    const el = document.createElement('button');
    el.className = 'btn';
    document.body.appendChild(el);

    expect(readStateRuleDeclarations(el, 'hover')).toEqual({});
    expect(readStateRuleDeclarations(el, 'focus').outline).toContain('2px');
  });

  it('returns nothing when the element does not match the rule base selector', () => {
    const style = document.createElement('style');
    style.textContent = '.other:hover { opacity: 0.5; }';
    document.head.appendChild(style);

    const el = document.createElement('button');
    el.className = 'btn';
    document.body.appendChild(el);

    expect(readStateRuleDeclarations(el, 'hover')).toEqual({});
  });
});

describe('restoreTextSnapshot', () => {
  it('keeps child elements when the text was never edited', () => {
    const card = document.createElement('div');
    card.innerHTML = '<strong>Title</strong><span>Body</span>';

    restoreTextSnapshot(captureTextSnapshot(card, 'textContent'));

    expect(card.querySelector('strong')?.textContent).toBe('Title');
  });
});

describe('changesByScope', () => {
  const color = { property: 'color', oldValue: 'red', newValue: 'blue' };
  const span = { property: 'grid-column', oldValue: 'auto', newValue: 'span 2' };

  it('sends an item\'s grid placement for this instance even when the rest goes to all', () => {
    expect(changesByScope([color, span], 'all-instances')).toEqual([
      { scope: 'all-instances', changes: [color] },
      { scope: 'this-instance', changes: [span] },
    ]);
    expect(changesByScope([span], 'all-instances')).toEqual([
      { scope: 'this-instance', changes: [span] },
    ]);
    expect(changesByScope([color, span], 'this-instance')).toEqual([
      { scope: 'this-instance', changes: [color, span] },
    ]);
  });
});

describe('pinState', () => {
  afterEach(() => {
    document.head.innerHTML = '';
    document.body.innerHTML = '';
  });

  it('holds a hover state so what it reveals stays visible, and releases it', () => {
    const style = document.createElement('style');
    style.textContent =
      '.thumb { opacity: 0; pointer-events: none; } .link:hover .thumb { opacity: 1; }';
    document.head.appendChild(style);
    document.body.innerHTML = '<a class="link"><span class="label"></span><img class="thumb"></a>';
    const thumb = document.querySelector('.thumb')!;

    const unpin = pinState(document.querySelector('.label')!, 'hover');
    expect(getComputedStyle(thumb).opacity).toBe('1');
    expect(getComputedStyle(thumb).pointerEvents).toBe('auto');
    expect(pinnedRuleSelector(thumb, 'hover', 'opacity')).toBe('.link:hover .thumb');
    expect(pinnedRuleSelector(thumb, 'hover', 'color')).toBeNull();

    unpin();
    expect(getComputedStyle(thumb).opacity).toBe('0');
    expect(document.querySelector(`[${PA_PIN_ATTR}]`)).toBeNull();
  });
});

describe('readElementVariables', () => {
  afterEach(() => {
    document.head.innerHTML = '';
    document.body.innerHTML = '';
    document.documentElement.removeAttribute('style');
  });

  it('lists the variables an element uses with the rule that defines each', () => {
    const style = document.createElement('style');
    style.textContent =
      ':root { --gap: 8px; --unused: 1px; --tw-ring: 1px; } .card { padding: var(--gap); rotate: var(--angle); outline-width: var(--tw-ring); }';
    document.head.appendChild(style);
    document.documentElement.style.setProperty('--angle', '35deg');
    document.body.innerHTML = '<div class="card"></div>';

    expect(readElementVariables(document.querySelector('.card')!)).toEqual([
      { name: '--gap', value: '8px', owner: document.documentElement, ruleSelector: ':root' },
      { name: '--angle', value: '35deg', owner: document.documentElement, ruleSelector: null },
    ]);
  });

  it('reads the value in effect at the current width', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(min-width: 900px)' }));
    document.head.innerHTML =
      '<style>:root { --gap: 8px; } @media (min-width: 900px) { :root { --gap: 20px; } }' +
      '@media (min-width: 1200px) { :root { --gap: 32px; } } .card { padding: var(--gap); }</style>';
    document.body.innerHTML = '<div class="card"></div>';

    expect(readElementVariables(document.querySelector('.card')!)[0].value).toBe('20px');
    vi.unstubAllGlobals();
  });
});

describe('readRootVariables', () => {
  afterEach(() => {
    document.head.innerHTML = '';
    document.documentElement.removeAttribute('class');
    document.documentElement.removeAttribute('style');
  });

  it('finds the rule in effect on the root for each token, and skips ones Apply cannot write', () => {
    const style = document.createElement('style');
    style.textContent =
      ':root { --ink: #111; --paper: #fff; } .dark { --ink: #eee; } @layer theme { :root { --brand: red; } }';
    document.head.appendChild(style);
    document.documentElement.className = 'dark';
    document.documentElement.style.setProperty('--scripted', 'blue');

    expect(readRootVariables(['--ink', '--paper', '--brand', '--scripted', '--missing'])).toEqual([
      { name: '--ink', value: '#eee', owner: document.documentElement, ruleSelector: '.dark' },
      { name: '--paper', value: '#fff', owner: document.documentElement, ruleSelector: ':root' },
    ]);
  });
});

describe('readRootVariants', () => {
  afterEach(() => {
    document.head.innerHTML = '';
    document.documentElement.removeAttribute('data-kit');
  });

  it('finds root attribute switches and their values in the stylesheets', () => {
    const style = document.createElement('style');
    style.textContent =
      'html[data-theme="dark"] .btn { color: white; } :root[data-theme="light"] .btn { color: black; }' +
      ' [data-kit="calm"] p { margin: 0; } .tab[data-open="true"] { color: red; }';
    document.head.appendChild(style);
    document.documentElement.setAttribute('data-kit', 'calm');

    expect(readRootVariants()).toEqual([
      { attr: 'data-theme', values: ['dark', 'light'], current: null },
      { attr: 'data-kit', values: ['calm'], current: 'calm' },
    ]);
    expect(variantRuleSelector('button.btn', 'hover', { attr: 'data-theme', value: 'dark' })).toBe(
      'html[data-theme="dark"] .btn:hover'
    );
  });

  it('finds a class theme switch and flips it without touching other root classes', () => {
    const style = document.createElement('style');
    style.textContent =
      '.dark { --card: black; } .dark\\:p-2:where(.dark, .dark *) { padding: 8px; } .darker { color: red; }';
    document.head.appendChild(style);
    const root = document.documentElement;
    root.className = 'font-sans';

    const [theme] = readRootVariants();
    expect(theme).toEqual({ attr: 'class', values: ['dark'], current: null, others: [] });

    setRootVariant(theme, 'dark');
    expect(root.className).toBe('font-sans dark');
    const [dark] = readRootVariants();
    expect(dark.current).toBe('dark');
    setRootVariant(dark, null);
    expect(root.className).toBe('font-sans');

    style.textContent += ' html.band-wood p, html.room-open p { margin: 0; }';
    root.className = 'band-wood room-open dark';
    const [among] = readRootVariants();
    expect(among.current).toBe('dark');
    setRootVariant(among, null);
    expect(root.className).toBe('band-wood room-open');

    expect(variantRuleSelector('button.btn', 'normal', { attr: 'class', value: 'dark' })).toBe(
      'html.dark .btn'
    );
    root.removeAttribute('class');
  });
});
