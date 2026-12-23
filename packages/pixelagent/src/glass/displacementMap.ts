/**
 * Generates a displacement map PNG (data URI) for the Liquid Glass refraction.
 *
 * Each pixel's R/G channels encode a 2D vector telling `feDisplacementMap`
 * (and the WebGL shader) how far to pull the backdrop; B says how much of the
 * adaptive tint applies there. The glass is flat with
 * a rounded bevel: nothing moves in the interior, and within BEVEL px of the
 * edge the pull grows along a quarter-circle profile, directed along the
 * edge's normal. Content bends at the rim the way it does through a real lens
 * lip, instead of the whole surface being drawn toward the centre.
 *
 * The bevel math comes from the blip chip (ai-garage, blipGlass.ts).
 */

export interface DisplacementMap {
  href: string;
  scale: number;
  width: number;
  height: number;
}

/** Width of the bevel in px, and the displacement scale at gain 1. */
const BEVEL = 15;
const BEND = 46;

/** Depth in px where the adaptive tint starts, and where it reaches full strength. */
const TINT_CLEAR_RIM = 2;
const TINT_FULL_AT = 13;

/** Multiplier on the bend. The toolbar uses the stronger one. */
export const REFRACTION_GAIN_DEFAULT = 1;
export const REFRACTION_GAIN_ENHANCED = 1.3;

/** Chromatic dispersion — red is pulled this fraction further than green and
 * blue this fraction less, in both the SVG and WebGL paths. Displacement is 0 in
 * the interior, so the fringe only shows inside the bevel. */
export const DISPERSION = 0.35;

/**
 * Adaptive tint: how much of `--pa-glass-scrim` is laid over a backdrop pixel
 * of relative luminance L, as clamp(TINT_SLOPE * L + TINT_OFFSET, 0, 1). A
 * dark backdrop gets none and stays clear; from mid-grey up it gets all of
 * it. Sized so the tinted result never ends up brighter than a white backdrop
 * under the full tint, which is the case the text contrast is tuned for.
 */
export const TINT_SLOPE = 8;
export const TINT_OFFSET = -0.2;

/** A CSS colour as written in a custom property, as premultiplication-free 0-1 RGBA. */
export function parseTint(value: string): [number, number, number, number] {
  const parts = value.match(/[\d.]+/g)?.map(Number);
  if (!parts || parts.length < 3 || !/^\s*rgba?\(/i.test(value)) return [0, 0, 0, 0];
  return [parts[0] / 255, parts[1] / 255, parts[2] / 255, parts[3] ?? 1];
}

export function generateLiquidGlassMap(
  width: number,
  height: number,
  borderRadiusPx: number,
  refractionGain: number = REFRACTION_GAIN_DEFAULT
): DisplacementMap | null {
  if (width < 8 || height < 8) return null;

  const w = Math.round(width);
  const h = Math.round(height);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const image = ctx.createImageData(w, h);
  const r = Math.min(borderRadiusPx, w / 2, h / 2);

  for (let y = 0, i = 0; y < h; y++) {
    for (let x = 0; x < w; x++, i += 4) {
      const px = x + 0.5 - w / 2;
      const py = y + 0.5 - h / 2;
      // Rounded-rect SDF: qx/qy are how far past the corner circle's centre.
      const qx = Math.abs(px) - w / 2 + r;
      const qy = Math.abs(py) - h / 2 + r;
      const corner = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
      const depth = r - corner - Math.min(Math.max(qx, qy), 0);
      const edge = Math.min(Math.max(1 - depth / BEVEL, 0), 1);
      const bend = 1 - Math.sqrt(1 - edge * edge);
      // Outward normal of the nearest edge; the pull goes against it.
      const nx = corner > 0 ? Math.max(qx, 0) / corner : qx > qy ? 1 : 0;
      const ny = corner > 0 ? Math.max(qy, 0) / corner : qx > qy ? 0 : 1;
      image.data[i] = 127.5 - Math.sign(px) * nx * bend * 127.5;
      image.data[i + 1] = 127.5 - Math.sign(py) * ny * bend * 127.5;
      // Blue: how much of the adaptive tint applies here. None at the edge,
      // all of it by the time content starts, so the bevel keeps the bright,
      // colour-fringed refraction and the text area stays protected.
      const inner = Math.min(Math.max((depth - TINT_CLEAR_RIM) / (TINT_FULL_AT - TINT_CLEAR_RIM), 0), 1);
      image.data[i + 2] = inner * inner * (3 - 2 * inner) * 255;
      image.data[i + 3] = 255;
    }
  }

  ctx.putImageData(image, 0, 0);

  return {
    href: canvas.toDataURL('image/png'),
    scale: BEND * refractionGain,
    width: w,
    height: h,
  };
}
