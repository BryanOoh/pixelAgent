export interface Frame {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface Cell {
  width: number;
  height: number;
}

export interface VersionThumb {
  /** The element filling a slot of the version strip. */
  slot: string;
  /** The element whole, for the preview above the strip. */
  peek: string;
}

export const SLOT: Cell = { width: 38, height: 34 };
export const PEEK: Cell = { width: 336, height: 210 };

const PIXELS = 2;
const MIN_SCALE = 0.25;
const MAX_SCALE = 2;
const MAX_CANVAS = 8192;
const FAR = 120;

/**
 * The part of the page a picture of `rect` shows, in the same coordinates as `rect` and in the
 * cell's proportions. The element is fitted in, or with `fill` covers the cell. One with content
 * (`from` is where to start showing it) is never drawn smaller than a quarter size: too large for
 * that, it is shown from there instead of shrinking to a sliver. One without content, a photo or
 * a canvas, is cropped about its middle.
 */
export function thumbFrame(rect: Frame, cell: Cell, fill: boolean, from?: { left: number; top: number }): Frame {
  const across = cell.width / rect.width;
  const down = cell.height / rect.height;
  const fit = (fill ? Math.max(across, down) : Math.min(across, down)) * 0.86;
  const scale = Math.min(from ? Math.max(fit, MIN_SCALE) : fit, MAX_SCALE);
  const width = cell.width / scale;
  const height = cell.height / scale;
  const start = (at: number, size: number, room: number, fromAt?: number) =>
    size <= room || fromAt === undefined ? at - (room - size) / 2 : fromAt - room * 0.07;
  return {
    left: start(rect.left, rect.width, width, from?.left),
    top: start(rect.top, rect.height, height, from?.top),
    width,
    height,
  };
}

/** Where the first text or picture inside an element is, in viewport coordinates. */
function firstInk(element: Element): { left: number; top: number } | undefined {
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  const range = document.createRange();
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node instanceof Element ? !node.matches('img, svg, canvas, video') : !node.textContent?.trim()) continue;
    range.selectNode(node);
    const { left, top, width, height } = range.getBoundingClientRect();
    if (width > 0 && height > 0) return { left, top };
  }
  return undefined;
}

/** The colour behind an element, since a picture of it alone would be see-through. */
function backdropColor(element: Element): string | null {
  for (let el = element.parentElement; el; el = el.parentElement) {
    const color = getComputedStyle(el).backgroundColor;
    if (color && !/^rgba\(.*, 0\)$|^transparent$/.test(color)) return color;
  }
  return null;
}

/**
 * The two frames for an element. What is framed is its box, or what it holds when the box itself
 * paints nothing (a centred heading's box runs the width of its column). An element too large to
 * show whole starts at its corner, or at its content when that is far from the corner or the box
 * paints nothing. They are measured from the element's corner, so they hold when it moves.
 */
function subjectFrames(element: Element): Record<keyof VersionThumb, Frame> {
  const style = getComputedStyle(element);
  const bare =
    /^rgba\(.*, 0\)$|^transparent$/.test(style.backgroundColor) &&
    style.backgroundImage === 'none' &&
    style.borderStyle === 'none' &&
    style.boxShadow === 'none';
  const range = document.createRange();
  range.selectNodeContents(element);
  const held = range.getBoundingClientRect();
  const corner = element.getBoundingClientRect();
  const box = bare && held.width > 0 && held.height > 0 ? held : corner;
  const rect = { left: box.left - corner.left, top: box.top - corner.top, width: box.width, height: box.height };
  const first = firstInk(element);
  const ink = first && { left: first.left - corner.left, top: first.top - corner.top };
  const far = ink && (bare || ink.left - rect.left > FAR || ink.top - rect.top > FAR);
  const from = ink && (far ? ink : rect);
  return { slot: thumbFrame(rect, SLOT, true, from), peek: thumbFrame(rect, PEEK, false, from) };
}

/**
 * Draws the element alone into a slot picture and a preview picture. The frames are kept per
 * element, so every version of it is cropped alike and a change of size shows.
 * Note: no surroundings, because a picture of an ancestor that covers the frame blocked the
 * page for about a second in the demo; where nothing behind the element has a plain colour, the
 * backdrop is only light or dark to suit its text.
 */
export async function drawThumb(
  subject: HTMLElement,
  frames: WeakMap<Element, Record<keyof VersionThumb, Frame>>
): Promise<VersionThumb> {
  const framed = frames.get(subject) ?? subjectFrames(subject);
  frames.set(subject, framed);
  const box = subject.getBoundingClientRect();
  const depth = Math.max(framed.slot.top + framed.slot.height, framed.peek.top + framed.peek.height);
  const scale = Math.min(
    PIXELS * Math.max(SLOT.width / framed.slot.width, PEEK.width / framed.peek.width),
    MAX_CANVAS / box.width,
    MAX_CANVAS / box.height
  );
  const { copyToCanvas } = await import('../glass/copyToCanvas');
  // Note: what starts below both frames is left out of the copy, which took the demo's whole
  // page from about 800ms to 40ms; a layout that sizes its top from what is below would shift.
  const picture = await copyToCanvas(subject, {
    scale,
    style: { margin: '0' },
    filter: (node) =>
      !(node instanceof Element) || node === subject || node.getBoundingClientRect().top - subject.getBoundingClientRect().top < depth,
  });
  const style = getComputedStyle(subject);
  const [red = 0, green = 0, blue = 0] = style.color.match(/[\d.]+/g)?.map(Number) ?? [];
  const lightText = 0.299 * red + 0.587 * green + 0.114 * blue > 140;
  const backdrop = backdropColor(subject) ?? (lightText ? '#17171b' : '#f4f4f5');
  // Note: a WebGL canvas comes out empty in the copy, so canvases are drawn straight from the
  // page in the frame they were rendered in, over anything that lies on top of them.
  const canvases = subject instanceof HTMLCanvasElement ? [subject] : [...subject.querySelectorAll('canvas')];
  if (canvases.length > 0) await new Promise(requestAnimationFrame);

  const draw = (frame: Frame, cell: Cell) => {
    const canvas = document.createElement('canvas');
    canvas.width = cell.width * PIXELS;
    canvas.height = cell.height * PIXELS;
    const zoom = canvas.width / frame.width;
    const context = canvas.getContext('2d')!;
    context.imageSmoothingQuality = 'high';
    context.fillStyle = backdrop;
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(picture, -frame.left * zoom, -frame.top * zoom, box.width * zoom, box.height * zoom);
    context.globalAlpha = Number(style.opacity);
    for (const drawn of canvases) {
      const at = drawn.getBoundingClientRect();
      const corner = subject.getBoundingClientRect();
      context.drawImage(
        drawn,
        (at.left - corner.left - frame.left) * zoom,
        (at.top - corner.top - frame.top) * zoom,
        at.width * zoom,
        at.height * zoom
      );
    }
    return canvas.toDataURL();
  };
  return { slot: draw(framed.slot, SLOT), peek: draw(framed.peek, PEEK) };
}
