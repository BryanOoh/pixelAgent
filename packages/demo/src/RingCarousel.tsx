import { useEffect, useRef } from 'react';

const CAMERA_BACK = 0.6;
const NEAR = 0.3;
const PANEL_FILL = 0.8;
const PANEL_ASPECT = 0.8;
const CORNER = 0.07;
const CENTRE_HEIGHT = 0.54;
const DRIFT_RAD_PER_S = 0.05;
const TEXTURE_WIDTH = 480;
const SLICE_PX = 2;
const SIDE_SHADE = 0.45;

type Point = [number, number];

function fileName(src: string): string {
  return src.split(/[?#]/)[0].split('/').pop() ?? src;
}

function isInside(points: Point[], x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [xi, yi] = points[i];
    const [xj, yj] = points[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/**
 * Pictures on the inside of a ring, seen from within it and painted on one
 * canvas. It follows PixelAgent's items contract, including the outline of
 * each curved panel and turning when a dragged panel is held at an edge.
 */
export function RingCarousel({ images }: { images: string[] }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const host = hostRef.current!;
    const canvas = canvasRef.current!;
    const ctx = canvas.getContext('2d')!;
    const count = images.length;
    const arc = (Math.PI * 2) / count;
    const halfWidth = (arc * PANEL_FILL) / 2;
    const halfHeight = halfWidth / PANEL_ASPECT;
    const radius = CORNER * halfWidth * 2;

    const shape: Point[] = [];
    const corner = (sx: number, sy: number, from: number) => {
      for (let k = 0; k <= 4; k++) {
        const a = from + (k / 4) * (Math.PI / 2);
        shape.push([
          sx * (halfWidth - radius) + radius * Math.cos(a),
          sy * (halfHeight - radius) + radius * Math.sin(a),
        ]);
      }
    };
    const edge = (direction: number, y: number) => {
      for (let k = 1; k < 12; k++) {
        shape.push([direction * (halfWidth - radius) * ((k / 12) * 2 - 1), y]);
      }
    };
    corner(1, 1, 0);
    edge(-1, halfHeight);
    corner(-1, 1, Math.PI / 2);
    corner(-1, -1, Math.PI);
    edge(1, -halfHeight);
    corner(1, -1, Math.PI * 1.5);

    let width = 0;
    let height = 0;
    let focal = 0;
    let yaw = -arc * 1.5;
    let velocity = 0;
    let order = images.map((_, index) => index);
    let isDirty = true;
    let askedAt = -Infinity;
    let dragX: number | null = null;
    let dragAt = 0;

    const project = (angle: number, y: number): Point | null => {
      const depth = Math.cos(angle) + CAMERA_BACK;
      if (depth < NEAR) return null;
      return [width / 2 + (focal * Math.sin(angle)) / depth, height / 2 + (focal * y) / depth];
    };
    const outline = (position: number): Point[] =>
      shape.flatMap(([across, y]) => {
        const point = project(position * arc + yaw + across, y);
        return point ? [point] : [];
      });
    const pixelsPerRadian = () => focal / (1 + CAMERA_BACK);
    const turn = (radians: number) => {
      yaw = (yaw + radians) % (Math.PI * 2);
      isDirty = true;
    };

    const textures = images.map((src) => {
      const texture = document.createElement('canvas');
      texture.width = TEXTURE_WIDTH;
      texture.height = TEXTURE_WIDTH / PANEL_ASPECT;
      const image = new Image();
      image.onload = () => {
        texture.getContext('2d')!.drawImage(image, 0, 0, texture.width, texture.height);
        isDirty = true;
      };
      image.src = src;
      return texture;
    });

    const draw = () => {
      const scale = canvas.width / width;
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      ctx.clearRect(0, 0, width, height);
      for (let position = 0; position < count; position++) {
        const points = outline(position);
        if (points.length < 3) continue;
        const xs = points.map(([x]) => x);
        if (Math.max(...xs) < 0 || Math.min(...xs) > width) continue;
        const texture = textures[order[position]];
        ctx.save();
        ctx.beginPath();
        for (const [x, y] of points) ctx.lineTo(x, y);
        ctx.clip();
        const start = position * arc + yaw - halfWidth;
        const slices = Math.ceil((Math.max(...xs) - Math.min(...xs)) / SLICE_PX);
        const step = (halfWidth * 2) / slices;
        for (let k = 0; k < slices; k++) {
          const from = project(start + k * step, -halfHeight);
          const to = project(start + (k + 1) * step, -halfHeight);
          if (!from || !to) continue;
          const top = Math.min(from[1], to[1]);
          ctx.drawImage(
            texture,
            (k / slices) * texture.width,
            0,
            texture.width / slices,
            texture.height,
            from[0],
            top,
            to[0] - from[0] + 0.6,
            (height / 2 - top) * 2
          );
        }
        const end = start + halfWidth * 2;
        const near = project(start, 0);
        const far = project(end, 0);
        if (near && far) {
          const shade = ctx.createLinearGradient(near[0], 0, far[0], 0);
          [start, (start + end) / 2, end].forEach((angle, stop) => {
            shade.addColorStop(stop / 2, `rgba(0, 0, 0, ${SIDE_SHADE * (1 - Math.cos(angle))})`);
          });
          ctx.fillStyle = shade;
          ctx.fillRect(0, 0, width, height);
        }
        ctx.restore();
      }
    };

    const resize = () => {
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      focal = (CENTRE_HEIGHT * height * (1 + CAMERA_BACK)) / (halfHeight * 2);
      isDirty = true;
    };
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    resize();

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    let frame = 0;
    let last = performance.now();
    const tick = (now: number) => {
      frame = requestAnimationFrame(tick);
      const seconds = Math.min((now - last) / 1000, 0.05);
      last = now;
      if (dragX === null) {
        if (Math.abs(velocity) > 0.001) turn(velocity * seconds);
        velocity *= Math.exp(-seconds * 4);
        if (!reducedMotion.matches && now - askedAt > 250) turn(DRIFT_RAD_PER_S * seconds);
      }
      if (isDirty && width > 0) {
        draw();
        isDirty = false;
      }
    };
    frame = requestAnimationFrame(tick);

    const onDown = (e: PointerEvent) => {
      dragX = e.clientX;
      dragAt = e.timeStamp;
      velocity = 0;
      canvas.setPointerCapture(e.pointerId);
    };
    const onMove = (e: PointerEvent) => {
      if (dragX === null) return;
      const radians = (e.clientX - dragX) / pixelsPerRadian();
      const seconds = Math.max(e.timeStamp - dragAt, 4) / 1000;
      velocity = velocity * 0.4 + (radians / seconds) * 0.6;
      dragX = e.clientX;
      dragAt = e.timeStamp;
      turn(radians);
    };
    const onUp = () => {
      dragX = null;
    };
    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerup', onUp);
    canvas.addEventListener('pointercancel', onUp);

    const onHit = (e: Event) => {
      const detail = (e as CustomEvent<{ x: number; y: number; index: number | null }>).detail;
      const box = canvas.getBoundingClientRect();
      for (let position = 0; position < count; position++) {
        if (isInside(outline(position), detail.x - box.left, detail.y - box.top)) {
          detail.index = position;
        }
      }
    };
    const onRects = (e: Event) => {
      askedAt = performance.now();
      const box = canvas.getBoundingClientRect();
      (e as CustomEvent<{ rects?: unknown[] }>).detail.rects = order.map((_, position) => {
        const points = outline(position).map(([x, y]): Point => [x + box.left, y + box.top]);
        if (points.length < 3) return null;
        const xs = points.map(([x]) => x);
        const ys = points.map(([, y]) => y);
        const left = Math.max(box.left, Math.min(...xs));
        const top = Math.max(box.top, Math.min(...ys));
        const rectWidth = Math.min(box.right, Math.max(...xs)) - left;
        const rectHeight = Math.min(box.bottom, Math.max(...ys)) - top;
        return rectWidth > 1 && rectHeight > 1
          ? { left, top, width: rectWidth, height: rectHeight, points }
          : null;
      });
    };
    const onReorder = (e: Event) => {
      order = (e as CustomEvent<{ order: number[] }>).detail.order;
      isDirty = true;
    };
    const onScroll = (e: Event) => {
      turn(-(e as CustomEvent<{ dx: number }>).detail.dx / pixelsPerRadian());
    };
    host.addEventListener('pixelagent:hit', onHit);
    host.addEventListener('pixelagent:rects', onRects);
    host.addEventListener('pixelagent:reorder', onReorder);
    host.addEventListener('pixelagent:scroll', onScroll);

    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('pointercancel', onUp);
      host.removeEventListener('pixelagent:hit', onHit);
      host.removeEventListener('pixelagent:rects', onRects);
      host.removeEventListener('pixelagent:reorder', onReorder);
      host.removeEventListener('pixelagent:scroll', onScroll);
    };
  }, [images]);

  return (
    <div ref={hostRef} className="site-ring" data-pa-items={JSON.stringify(images.map(fileName))}>
      <canvas ref={canvasRef} />
    </div>
  );
}
