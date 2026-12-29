import { describe, expect, it } from 'vitest';
import { colorLabel, hsvToRgb, parseCssColor, rgbToHex, rgbToHsv } from './colorModel.js';

describe('colorModel', () => {
  it('round-trips AF5F5F', () => {
    const rgb = parseCssColor('#AF5F5F')!;
    expect(rgb).toEqual({ r: 175, g: 95, b: 95 });
    const hsv = rgbToHsv(rgb);
    const back = hsvToRgb(hsv);
    expect(rgbToHex(back).toUpperCase()).toBe('#AF5F5F');
  });

  it('parses rgb()', () => {
    expect(parseCssColor('rgb(175, 95, 95)')).toEqual({ r: 175, g: 95, b: 95 });
  });

  it('parses the formats design systems write tokens in', () => {
    const hex = (v: string) => rgbToHex(parseCssColor(v)!);
    expect(hex('hsl(0, 100%, 50%)')).toBe('#ff0000');
    expect(hex('hsl(240 10% 3.9%)')).toBe('#09090b');
    expect(hex('oklch(1 0 0)')).toBe('#ffffff');
    expect(hex('oklch(0.145 0 0)')).toBe('#0a0a0a');
    expect(hex('oklch(62.8% 0.2577 29.23)')).toBe('#ff0000');
    expect(hex('rgb(175 95 95 / 50%)')).toBe('#af5f5f');
    expect(parseCssColor('12px')).toBeNull();
  });

  it('labels colors as hex and keeps the alpha of translucent ones visible', () => {
    expect(colorLabel('rgb(255, 255, 255)')).toBe('#FFFFFF');
    expect(colorLabel('rgba(0, 0, 0, 0)')).toBe('Transparent');
    expect(colorLabel('rgba(10, 20, 30, 0.5)')).toBe('#0A141E 50%');
  });
});
