import { clamp } from './useScrub';

export interface Size {
  width: number;
  height: number;
}

/** A focal point as `object-position` / `background-position` percentages. */
export interface Focus {
  x: number;
  y: number;
}

export type FocusProperty = 'object-position' | 'background-position';

/** How much of a `cover`-fitted picture lies outside its box on each axis, in pixels. */
export function hiddenPixels(natural: Size, box: Size): Size {
  const scale = Math.max(box.width / natural.width, box.height / natural.height);
  return {
    width: natural.width * scale - box.width,
    height: natural.height * scale - box.height,
  };
}

function moveAxis(delta: number, hidden: number, percent: number): number {
  if (hidden < 0.5) return percent;
  return clamp(Math.round(percent - (delta / hidden) * 100), 0, 100);
}

/**
 * The focal point after the picture is dragged by (dx, dy) pixels inside its
 * box. An axis on which nothing is cropped keeps its value.
 */
export function focusAfterDrag(
  dx: number,
  dy: number,
  natural: Size,
  box: Size,
  position: Focus
): Focus {
  const hidden = hiddenPixels(natural, box);
  return {
    x: moveAxis(dx, hidden.width, position.x),
    y: moveAxis(dy, hidden.height, position.y),
  };
}

// ponytail: only "x% y%" is read; a px, keyword-offset or calc() position starts
// the drag from the centre. Convert through hiddenPixels if that shows up.
export function parseFocus(value: string): Focus {
  const match = /^(-?[\d.]+)% (-?[\d.]+)%$/.exec(value.trim());
  return match ? { x: Number(match[1]), y: Number(match[2]) } : { x: 50, y: 50 };
}

export function formatFocus(focus: Focus): string {
  return `${focus.x}% ${focus.y}%`;
}

/**
 * Which property positions the element's cropped picture, or null when it has
 * none: an img/video with `object-fit: cover`, or a single `background-image`
 * url with `background-size: cover`.
 */
export function readFocusTarget(
  element: Element
): { property: FocusProperty; backgroundUrl: string | null } | null {
  if (!(element instanceof HTMLElement)) return null;
  const style = getComputedStyle(element);
  if (element instanceof HTMLImageElement || element instanceof HTMLVideoElement) {
    return style.objectFit === 'cover' ? { property: 'object-position', backgroundUrl: null } : null;
  }
  const url = /^url\((["']?)(.+)\1\)$/.exec(style.backgroundImage)?.[2];
  if (!url || style.backgroundSize !== 'cover') return null;
  return { property: 'background-position', backgroundUrl: url };
}

/**
 * The box the picture is fitted to: the content box for object-fit, the
 * padding box for a background.
 * ponytail: assumes the default background-origin and no CSS transform on the
 * element; read background-origin and the transform scale if either matters.
 */
export function readFocusBox(element: HTMLElement, property: FocusProperty): Size {
  if (property === 'background-position') {
    return { width: element.clientWidth, height: element.clientHeight };
  }
  const style = getComputedStyle(element);
  const pad = (side: string) => parseFloat(style.getPropertyValue(`padding-${side}`)) || 0;
  return {
    width: element.clientWidth - pad('left') - pad('right'),
    height: element.clientHeight - pad('top') - pad('bottom'),
  };
}
