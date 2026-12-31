import { describe, expect, it } from 'vitest';
import {
  diffDeclarations,
  isMatchable,
  matchBlocks,
  parseBlocks,
  parseDeclarations,
  type MatchContext,
  type MatchRow,
} from './matchDesign.js';

const FIGMA_BLOCK = `/* Button / Primary */

.button-primary {
  display: flex;
  width: 320px;
  padding: 12px 24px;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
  border-radius: 0.5rem;
  border: 1px solid var(--border-strong, #1A1A1C);
  background: var(--surface-brand, #4F46E5);
  color: var(--text-on-brand, #FFF);
  font-family: Inter;
  font-size: 16px;
  font-weight: 600;
  line-height: 150%; /* 24px */
}`;

function context(overrides: Partial<MatchContext> = {}): MatchContext {
  return {
    current: {
      display: 'flex',
      width: '280px',
      padding: '12px 24px',
      gap: 'normal',
      'border-radius': '8.2px',
      'border-width': '0px',
      'border-style': 'none',
      'border-color': 'rgb(255, 255, 255)',
      'background-color': 'rgb(79, 70, 229)',
      color: 'rgb(255, 255, 255)',
      'font-family': '"inter", system-ui, sans-serif',
      'font-size': '16px',
      'font-weight': '400',
      'line-height': '24.3px',
    },
    fontSizePx: 16,
    rootFontSizePx: 16,
    parentIsFlexOrGrid: false,
    resolveVar: () => '',
    tokens: {},
    supports: () => true,
    ...overrides,
  };
}

function byProperty(rows: MatchRow[]): Record<string, MatchRow> {
  return Object.fromEntries(rows.map((row) => [row.property, row]));
}

describe('parseDeclarations', () => {
  it('reads a Figma-style block: comment, selector, trailing comments', () => {
    const declarations = parseDeclarations(FIGMA_BLOCK);
    expect(declarations).toHaveLength(14);
    expect(declarations).toContainEqual({ property: 'line-height', value: '150%' });
    expect(declarations).toContainEqual({
      property: 'border',
      value: '1px solid var(--border-strong, #1A1A1C)',
    });
  });

  it('reads bare declarations and keeps the last duplicate', () => {
    expect(parseDeclarations('color: red; COLOR: #000 !important')).toEqual([
      { property: 'color', value: '#000' },
    ]);
  });

  it('finds nothing in ordinary text', () => {
    expect(parseDeclarations('Please make the button bigger')).toEqual([]);
    expect(isMatchable('Note: see https://example.com')).toBe(false);
    expect(isMatchable('font-size: 14px')).toBe(true);
  });
});

describe('diffDeclarations', () => {
  it('classifies a Figma block against the live element', () => {
    const rows = byProperty(diffDeclarations(parseDeclarations(FIGMA_BLOCK), context()));

    expect(rows.display.status).toBe('matches');
    expect(rows.padding.status).toBe('matches');
    expect(rows['border-radius'].status).toBe('matches');
    expect(rows['background-color'].status).toBe('matches');
    expect(rows.color.status).toBe('matches');
    expect(rows['font-family'].status).toBe('matches');
    expect(rows['line-height'].status).toBe('matches');

    expect(rows.width).toMatchObject({ status: 'differs', pasted: '320px' });
    expect(rows.gap).toMatchObject({ status: 'differs', pasted: '8px' });
    expect(rows['border-width']).toMatchObject({ status: 'differs', pasted: '1px' });
    expect(rows['border-style']).toMatchObject({ status: 'differs', pasted: 'solid' });
    expect(rows['border-color']).toMatchObject({ status: 'differs', pasted: '#1a1a1c' });
    expect(rows['font-weight']).toMatchObject({ status: 'differs', pasted: '600' });

    expect(rows['align-items'].status).toBe('differs');
    expect(rows['flex-shrink'].status).toBe('skipped');
    expect(rows.border).toBeUndefined();
    expect(rows.background).toBeUndefined();
  });

  it('prefers a variable defined on the page over the fallback', () => {
    const rows = byProperty(
      diffDeclarations(
        parseDeclarations('color: var(--text-on-brand, #FFF); background: var(--missing);'),
        context({ resolveVar: (name) => (name === '--text-on-brand' ? ' #101012' : '') })
      )
    );
    expect(rows.color).toMatchObject({ status: 'differs', pasted: '#101012' });
    expect(rows.background.status).toBe('unsupported');
  });

  it('skips canvas position and fixed sizes inside flex or grid parents', () => {
    const css = 'position: absolute; left: 24px; top: 80px; width: 320px; height: 50%; box-sizing: border-box;';
    const rows = byProperty(
      diffDeclarations(parseDeclarations(css), context({ parentIsFlexOrGrid: true }))
    );
    for (const property of ['position', 'left', 'top', 'width', 'box-sizing']) {
      expect(rows[property].status).toBe('skipped');
    }
    expect(rows.height).toMatchObject({ status: 'differs', pasted: '50%' });
  });

  it('compares colours by value, including alpha', () => {
    const current = { color: 'rgb(26, 26, 28)', 'background-color': 'rgba(0, 0, 0, 0.5)' };
    const status = (css: string) =>
      diffDeclarations(parseDeclarations(css), context({ current }))[0].status;

    expect(status('color: #1A1A1C')).toBe('matches');
    expect(status('color: rgba(26,26,28,1)')).toBe('matches');
    expect(status('color: rgba(26, 26, 28, 0.5)')).toBe('differs');
    expect(status('background-color: #00000080')).toBe('matches');
    expect(status('background-color: #000')).toBe('differs');
  });

  it('converts rem and em, and treats differences under 0.5px as equal', () => {
    const current = { 'font-size': '14px', padding: '7px 14.4px', margin: '0px' };
    const rows = byProperty(
      diffDeclarations(
        parseDeclarations('font-size: 0.875rem; padding: 0.5em 1em; margin: 0.5px 0 0;'),
        context({ current, fontSizePx: 14 })
      )
    );
    expect(rows['font-size'].status).toBe('matches');
    expect(rows.padding.status).toBe('matches');
    expect(rows.margin).toMatchObject({ status: 'differs', pasted: '0.5px 0px 0px' });
  });

  it('normalises font-weight names and line-height units', () => {
    const current = { 'font-weight': '700', 'line-height': '21px', 'font-size': '14px' };
    const status = (css: string) => {
      const rows = byProperty(diffDeclarations(parseDeclarations(css), context({ current, fontSizePx: 14 })));
      return rows[css.split(':')[0]].status;
    };

    expect(status('font-weight: bold')).toBe('matches');
    expect(status('font-weight: normal')).toBe('differs');
    expect(status('line-height: 1.5')).toBe('matches');
    expect(status('line-height: 150%')).toBe('matches');
    expect(status('line-height: 24px')).toBe('differs');
    expect(status('line-height: 131.25%; font-size: 16px')).toBe('matches');
  });

  it('writes the font stack the family dropdown would write', () => {
    const [row] = diffDeclarations(
      parseDeclarations("font-family: 'Georgia'"),
      context()
    );
    expect(row).toMatchObject({
      status: 'differs',
      pasted: 'Georgia, "Times New Roman", Times, serif',
    });
  });

  it('marks values the browser rejects as unsupported', () => {
    const [row] = diffDeclarations(
      parseDeclarations('display: banana'),
      context({ supports: () => false })
    );
    expect(row.status).toBe('unsupported');
  });
});

describe('design tokens', () => {
  const tokens = {
    '--color-text': '#0a0a0a',
    '--color-surface': '#0A0A0A',
    '--space-2': '8px',
    '--space-5': '20px',
    '--radius-md': '8px',
    '--text-body': '16px',
    '--text-body--line-height': '16px',
  };

  it('writes the page token whose value equals the pasted one', () => {
    const rows = byProperty(
      diffDeclarations(
        parseDeclarations(
          'background: #0a0a0a; border-radius: 8px; padding: 8px 20px; gap: 12px; font-size: 1rem;'
        ),
        context({
          tokens,
          current: {
            'background-color': 'rgb(255, 255, 255)',
            'border-radius': '0px',
            padding: '0px',
            gap: 'normal',
            'font-size': '14px',
          },
        })
      )
    );
    expect(rows['background-color'].pasted).toBe('var(--color-surface)');
    expect(rows['border-radius'].pasted).toBe('var(--radius-md)');
    expect(rows.padding.pasted).toBe('var(--space-2) var(--space-5)');
    expect(rows.padding.note).toBe('Token for 8px 20px');
    expect(rows.gap.pasted).toBe('12px');
    expect(rows['font-size'].pasted).toBe('var(--text-body)');
  });
});

describe('properties beyond the panel controls', () => {
  it('compares letter-spacing, shadows and flex alignment', () => {
    const rows = byProperty(
      diffDeclarations(
        parseDeclarations(
          'letter-spacing: -0.02em; box-shadow: 0px 4px 8px rgba(0, 0, 0, 0.1); justify-content: flex-start; align-items: center; text-transform: uppercase;'
        ),
        context({
          current: {
            'letter-spacing': 'normal',
            'box-shadow': 'rgba(0, 0, 0, 0.1) 0px 4px 8px 0px',
            'justify-content': 'normal',
            'align-items': 'normal',
            'text-transform': 'uppercase',
          },
        })
      )
    );
    expect(rows['letter-spacing']).toMatchObject({ status: 'differs', pasted: '-0.32px' });
    expect(rows['box-shadow'].status).toBe('matches');
    expect(rows['justify-content'].status).toBe('matches');
    expect(rows['align-items']).toMatchObject({ status: 'differs', pasted: 'center' });
    expect(rows['text-transform'].status).toBe('matches');
  });
});

describe('several layers in one paste', () => {
  it('splits rule blocks and comment-headed layers', () => {
    expect(
      parseBlocks('.card { padding: 16px; }\n.card-title { font-size: 20px; color: #000; }')
    ).toEqual([
      { name: '.card', declarations: [{ property: 'padding', value: '16px' }] },
      {
        name: '.card-title',
        declarations: [
          { property: 'font-size', value: '20px' },
          { property: 'color', value: '#000' },
        ],
      },
    ]);

    const layers = parseBlocks(
      '/* Card */\n\n/* Auto layout */\npadding: 16px;\ncolor: #111;\n/* Inside auto layout */\nflex: none;\n\n/* Read docs */\n\ncolor: #000;\nfont-size: 14px; /* small */\nfont-weight: 600;'
    );
    expect(layers.map((layer) => layer.name)).toEqual(['Card', 'Read docs']);
    expect(layers[1].declarations.map((d) => d.property)).toEqual([
      'color',
      'font-size',
      'font-weight',
    ]);
  });

  it('pairs each layer with the element its name describes', () => {
    expect(
      matchBlocks(
        ['Card', 'Read docs', 'Icon / Arrow'],
        ['section.pricing-card', 'h3.cardTitle Pro plan', 'a.site-btn Read docs']
      )
    ).toEqual([0, 2, -1]);
    expect(matchBlocks(['Frame 12'], ['div.hero'])).toEqual([0]);
  });
});
