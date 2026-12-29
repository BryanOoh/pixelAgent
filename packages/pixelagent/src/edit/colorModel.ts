export interface Rgb {
  r: number;
  g: number;
  b: number;
}

export interface Hsv {
  h: number;
  s: number;
  v: number;
}

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

export function parseCssColor(value: string): Rgb | null {
  const trimmed = value.trim();
  if (!trimmed) return null;

  const hex6 = trimmed.match(/^#([0-9a-f]{6})$/i);
  if (hex6) {
    return {
      r: parseInt(hex6[1].slice(0, 2), 16),
      g: parseInt(hex6[1].slice(2, 4), 16),
      b: parseInt(hex6[1].slice(4, 6), 16),
    };
  }

  const hex3 = trimmed.match(/^#([0-9a-f]{3})$/i);
  if (hex3) {
    const [r, g, b] = hex3[1].split('');
    return {
      r: parseInt(r + r, 16),
      g: parseInt(g + g, 16),
      b: parseInt(b + b, 16),
    };
  }

  const rgb = trimmed.match(/^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/i);
  if (rgb) {
    return {
      r: clamp(parseInt(rgb[1], 10), 0, 255),
      g: clamp(parseInt(rgb[2], 10), 0, 255),
      b: clamp(parseInt(rgb[3], 10), 0, 255),
    };
  }

  const hsl = trimmed.match(/^hsla?\(\s*([\d.]+)(?:deg)?[\s,]+([\d.]+)%[\s,]+([\d.]+)%/i);
  if (hsl) {
    const s = parseFloat(hsl[2]) / 100;
    const l = parseFloat(hsl[3]) / 100;
    const v = l + s * Math.min(l, 1 - l);
    return hsvToRgb({ h: parseFloat(hsl[1]), s: v === 0 ? 0 : 200 * (1 - l / v), v: v * 100 });
  }

  const oklch = trimmed.match(/^oklch\(\s*([\d.]+)(%?)\s+([\d.]+)\s+([\d.]+)/i);
  if (oklch) {
    return oklchToRgb(
      parseFloat(oklch[1]) / (oklch[2] ? 100 : 1),
      parseFloat(oklch[3]),
      parseFloat(oklch[4])
    );
  }

  return null;
}

// Note: out-of-gamut colours are clipped per channel, not gamut-mapped; chroma as a percentage and `none` are not read.
function oklchToRgb(lightness: number, chroma: number, hue: number): Rgb {
  const a = chroma * Math.cos((hue * Math.PI) / 180);
  const b = chroma * Math.sin((hue * Math.PI) / 180);
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const gamma = (x: number) =>
    Math.round(255 * clamp(x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055, 0, 1));
  return {
    r: gamma(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    g: gamma(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    b: gamma(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  };
}

export function rgbToHex(rgb: Rgb): string {
  const h = (n: number) => clamp(Math.round(n), 0, 255).toString(16).padStart(2, '0');
  return `#${h(rgb.r)}${h(rgb.g)}${h(rgb.b)}`;
}

export function rgbToCss(rgb: Rgb): string {
  return `rgb(${rgb.r}, ${rgb.g}, ${rgb.b})`;
}

export function rgbToHsv({ r, g, b }: Rgb): Hsv {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;

  let h = 0;
  if (d !== 0) {
    if (max === rn) h = ((gn - bn) / d) % 6;
    else if (max === gn) h = (bn - rn) / d + 2;
    else h = (rn - gn) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }

  const s = max === 0 ? 0 : (d / max) * 100;
  const v = max * 100;

  return { h, s, v };
}

export function hsvToRgb({ h, s, v }: Hsv): Rgb {
  const sn = clamp(s, 0, 100) / 100;
  const vn = clamp(v, 0, 100) / 100;
  const c = vn * sn;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = vn - c;

  let rp = 0;
  let gp = 0;
  let bp = 0;
  const hue = ((h % 360) + 360) % 360;

  if (hue < 60) {
    rp = c;
    gp = x;
  } else if (hue < 120) {
    rp = x;
    gp = c;
  } else if (hue < 180) {
    gp = c;
    bp = x;
  } else if (hue < 240) {
    gp = x;
    bp = c;
  } else if (hue < 300) {
    rp = x;
    bp = c;
  } else {
    rp = c;
    bp = x;
  }

  return {
    r: Math.round((rp + m) * 255),
    g: Math.round((gp + m) * 255),
    b: Math.round((bp + m) * 255),
  };
}

export function hsvFromCss(value: string): Hsv {
  const rgb = parseCssColor(value);
  return rgb ? rgbToHsv(rgb) : { h: 0, s: 0, v: 45 };
}

/**
 * Short label for a color field: hex, plus the alpha as a percentage when the
 * color is translucent (`#0A141E 50%`), or `Transparent` at zero alpha.
 * `parseCssColor` drops alpha, so a bare hex for `rgba(0, 0, 0, 0)` would read
 * as solid black.
 */
export function colorLabel(value: string): string {
  const rgb = parseCssColor(value);
  if (!rgb) return value;
  const hex = rgbToHex(rgb).toUpperCase();
  const alpha = value.match(/^\s*rgba\([^)]*,\s*([\d.]+)\s*\)/i);
  if (!alpha) return hex;
  const percent = Math.round(parseFloat(alpha[1]) * 100);
  return percent === 0 ? 'Transparent' : `${hex} ${percent}%`;
}

/** @deprecated use parseCssColor + rgbToHex */
export function colorToHexInput(value: string): string | null {
  const rgb = parseCssColor(value);
  return rgb ? rgbToHex(rgb) : null;
}

export function formatHexInput(value: string): string {
  return value.replace(/^#/, '').toUpperCase().slice(0, 6);
}

export function parseHexInput(raw: string, fallback: Rgb): Rgb {
  const cleaned = raw.replace(/[^0-9a-f]/gi, '').slice(0, 6);
  if (cleaned.length < 6) return fallback;
  return (
    parseCssColor(`#${cleaned}`) ?? fallback
  );
}
