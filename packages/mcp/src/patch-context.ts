import type { ApplyPayload, ElementState } from '@pixelagent/shared';

export type PatchContext = Pick<ApplyPayload, 'state' | 'targetScope'>;

const STATE_VARIANT: Partial<Record<ElementState, string>> = {
  hover: 'hover',
  focus: 'focus',
  active: 'active',
  disabled: 'disabled',
};

/** State variant only: the payload names no breakpoint, so the base utility is the one to change. */
export function expectedVariantPrefix(ctx: PatchContext): string {
  const variant = STATE_VARIANT[ctx.state];
  return variant ? `${variant}:` : '';
}

export function prefixTailwindUtility(className: string, ctx: PatchContext): string {
  return `${expectedVariantPrefix(ctx)}${className}`;
}

const BREAKPOINT_PREFIXES = ['md:', 'max-md:', 'sm:', 'lg:', 'xl:', '2xl:'] as const;

const VARIANT_PREFIXES = ['hover:', 'focus:', 'active:', 'disabled:', ...BREAKPOINT_PREFIXES] as const;

export function stripTailwindVariants(className: string): string {
  let cls = className;
  let changed = true;
  while (changed) {
    changed = false;
    for (const prefix of VARIANT_PREFIXES) {
      if (cls.startsWith(prefix)) {
        cls = cls.slice(prefix.length);
        changed = true;
        break;
      }
    }
  }
  return cls;
}

/** True when the class carries exactly the context's variants: `p-4` for normal, `hover:p-4` for hover. */
export function tailwindClassMatchesContext(className: string, ctx: PatchContext): boolean {
  const variants = className.slice(0, className.length - stripTailwindVariants(className).length);
  return variants === expectedVariantPrefix(ctx);
}

/** The class without its leading breakpoint variants: `md:hover:p-4` becomes `hover:p-4`. */
export function stripBreakpoints(className: string): string {
  const prefix = BREAKPOINT_PREFIXES.find((p) => className.startsWith(p));
  return prefix ? stripBreakpoints(className.slice(prefix.length)) : className;
}

/** CSS rule key inside a stylesheet (class + optional pseudo). */
export function cssRuleKey(className: string, ctx: PatchContext): string {
  const pseudo =
    ctx.state === 'hover'
      ? ':hover'
      : ctx.state === 'focus'
        ? ':focus'
        : ctx.state === 'active'
          ? ':active'
          : ctx.state === 'disabled'
            ? ':disabled'
            : '';
  return `${className}${pseudo}`;
}
