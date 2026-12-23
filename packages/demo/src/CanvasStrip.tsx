import { useEffect, useRef } from 'react';

const TILES = [
  { name: 'Harbor', color: '#3b5b7a' },
  { name: 'Ridge', color: '#5d7a4a' },
  { name: 'Dunes', color: '#b08a4f' },
  { name: 'Glacier', color: '#6fa3b5' },
  { name: 'Canyon', color: '#a2553f' },
];
const WIDTH = 900;
const HEIGHT = 150;
const TILE_WIDTH = WIDTH / TILES.length;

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

    const draw = (order: number[]) => {
      ctx.clearRect(0, 0, WIDTH, HEIGHT);
      ctx.font = '600 22px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      order.forEach((tileIndex, position) => {
        const tile = TILES[tileIndex];
        ctx.fillStyle = tile.color;
        ctx.fillRect(position * TILE_WIDTH + 6, 6, TILE_WIDTH - 12, HEIGHT - 12);
        ctx.fillStyle = '#fff';
        ctx.fillText(tile.name, (position + 0.5) * TILE_WIDTH, HEIGHT / 2);
      });
    };
    draw(TILES.map((_, index) => index));

    const onHit = (e: Event) => {
      const detail = (e as CustomEvent<{ x: number; y: number; index: number | null }>).detail;
      const rect = canvas.getBoundingClientRect();
      const inside =
        detail.x >= rect.left && detail.x < rect.right && detail.y >= rect.top && detail.y < rect.bottom;
      if (inside) detail.index = Math.floor(((detail.x - rect.left) / rect.width) * TILES.length);
    };
    const onReorder = (e: Event) => draw((e as CustomEvent<{ order: number[] }>).detail.order);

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
      host.removeEventListener('pixelagent:rects', onRects);
      host.removeEventListener('pixelagent:hit', onHit);
      host.removeEventListener('pixelagent:reorder', onReorder);
    };
  }, []);

  return (
    <div ref={hostRef} className="site-strip" data-pa-items={JSON.stringify(TILES.map((t) => t.name))}>
      <canvas ref={canvasRef} width={WIDTH} height={HEIGHT} />
    </div>
  );
}
