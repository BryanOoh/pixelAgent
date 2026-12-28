import type { ApplyPayload, ElementState } from '@pixelagent/shared';

export type PatchContext = Pick<ApplyPayload, 'state' | 'targetScope' | 'media' | 'container'>;

/** The conditional rule an edit belongs to, as a stylesheet opens it: `@media (min-width: 900px)`. */
export function atRule(ctx: PatchContext): string | undefined {
  if (ctx.container) return `@container ${ctx.container}`;
  return ctx.media ? `@media ${ctx.media}` : undefined;
}

const STATE_VARIANT: Partial<Record<ElementState, string>> = {
  hover: 'hover',
  focus: 'focus',
  active: 'active',
  disabled: 'disabled',
};

const BREAKPOINT_PX: Record<number, string> = { 640: 'sm', 768: 'md', 1024: 'lg', 1280: 'xl', 1536: '2xl' };

/** Tailwind's name for a min-width `@media` condition, in the v3 (`min-width: 768px`) or v4 (`width >= 48rem`) spelling. */
// Note: default screens only; read the project's Tailwind config if it defines its own.
export function tailwindBreakpoint(media: string): string | null {
  const m = media.match(/^\((?:min-width:|width >=)\s*([\d.]+)(px|rem)\)$/);
  return m ? (BREAKPOINT_PX[Number(m[1]) * (m[2] === 'rem' ? 16 : 1)] ?? null) : null;
}

/** The variants a utility for this edit carries: the breakpoint of its `@media`, then the state. */
export function expectedVariantPrefix(ctx: PatchContext): string {
  const breakpoint = ctx.media ? tailwindBreakpoint(ctx.media) : null;
  const variant = STATE_VARIANT[ctx.state];
  return `${breakpoint ? `${breakpoint}:` : ''}${variant ? `${variant}:` : ''}`;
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
