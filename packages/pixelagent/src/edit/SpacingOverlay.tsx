import { useEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import type { ElementState } from '@pixelagent/shared';
import { activeMedia, detectStylingSystem, getElementDisplayLabel } from '@pixelagent/shared';
import {
  axisDelta,
  formatSpacing,
  gapBands,
  marginBands,
  paddingBands,
  readSpacingTokens,
  snapSpacing,
  stepSpacing,
  type Band,
  type SpacingToken,
} from './spacingDrag';

const MIN_ELEMENT_SIZE = 24;
const MAX_GAP_CHILDREN = 40;
const MAX_NEIGHBOURS = 20;
/** `.pa-tooltip`'s max-width, so the hint can be kept inside a narrow viewport. */
const TOOLTIP_MAX_WIDTH = 240;

interface SpacingOverlayProps {
  element: Element;
  state: ElementState;
  onlyMedia: string | undefined;
  /** `recordUndo` is true for the first change of a drag only, so a drag is one undo step. */
  onChange: (changes: Record<string, string>, recordUndo: boolean) => void;
}

interface Measured {
  bands: Band[];
  /** Screen px per CSS px, for an element drawn under a scale transform. */
  scaleX: number;
  scaleY: number;
}

function px(value: string): number {
  return parseFloat(value) || 0;
}

function sides(cs: CSSStyleDeclaration, name: (side: string) => string) {
  return {
    top: px(cs.getPropertyValue(name('top'))),
    right: px(cs.getPropertyValue(name('right'))),
    bottom: px(cs.getPropertyValue(name('bottom'))),
    left: px(cs.getPropertyValue(name('left'))),
  };
}

function scaled<T extends Record<string, number>>(box: T, x: number, y: number): T {
  return Object.fromEntries(
    Object.entries(box).map(([side, n]) => [side, n * (side === 'left' || side === 'right' ? x : y)])
  ) as T;
}

/**
 * True when equal side margins fill the parent exactly, which is what
 * `margin: 0 auto` computes to. Note: a guess from used values, since the
 * computed style no longer says `auto`; read the matched rule if it misfires.
 */
function looksCentred(element: Element, width: number, left: number, right: number): boolean {
  const parent = element.parentElement;
  if (!parent || left <= 0 || Math.abs(left - right) > 1) return false;
  const cs = getComputedStyle(parent);
  const room = parent.clientWidth - px(cs.paddingLeft) - px(cs.paddingRight);
  return Math.abs(room - (width + left + right)) <= 1;
}

function measure(element: Element): Measured {
  const rect = element.getBoundingClientRect();
  const layout = element as HTMLElement;
  const scaleX = layout.offsetWidth ? rect.width / layout.offsetWidth : 1;
  const scaleY = layout.offsetHeight ? rect.height / layout.offsetHeight : 1;
  if (rect.width < MIN_ELEMENT_SIZE || rect.height < MIN_ELEMENT_SIZE) {
    return { bands: [], scaleX, scaleY };
  }

  const cs = getComputedStyle(element);
  const border = sides(cs, (side) => `border-${side}-width`);
  const padding = sides(cs, (side) => `padding-${side}`);
  const margin = sides(cs, (side) => `margin-${side}`);
  const centred = looksCentred(element, rect.width / scaleX, margin.left, margin.right);

  const bands = [
    ...paddingBands(rect, scaled(border, scaleX, scaleY), scaled(padding, scaleX, scaleY)),
    ...marginBands(rect, scaled(margin, scaleX, scaleY)).filter(
      (band) => !centred || band.side === 'top' || band.side === 'bottom'
    ),
  ].map((band) => ({
    ...band,
    px: (band.property === 'padding' ? padding : margin)[band.side as keyof typeof padding],
  }));
  if (!/flex|grid/.test(cs.display)) return { bands, scaleX, scaleY };

  const children = Array.from(element.children)
    .slice(0, MAX_GAP_CHILDREN)
    .filter((child) => !/absolute|fixed/.test(getComputedStyle(child).position))
    .map((child) => child.getBoundingClientRect())
    .filter((r) => r.width > 0 && r.height > 0);
  const rowGap = px(cs.rowGap);
  const columnGap = px(cs.columnGap);
  const content = {
    left: rect.left + (border.left + padding.left) * scaleX,
    width: rect.width - (border.left + border.right + padding.left + padding.right) * scaleX,
  };
  const gaps = gapBands(content, children, rowGap * scaleY, columnGap * scaleX).map((band) => ({
    ...band,
    px: band.side === 'row' ? rowGap : columnGap,
  }));
  return { bands: [...bands, ...gaps], scaleX, scaleY };
}

function propertyOf(band: Band): string {
  return band.property === 'gap' ? `${band.side}-gap` : `${band.property}-${band.side}`;
}

const OPPOSITE: Record<string, string> = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' };

/**
 * How a value for this band becomes a style change, read from the element as
 * the edit starts. Only the dragged side is written, as a longhand, so the
 * source keeps whatever its other sides say. `mirror` gives the opposite side
 * the same value; once it has, turning it off puts that side back.
 */
function writerFor(
  element: Element,
  band: Band
): (value: string, mirror: boolean) => Record<string, string> {
  const cs = getComputedStyle(element);
  if (band.property === 'gap') {
    const property = px(cs.rowGap) === px(cs.columnGap) ? 'gap' : propertyOf(band);
    return (value) => ({ [property]: value });
  }
  const property = propertyOf(band);
  const opposite = `${band.property}-${OPPOSITE[band.side]}`;
  const oppositeStart =
    (element as HTMLElement).style.getPropertyValue(opposite) || cs.getPropertyValue(opposite);
  let mirrored = false;
  return (value, mirror) => {
    mirrored ||= mirror;
    return mirrored
      ? { [property]: value, [opposite]: mirror ? value : oppositeStart }
      : { [property]: value };
  };
}

/** The same spacing on the element's siblings, as values a drag is pulled to. */
function neighbourValues(element: Element, band: Band): SpacingToken[] {
  const property = propertyOf(band);
  const found = new Map<number, SpacingToken>();
  for (const sibling of Array.from(element.parentElement?.children ?? []).slice(0, MAX_NEIGHBOURS)) {
    if (sibling === element) continue;
    const value = px(getComputedStyle(sibling).getPropertyValue(property));
    if (value > 0 && !found.has(value)) {
      found.set(value, { name: `= ${getElementDisplayLabel(sibling)}`, px: value });
    }
  }
  return [...found.values()];
}

interface Drag {
  band: Band;
  /** The `@media` rule the dragged property comes from, shown in the readout. */
  media: string | undefined;
  startX: number;
  startY: number;
  scale: number;
  neighbours: SpacingToken[];
  last: string;
  recorded: boolean;
  write: (value: string, mirror: boolean) => Record<string, string>;
}

/**
 * Padding, margin and gap of the selected element as hatched bands. A band
 * drags to change its value, steps with the arrow keys while focused, and
 * takes a typed number on double-click or Enter.
 */
export function SpacingOverlay({ element, state, onlyMedia, onChange }: SpacingOverlayProps) {
  const [{ bands, scaleX, scaleY }, setMeasured] = useState<Measured>({
    bands: [],
    scaleX: 1,
    scaleY: 1,
  });
  const [readout, setReadout] = useState<{ key: string; x: number; y: number; text: string } | null>(
    null
  );
  const [typing, setTyping] = useState<{ key: string; text: string } | null>(null);
  const [hint, setHint] = useState<{
    key: string;
    x: number;
    y: number;
    byKey?: boolean;
  } | null>(null);
  const dragRef = useRef<Drag | null>(null);
  const tokens = useMemo(readSpacingTokens, [element]);
  const stylingSystem = useMemo(() => detectStylingSystem(element), [element]);

  useEffect(() => {
    let last = '';
    let frame = 0;
    const tick = () => {
      const next = measure(element);
      const key = JSON.stringify(next);
      if (key !== last) {
        last = key;
        setMeasured(next);
      }
      frame = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(frame);
  }, [element]);

  const format = (value: number) =>
    formatSpacing(value, tokens.find((t) => t.px === value) ?? null, stylingSystem);

  const label = (value: number, token: SpacingToken | null, media: string | undefined) =>
    `${value}${token ? ` · ${token.name}` : ''}${media ? ` · @media ${media}` : ''}`;

  const onPointerMove = (e: ReactPointerEvent<HTMLElement>, key: string) => {
    const drag = dragRef.current;
    if (!drag) {
      setHint({ key, x: e.clientX, y: e.clientY });
      return;
    }
    const { band } = drag;
    const travel = axisDelta(band.property, band.side, e.clientX - drag.startX, e.clientY - drag.startY);
    const { px: next, token } = snapSpacing(band.px + travel / drag.scale, tokens, drag.neighbours, {
      free: e.metaKey || e.ctrlKey,
      shift: e.shiftKey,
    });
    const mirror = e.altKey && band.property !== 'gap';
    const moved = `${next} ${mirror}`;
    if (moved !== drag.last) {
      onChange(drag.write(format(next), mirror), !drag.recorded);
      drag.recorded = true;
      drag.last = moved;
    }
    setReadout({ key, x: e.clientX, y: e.clientY, text: label(next, token, drag.media) });
  };

  const end = () => {
    dragRef.current = null;
    setReadout(null);
  };

  const hinted = hint
    ? bands.find((band, index) => `${propertyOf(band)}-${index}` === hint.key)
    : undefined;
  const typed = typing ? bands.find((band, index) => `${propertyOf(band)}-${index}` === typing.key) : null;

  return (
    <>
      {bands.map((band, index) => {
        const name = propertyOf(band);
        const key = `${name}-${index}`;
        const horizontal = band.side === 'left' || band.side === 'right' || band.side === 'column';
        return (
          <div
            key={key}
            role="slider"
            tabIndex={0}
            aria-label={name}
            aria-valuenow={band.px}
            aria-valuemin={0}
            className={[
              'pa-spacing-band',
              `pa-spacing-band--${band.property}`,
              horizontal ? 'pa-spacing-band--x' : '',
              readout?.key === key ? 'pa-spacing-band--active' : '',
            ].join(' ')}
            style={{ left: band.left, top: band.top, width: band.width, height: band.height }}
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              e.preventDefault();
              e.currentTarget.focus({ preventScroll: true });
              const media = activeMedia(element, name, state) ?? onlyMedia;
              dragRef.current = {
                band,
                media,
                startX: e.clientX,
                startY: e.clientY,
                scale: horizontal ? scaleX : scaleY,
                neighbours: neighbourValues(element, band),
                last: `${band.px} false`,
                recorded: false,
                write: writerFor(element, band),
              };
              (e.target as Element).setPointerCapture(e.pointerId);
              setReadout({
                key,
                x: e.clientX,
                y: e.clientY,
                text: label(band.px, tokens.find((t) => t.px === band.px) ?? null, media),
              });
            }}
            onPointerMove={(e) => onPointerMove(e, key)}
            onPointerUp={end}
            onPointerCancel={end}
            onPointerLeave={() => setHint(null)}
            onFocus={(e) => {
              if (!e.currentTarget.matches(':focus-visible')) return;
              const box = e.currentTarget.getBoundingClientRect();
              setHint({ key, x: box.left + box.width / 2, y: box.top + box.height / 2, byKey: true });
            }}
            onBlur={() => setHint(null)}
            onDoubleClick={() => setTyping({ key, text: String(band.px) })}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                setTyping({ key, text: String(band.px) });
                return;
              }
              const direction =
                e.key === 'ArrowUp' || e.key === 'ArrowRight'
                  ? 1
                  : e.key === 'ArrowDown' || e.key === 'ArrowLeft'
                    ? -1
                    : 0;
              if (direction === 0) return;
              e.preventDefault();
              const next = stepSpacing(band.px, direction, tokens, {
                free: e.metaKey || e.ctrlKey,
                shift: e.shiftKey,
              });
              if (next !== band.px) {
                onChange(writerFor(element, band)(format(next), e.altKey && band.property !== 'gap'), true);
              }
            }}
          >
            <span className="pa-spacing-handle" />
          </div>
        );
      })}
      {typing && typed ? (
        <input
          className="pa-spacing-input"
          aria-label={propertyOf(typed)}
          autoFocus
          inputMode="decimal"
          spellCheck={false}
          value={typing.text}
          style={{
            left: typed.left + typed.width / 2,
            top: typed.top + typed.height / 2,
          }}
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => setTyping({ ...typing, text: e.target.value })}
          onBlur={() => setTyping(null)}
          onKeyDown={(e) => {
            e.nativeEvent.stopPropagation();
            if (e.key === 'Escape') setTyping(null);
            if (e.key !== 'Enter') return;
            const value = Math.max(0, parseFloat(typing.text));
            if (Number.isFinite(value) && value !== typed.px) {
              onChange(writerFor(element, typed)(format(value), false), true);
            }
            setTyping(null);
          }}
        />
      ) : null}
      {readout ? (
        <div className="pa-tooltip" style={{ left: readout.x + 14, top: readout.y + 14 }}>
          {readout.text}
        </div>
      ) : hinted && !typing ? (
        <div
          className="pa-tooltip"
          style={{
            left: Math.max(8, Math.min(hint!.x + 14, window.innerWidth - TOOLTIP_MAX_WIDTH - 8)),
            top: hint!.y + 14,
          }}
        >
          {propertyOf(hinted)}{' '}
          {label(
            hinted.px,
            tokens.find((t) => t.px === hinted.px) ?? null,
            activeMedia(element, propertyOf(hinted), state) ?? onlyMedia
          )}
          <span className="pa-spacing-hint-how">{hint!.byKey ? ' · arrow keys' : ' · drag'}</span>
        </div>
      ) : null}
    </>
  );
}
