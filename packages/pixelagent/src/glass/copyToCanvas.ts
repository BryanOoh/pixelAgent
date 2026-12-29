import { createContext, domToCanvas, type Options } from 'modern-screenshot';

/** The library's own limit for loading what the copy needs. */
const LOAD_TIMEOUT_MS = 30_000;

/**
 * Draws a copy of an element with `modern-screenshot`, without two waits of
 * the library that kept the copy from finishing on real pages:
 *
 * - Before it starts, it waits for every image inside the element, also a lazy
 *   one far down the page that only loads once it is scrolled to. The short
 *   timeout skips that wait only: the copy fetches the images it holds itself,
 *   under the normal limit.
 * - In Safari and Firefox it redraws the finished picture once per image and
 *   background in it, 100 ms apart, to catch images that were not decoded in
 *   time. One draw already has the images.
 */
export async function copyToCanvas(element: HTMLElement, options: Options): Promise<HTMLCanvasElement> {
  const context = await createContext(element, {
    ...options,
    features: { fixSvgXmlDecode: false },
    autoDestruct: true,
    timeout: 1,
  });
  context.timeout = LOAD_TIMEOUT_MS;
  return domToCanvas(context);
}
