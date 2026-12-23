import { describe, expect, it } from 'vitest';
import { parseLengthTokens } from './tokens';

describe('parseLengthTokens', () => {
  it('reads space and radius tokens by name prefix, resolved to px', () => {
    const tokens = parseLengthTokens(
      {
        '--space-md': '12px',
        '--spacing-4': '1rem',
        '--radius-sm': '8px',
        '--rounded-full': '9999px',
        '--space-fluid': 'clamp(8px, 2vw, 16px)',
        '--color-ink': '#19191b',
        '--text-body': '16px',
      },
      20
    );
    expect(tokens.space).toEqual([
      { name: 'Space md', varName: '--space-md', value: '12px' },
      { name: 'Spacing 4', varName: '--spacing-4', value: '20px' },
    ]);
    expect(tokens.radius).toEqual([
      { name: 'Radius sm', varName: '--radius-sm', value: '8px' },
      { name: 'Rounded full', varName: '--rounded-full', value: '9999px' },
    ]);
  });
});
