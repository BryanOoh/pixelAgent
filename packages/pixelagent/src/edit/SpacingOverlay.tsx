import { useEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { formatShorthand } from './SpacingField';
import {
  axisDelta,
  gapBands,
  paddingBands,
  readSpacingTokens,
  snapSpacing,
  type Band,
} from './spacingDrag';

const MIN_ELEMENT_SIZE = 24;
const MAX_GAP_CHILDREN = 40;

interface SpacingOverlayProps {
  element: Element;
  /** `recordUndo` is true for the first change of a drag only, so a drag is one undo step. */
  onChange: (changes: Record<string, string>, recordUndo: boolean) => void;
}

function px(value: string): number {
  return parseFloat(value) || 0;
}

function measure(element: Element): Band[] {
  const rect = element.getBoundingClientRect();
  if (rect.width < MIN_ELEMENT_SIZE || rect.height < MIN_ELEMENT_SIZE) return [];

  const cs = getComputedStyle(element);
  const border = {
    top: px(cs.borderTopWidth),
    right: px(cs.borderRightWidth),
    bottom: px(cs.borderBottomWidth),
    left: px(cs.borderLeftWidth),
  };
  const padding = {
    top: px(cs.paddingTop),
    right: px(cs.paddingRight),
    bottom: px(cs.paddingBottom),
    left: px(cs.paddingLeft),
  };
  const bands = paddingBands(rect, border, padding);
  if (!/flex|grid/.test(cs.display)) return bands;

  const children = Array.from(element.children)
    .slice(0, MAX_GAP_CHILDREN)
    .filter((child) => !/absolute|fixed/.test(getComputedStyle(child).position))
    .map((child) => child.getBoundingClientRect())
    .filter((r) => r.width > 0 && r.height > 0);
  const contentLeft = rect.left + border.left + padding.left;
  const contentWidth =
    rect.width - border.left - border.right - padding.left - padding.right;
  return [
    ...bands,
    ...gapBands(
      { left: contentLeft, width: contentWidth },
      children,
      px(cs.rowGap),
      px(cs.columnGap)
    ),
  ];
}

const OPPOSITE = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' } as const;

/**
 * How a drag on this band becomes a style change, read from the element as the
 * drag starts. `mirror` gives the opposite padding side the same value.
 */
function writerFor(
  element: Element,
  band: Band
): (value: number, mirror: boolean) => Record<string, string> {
  const cs = getComputedStyle(element);
  if (band.side === 'row' || band.side === 'column') {
    const row = px(cs.rowGap);
    const column = px(cs.columnGap);
    return (value) => {
      if (row === column) return { gap: `${value}px` };
      return {
        gap: band.side === 'row' ? `${value}px ${column}px` : `${row}px ${value}px`,
      };
    };
  }
  const sides = {
    top: cs.paddingTop,
    right: cs.paddingRight,
    bottom: cs.paddingBottom,
    left: cs.paddingLeft,
  };
  const opposite = OPPOSITE[band.side];
  return (value, mirror) => ({
    padding: formatShorthand({
      ...sides,
      [band.side]: `${value}px`,
      ...(mirror ? { [opposite]: `${value}px` } : null),
    }),
  });
}

function bandName(band: Band): string {
  if (band.side === 'row') return 'row-gap';
  if (band.side === 'column') return 'column-gap';
  return `padding-${band.side}`;
}

interface Drag {
  band: Band;
  startX: number;
  startY: number;
  last: string;
  recorded: boolean;
  write: (value: number, mirror: boolean) => Record<string, string>;
}

/** Padding and gap of the selected element as hatched bands that drag to change the value. */
export function SpacingOverlay({ element, onChange }: SpacingOverlayProps) {
  const [bands, setBands] = useState<Band[]>([]);
  const [readout, setReadout] = useState<{ key: string; x: number; y: number; text: string } | null>(
    null
  );
  const dragRef = useRef<Drag | null>(null);
  const tokens = useMemo(readSpacingTokens, [element]);

  useEffect(() => {
    let last = '';
    let frame = 0;
    const tick = () => {
      const next = measure(element);
      const key = JSON.stringify(next);
      if (key !== last) {
        last = key;
        setBands(next);
      }
      frame = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(frame);
  }, [element]);

  const label = (value: number) => {
    const token = tokens.find((t) => t.px === value);
    return token ? `${value} · ${token.name}` : `${value}`;
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLElement>, key: string) => {
    const drag = dragRef.current;
    if (!drag) return;
    const { px: next } = snapSpacing(
      drag.band.px + axisDelta(drag.band.side, e.clientX - drag.startX, e.clientY - drag.startY),
      tokens,
      { free: e.metaKey || e.ctrlKey, shift: e.shiftKey }
    );
    const state = `${next} ${e.altKey}`;
    if (state !== drag.last) {
      onChange(drag.write(next, e.altKey), !drag.recorded);
      drag.recorded = true;
      drag.last = state;
    }
    setReadout({ key, x: e.clientX, y: e.clientY, text: label(next) });
  };

  const end = () => {
    dragRef.current = null;
    setReadout(null);
  };

  return (
    <>
      {bands.map((band, index) => {
        const key = `${band.side}-${index}`;
        const horizontal = band.side === 'left' || band.side === 'right' || band.side === 'column';
        const isGap = band.side === 'row' || band.side === 'column';
        return (
          <div
            key={key}
            title={bandName(band)}
            className={[
              'pa-spacing-band',
              horizontal ? 'pa-spacing-band--x' : '',
              isGap ? 'pa-spacing-band--gap' : '',
              readout?.key === key ? 'pa-spacing-band--active' : '',
            ].join(' ')}
            style={{ left: band.left, top: band.top, width: band.width, height: band.height }}
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              e.preventDefault();
              dragRef.current = {
                band,
                startX: e.clientX,
                startY: e.clientY,
                last: `${band.px} false`,
                recorded: false,
                write: writerFor(element, band),
              };
              e.currentTarget.setPointerCapture(e.pointerId);
              setReadout({ key, x: e.clientX, y: e.clientY, text: label(band.px) });
            }}
            onPointerMove={(e) => onPointerMove(e, key)}
            onPointerUp={end}
            onPointerCancel={end}
          >
            <span className="pa-spacing-handle" />
          </div>
        );
      })}
      {readout ? (
        <div className="pa-tooltip" style={{ left: readout.x + 14, top: readout.y + 14 }}>
          {readout.text}
        </div>
      ) : null}
    </>
  );
}
