import { useEffect, useRef } from 'react';

const TILES = [
  { name: 'Ink', color: '#27364a' },
  { name: 'Moss', color: '#36472f' },
  { name: 'Clay', color: '#5e4a2e' },
  { name: 'Mist', color: '#3d5661' },
  { name: 'Rust', color: '#5c3429' },
];
const GAP = 6;

export const STRIP_TILE_COUNT = TILES.length;

/**
 * Tiles painted on one canvas, with no element per tile. It follows
 * PixelAgent's items contract so a reviewer can still drag them into a new order.
 */
export function CanvasStrip() {
  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const host = hostRef.current!;
    const canvas = canvasRef.current!;
    const ctx = canvas.getContext('2d')!;

    let order = TILES.map((_, index) => index);
    const draw = () => {
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      const tileWidth = width / TILES.length;
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      ctx.scale(ratio, ratio);
      ctx.font = '600 15px Inter, system-ui, sans-serif';
      order.forEach((tileIndex, position) => {
        const tile = TILES[tileIndex];
        ctx.fillStyle = tile.color;
        ctx.beginPath();
        ctx.roundRect(position * tileWidth + GAP, 0, tileWidth - GAP * 2, height, 8);
        ctx.fill();
        ctx.fillStyle = '#fff';
        ctx.fillText(tile.name.toLowerCase(), position * tileWidth + GAP + 12, height - 14);
      });
    };
    const observer = new ResizeObserver(draw);
    observer.observe(canvas);

    const onHit = (e: Event) => {
      const detail = (e as CustomEvent<{ x: number; y: number; index: number | null }>).detail;
      const rect = canvas.getBoundingClientRect();
      const inside =
        detail.x >= rect.left && detail.x < rect.right && detail.y >= rect.top && detail.y < rect.bottom;
      if (inside) detail.index = Math.floor(((detail.x - rect.left) / rect.width) * TILES.length);
    };
    const onReorder = (e: Event) => {
      order = (e as CustomEvent<{ order: number[] }>).detail.order;
      draw();
    };

    const onRects = (e: Event) => {
      const rect = canvas.getBoundingClientRect();
      const tile = rect.width / TILES.length;
      (e as CustomEvent<{ rects?: object[] }>).detail.rects = TILES.map((_, position) => ({
        left: rect.left + position * tile,
        top: rect.top,
        width: tile,
        height: rect.height,
      }));
    };

    host.addEventListener('pixelagent:rects', onRects);
    host.addEventListener('pixelagent:hit', onHit);
    host.addEventListener('pixelagent:reorder', onReorder);
    return () => {
      observer.disconnect();
      host.removeEventListener('pixelagent:rects', onRects);
      host.removeEventListener('pixelagent:hit', onHit);
      host.removeEventListener('pixelagent:reorder', onReorder);
    };
  }, []);

  return (
    <div ref={hostRef} className="site-strip" data-pa-items={JSON.stringify(TILES.map((t) => t.name))}>
      <canvas ref={canvasRef} />
    </div>
  );
}
