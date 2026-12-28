import { describe, expect, it } from 'vitest';
import {
  cssRuleKey,
  expectedVariantPrefix,
  prefixTailwindUtility,
  tailwindClassMatchesContext,
} from './patch-context.js';

describe('patch-context', () => {
  it('prefixes tailwind utilities with the state only, never a breakpoint', () => {
    const hover = { state: 'hover' as const, targetScope: 'all-instances' as const };
    expect(prefixTailwindUtility('p-4', hover)).toBe('hover:p-4');
    expect(expectedVariantPrefix(hover)).toBe('hover:');
    expect(tailwindClassMatchesContext('hover:p-4', hover)).toBe(true);
    expect(tailwindClassMatchesContext('md:hover:p-4', hover)).toBe(false);
    expect(tailwindClassMatchesContext('p-4', hover)).toBe(false);

    const normal = { state: 'normal' as const, targetScope: 'all-instances' as const };
    expect(prefixTailwindUtility('p-4', normal)).toBe('p-4');
    expect(tailwindClassMatchesContext('p-4', normal)).toBe(true);
    expect(tailwindClassMatchesContext('md:p-4', normal)).toBe(false);
  });

  it('builds css rule keys for pseudo states', () => {
    expect(cssRuleKey('btn', { state: 'hover', targetScope: 'all-instances' })).toBe('btn:hover');
    expect(cssRuleKey('btn', { state: 'normal', targetScope: 'this-instance' })).toBe('btn');
  });
});
