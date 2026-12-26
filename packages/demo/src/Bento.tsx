import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import {
  Avatar,
  Badge,
  Bar,
  Connector,
  Count,
  Icon,
  Kbd,
  Stage,
  States,
  Text,
  Window,
  useReducedMotion,
} from './stageshow/kit';
import type { Act, Layout, Rect, Theme } from './stageshow/kit';
import './bento.css';

const STEP = 110;
const LEAD = 450;
const ROW_HEIGHT = 52;

type Beat = { on: boolean };
const before: Beat = { on: false };
const after: Beat = { on: true };
const beat = (i: number) => async (a: Act<Beat>) => {
  await a.wait(LEAD + i * STEP);
  await a.set({ on: true });
};

function Tile({
  kind,
  title,
  children,
  picture,
}: {
  kind: string;
  title: ReactNode;
  children?: ReactNode;
  picture?: ReactNode;
}) {
  return (
    <section className={`kb-tile kb-tile--${kind}`} data-crop>
      {title ? (
        <p className="kb-copy">
          {title} {children}
        </p>
      ) : (
        children
      )}
      {picture}
    </section>
  );
}

/** The picture slot's size, so each Stage is drawn 1:1 at whatever span its tile has. */
function usePictureSize() {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 340, height: 206 });
  useLayoutEffect(() => {
    const node = ref.current!;
    const measure = () => {
      const box = node.getBoundingClientRect();
      setSize({ width: Math.max(1, box.width), height: Math.max(1, box.height) });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return [ref, size] as const;
}

const FILLER_WIDTHS = [74, 58, 86, 64, 70, 52];

function Changes({ on, layout, rows }: { on: boolean; layout: Layout; rows: number }) {
  const wide = layout === 'wide';
  const list = (
    <div className="kb-ledger">
      {Array.from({ length: rows }, (_, i) =>
        i === 1 ? (
          <div key={i} className="kb-row" data-real>
            <span className="kb-row-icon">
              <Icon name="gear" size={14} filled />
            </span>
            <Text className="kb-row-name">border-radius</Text>
            <States
              value={on ? 'applied' : 'pending'}
              align={wide ? 'start' : 'end'}
              className="kb-status"
              states={{
                pending: (
                  <Badge tone="warning" className="kb-pill">
                    Pending
                  </Badge>
                ),
                applied: (
                  <Badge tone="success" className="kb-pill" icon={<Icon name="check" size={12} />}>
                    Applied
                  </Badge>
                ),
              }}
            />
            <Text className="kb-row-amount">12px</Text>
            <span className="kb-row-rest">
              <Bar w={64} h={6} tone={2} />
            </span>
          </div>
        ) : (
          <div key={i} className="kb-row">
            <Bar w={26} h={26} r={7} tone={2} />
            <Bar w={FILLER_WIDTHS[i % FILLER_WIDTHS.length]} h={6} tone={3} />
            <Bar w={62} h={22} r={11} tone={1} />
            <Bar w={38 + ((i * 7) % 12)} h={6} tone={3} className="kb-row-amount" />
            <span className="kb-row-rest">
              <Bar w={56 + ((i * 13) % 20)} h={6} tone={2} />
            </span>
          </div>
        )
      )}
    </div>
  );
  if (!wide) {
    return (
      <Window title="Changes" className="kb-window kb-window--compact" body={{ 'data-crop': '' }}>
        {list}
      </Window>
    );
  }
  return (
    <Window
      className="kb-window"
      body={{ 'data-crop': '' }}
      title="Changes"
      toolbar={
        <span className="kb-tools">
          <Bar w={54} h={24} r={7} tone={2} />
          <Bar w={24} h={24} r={7} tone={2} />
        </span>
      }
      sidebarWidth={156}
      sidebar={
        <nav className="kb-side">
          {[52, 70, 44, 58].map((w, i) => (
            <span key={i} className="kb-nav" data-active={i === 1 || undefined}>
              <Bar w={12} h={12} r={3} tone={i === 1 ? 4 : 2} />
              <Bar w={w} h={6} tone={i === 1 ? 4 : 2} />
            </span>
          ))}
        </nav>
      }
    >
      {list}
    </Window>
  );
}

function Diff({ theme }: { theme: Theme }) {
  const [picture, { width, height }] = usePictureSize();
  const layout = width < 600 ? 'compact' : 'wide';
  return (
    <Tile
      kind="hero"
      title={<b>Every edit, one diff.</b>}
      picture={
        <div ref={picture} className="kb-picture">
          <Stage<Beat>
            width={width}
            height={height}
            theme={theme}
            initial={before}
            poster={after}
            play="once"
            script={beat(0)}
            className="kb-stage"
          >
            {(s) => (
              <Changes on={s.on} layout={layout} rows={Math.max(5, Math.ceil(height / ROW_HEIGHT))} />
            )}
          </Stage>
        </div>
      }
    >
      Change the live page and PixelAgent patches the line it came from.
    </Tile>
  );
}

function useInView<T extends Element>(delay: number) {
  const ref = useRef<T>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    let timer = 0;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        observer.disconnect();
        timer = window.setTimeout(() => setSeen(true), delay);
      },
      { threshold: 0.4 }
    );
    observer.observe(ref.current!);
    return () => {
      observer.disconnect();
      clearTimeout(timer);
    };
  }, [delay]);
  return [ref, seen] as const;
}

function Budget() {
  const reduced = useReducedMotion();
  const [ref, seen] = useInView<HTMLDivElement>(LEAD + STEP);
  return (
    <Tile kind="stat" title={null}>
      <div ref={ref} className="kb-stat">
        <span className="kb-stat-lead">One Apply fits in</span>
        <span className="kb-stat-number">
          <Count value={seen || reduced ? 300 : 0} duration={1100} />
          <span className="kb-stat-unit"> tokens</span>
        </span>
        <span className="kb-stat-label">however many properties you changed.</span>
      </div>
    </Tile>
  );
}

function Undo({ theme }: { theme: Theme }) {
  const [picture, { width, height }] = usePictureSize();
  return (
    <Tile
      kind="keys"
      title={<b>Fifty steps back.</b>}
      picture={
        <div ref={picture} className="kb-picture">
          <Stage<Beat>
            width={width}
            height={height}
            theme={theme}
            initial={before}
            poster={after}
            play="once"
            script={beat(2)}
            className="kb-stage"
          >
            {(s) => <Kbd keys={['⌘', 'Z']} className="kb-keys" data-on={s.on || undefined} />}
          </Stage>
        </div>
      }
    >
      Every preview can be undone before it touches your code.
    </Tile>
  );
}

function Note({ theme }: { theme: Theme }) {
  const [picture, { width, height }] = usePictureSize();
  return (
    <Tile
      kind="note"
      title={<b>Leave a note on the page.</b>}
      picture={
        <div ref={picture} className="kb-picture">
          <Stage<Beat>
            width={width}
            height={height}
            theme={theme}
            initial={before}
            poster={after}
            play="once"
            script={beat(3)}
            className="kb-stage"
          >
            {(s) => (
              <div className="kb-request">
                <div className="kb-request-who">
                  <Avatar name="Dana" size={36} tone="accent" />
                  <span className="kb-request-text">
                    <Text className="kb-request-name">.hero-title</Text>
                    <Text className="kb-request-what">Tighten the line height</Text>
                  </span>
                </div>
                <div className="kb-request-actions">
                  <span className="kb-btn">Cancel</span>
                  <span className="kb-btn kb-btn--primary" data-on={s.on || undefined}>
                    <States
                      value={s.on ? 'done' : 'ask'}
                      states={{
                        ask: 'Add',
                        done: (
                          <>
                            <Icon name="check" size={14} /> Added
                          </>
                        ),
                      }}
                    />
                  </span>
                </div>
              </div>
            )}
          </Stage>
        </div>
      }
    >
      It reaches your agent with the selector attached.
    </Tile>
  );
}

const STYLING = ['Tailwind', 'CSS Modules', 'Inline'];

function Source({ theme }: { theme: Theme }) {
  const [picture, { width, height }] = usePictureSize();
  return (
    <Tile
      kind="source"
      title={<b>Patched where it lives.</b>}
      picture={
        <div ref={picture} className="kb-picture">
          <Stage<Beat>
            width={width}
            height={height}
            theme={theme}
            initial={before}
            poster={after}
            play="once"
            script={beat(4)}
            className="kb-stage"
          >
            {(s, rect) => {
              const right = (r: Rect) => ({ x: r.x + r.width, y: r.y + r.height / 2 });
              const left = (r: Rect) => ({ x: r.x, y: r.y + r.height / 2 });
              const to = rect('file');
              return (
                <>
                  <div className="kb-merchants">
                    {STYLING.map((name) => (
                      <span key={name} className="kb-merchant" data-target={`from-${name}`}>
                        <Text>{name}</Text>
                      </span>
                    ))}
                  </div>
                  <span className="kb-account" data-target="file" data-on={s.on || undefined}>
                    <span className="kb-account-code">Hero.tsx:42</span>
                    <Text>One patch</Text>
                  </span>
                  {to &&
                    STYLING.map((name, i) => {
                      const from = rect(`from-${name}`);
                      return from ? (
                        <Connector
                          key={name}
                          from={right(from)}
                          to={left(to)}
                          route="step"
                          show={s.on}
                          className={`kb-line kb-line--${i}`}
                        />
                      ) : null;
                    })}
                </>
              );
            }}
          </Stage>
        </div>
      }
    >
      Whatever styles the element, the change lands in your source.
    </Tile>
  );
}

/** A feature grid for PixelAgent itself, built on the stageshow kit, to resize tiles on. */
export function Bento({ theme }: { theme: Theme }) {
  return (
    <div className="site-bento">
      <div className="kb-grid">
        <Diff theme={theme} />
        <Budget />
        <Undo theme={theme} />
        <Note theme={theme} />
        <Source theme={theme} />
      </div>
    </div>
  );
}
