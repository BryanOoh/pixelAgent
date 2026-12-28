import type { TextEditKind } from '@pixelagent/shared';
import { isMotionProperty } from './motion.js';
import { hasPositiveBorderWidth } from './propertyControls.js';

export type EditSectionId =
  | 'targeting'
  | 'content'
  | 'typography'
  | 'layout'
  | 'fill'
  | 'border'
  | 'motion'
  | 'variables'
  | 'transform';

const TYPOGRAPHY_TAGS = new Set([
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'p',
  'span',
  'a',
  'label',
  'li',
  'td',
  'th',
  'strong',
  'em',
  'small',
  'blockquote',
  'cite',
  'figcaption',
]);

const CONTROL_TAGS = new Set(['button', 'input', 'select', 'textarea']);

const MEDIA_TAGS = new Set(['img', 'video', 'canvas', 'svg', 'picture']);

const CONTAINER_TAGS = new Set([
  'div',
  'section',
  'article',
  'main',
  'aside',
  'header',
  'footer',
  'nav',
  'ul',
  'ol',
  'form',
  'figure',
  'details',
  'summary',
  'fieldset',
]);

function hasVisibleFill(backgroundColor: string | undefined): boolean {
  const bg = (backgroundColor ?? '').trim().toLowerCase();
  if (!bg) return false;
  if (bg === 'transparent') return false;
  if (bg === 'rgba(0, 0, 0, 0)') return false;
  return true;
}

function hasVisibleBorder(values: Record<string, string>): boolean {
  const style = (values['border-style'] ?? '').trim().toLowerCase();
  if (style && style !== 'none') return true;
  return hasPositiveBorderWidth(values['border-width'] ?? '');
}

/**
 * Pick at most two sections to expand when an element is selected.
 * Targeting stays collapsed by default — it is meta, not visual styling.
 */
export function getDefaultOpenSectionsForTag(
  tagName: string,
  textKind: TextEditKind,
  values: Record<string, string>
): Set<EditSectionId> {
  const tag = tagName.toLowerCase();
  const open = new Set<EditSectionId>();

  const add = (id: EditSectionId) => {
    if (open.size < 2) open.add(id);
  };

  if (textKind !== 'none') {
    add('content');
    add('typography');
    return open;
  }

  if (TYPOGRAPHY_TAGS.has(tag)) {
    add('typography');
    return open;
  }

  if (CONTROL_TAGS.has(tag)) {
    add('layout');
    add('typography');
    return open;
  }

  if (MEDIA_TAGS.has(tag)) {
    add('layout');
    return open;
  }

  if (CONTAINER_TAGS.has(tag)) {
    add('layout');
    if (hasVisibleBorder(values)) add('border');
    else if (hasVisibleFill(values['background-color'])) add('fill');
    return open;
  }

  if (tag === 'hr') {
    add('border');
    return open;
  }

  add('layout');
  return open;
}

export function getDefaultOpenSections(
  element: Element,
  textKind: TextEditKind,
  values: Record<string, string>
): Set<EditSectionId> {
  const open = getDefaultOpenSectionsForTag(element.tagName, textKind, values);
  // Inside a heading the first thing people adjust is type, not copy. Match by
  // ancestor too: headings often wrap their text in spans.
  if (open.has('typography') && element.closest('h1,h2,h3,h4,h5,h6')) {
    return new Set<EditSectionId>(['typography', ...open]);
  }
  return open;
}

const TYPOGRAPHY_PROPERTIES = new Set([
  'font-family',
  'font-weight',
  'font-style',
  'font-size',
  'line-height',
  'letter-spacing',
  'text-decoration',
  'text-align',
  'color',
]);

/** Section whose controls edit `property`, as recorded in a pending change. */
export function sectionForProperty(property: string): EditSectionId {
  // Text edits are recorded under their TextEditKind, not a CSS property.
  if (property === 'textContent' || property === 'value') return 'content';
  if (TYPOGRAPHY_PROPERTIES.has(property)) return 'typography';
  if (isMotionProperty(property)) return 'motion';
  if (property.startsWith('border')) return 'border';
  if (property === 'background-color' || property === 'opacity') return 'fill';
  return 'layout';
}
