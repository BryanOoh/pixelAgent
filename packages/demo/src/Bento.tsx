import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import './bento.css';

function Tile({ kind, title, note, children }: { kind: string; title: string; note?: string; children: ReactNode }) {
  return (
    <section className={`bx-tile bx-${kind}`}>
      <header className="bx-copy">
        <h3 className="bx-title">{title}</h3>
        {note ? <p className="bx-note">{note}</p> : null}
      </header>
      <div className="bx-art" aria-hidden="true">
        {children}
      </div>
    </section>
  );
}

function Hero() {
  return (
    <Tile kind="hero" title="Point at it. Change it." note="Select anything on the live page and edit it where it stands.">
      <div className="bx-select">
        <code className="bx-label bx-select-tag">button.cta</code>
        <span className="bx-select-target">Save changes</span>
        <i className="bx-handle" />
        <i className="bx-handle" />
        <i className="bx-handle" />
        <i className="bx-handle" />
        <code className="bx-label bx-select-size">248 × 64</code>
        <svg className="bx-cursor" viewBox="0 0 24 24">
          <path d="M5 3l14 8-6.2 1.6L9.6 19z" />
        </svg>
      </div>
    </Tile>
  );
}

const BUDGET = 300;
const BUDGET_ROLL_MS = 1100;

function Budget() {
  const ref = useRef<HTMLDivElement>(null);
  const [value, setValue] = useState(0);
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setValue(BUDGET);
      return;
    }
    let frame = 0;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        observer.disconnect();
        const start = performance.now();
        const tick = (now: number) => {
          const t = Math.min(1, (now - start) / BUDGET_ROLL_MS);
          setValue(Math.round(BUDGET * (1 - (1 - t) ** 3)));
          if (t < 1) frame = requestAnimationFrame(tick);
        };
        frame = requestAnimationFrame(tick);
      },
      { threshold: 0.4 }
    );
    observer.observe(ref.current!);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, []);
  return (
    <Tile kind="stat" title="Tokens per Apply">
      <code className="bx-label">at most</code>
      <div ref={ref} className="bx-number">
        {value}
      </div>
    </Tile>
  );
}

const UNDO_LAYERS = [0, 1, 2, 3, 4, 5];

function Undo() {
  return (
    <Tile kind="undo" title="50 steps back">
      {UNDO_LAYERS.map((i) => (
        <span key={i} className="bx-layer" style={{ '--i': i } as CSSProperties}>
          {i === UNDO_LAYERS.length - 1 ? <code className="bx-label">state 50</code> : null}
        </span>
      ))}
    </Tile>
  );
}

function Keys() {
  return (
    <Tile kind="keys" title="Undo like anywhere else">
      <kbd className="bx-key">⌘</kbd>
      <kbd className="bx-key">Z</kbd>
    </Tile>
  );
}

const DIFF_LINES = [
  ['', '<button'],
  ['−', '  className="rounded-md"'],
  ['+', '  className="rounded-xl"'],
  ['', '>'],
  ['', '  Save changes'],
  ['', '</button>'],
];

function Diff() {
  return (
    <Tile kind="diff" title="One diff, not a rewrite">
      <code className="bx-label">Button.tsx</code>
      {DIFF_LINES.map(([sign, text], i) => (
        <code key={i} className="bx-code" data-sign={sign || undefined}>
          <span className="bx-code-n">{sign}</span>
          {text}
        </code>
      ))}
    </Tile>
  );
}

const INSTANCE_COLUMNS = 9;
const INSTANCES = Array.from({ length: INSTANCE_COLUMNS * 8 }, (_, i) => i);
const PICKED_INSTANCE = INSTANCE_COLUMNS + 1;

function Scope() {
  return (
    <Tile kind="scope" title="This one, or all of them">
      <div className="bx-dots" style={{ '--cols': INSTANCE_COLUMNS } as CSSProperties}>
        {INSTANCES.map((i) => (
          <i key={i} className="bx-dot" data-on={i === PICKED_INSTANCE || undefined} />
        ))}
      </div>
    </Tile>
  );
}

const SOURCE_LINES = [
  '<h1',
  '  className="hero-title"',
  '>',
  '  Ship it today',
  '</h1>',
  '<p className="hero-lede">',
  '  One diff to your agent.',
  '</p>',
  '<Button variant="cta">',
  '  Save changes',
  '</Button>',
];
const SOURCE_FIRST_LINE = 41;
const SOURCE_PATCHED_LINE = 42;

function Source() {
  return (
    <Tile kind="source" title="Lands on the right line">
      <code className="bx-label">Hero.tsx</code>
      {SOURCE_LINES.map((text, i) => (
        <code key={i} className="bx-code" data-on={SOURCE_FIRST_LINE + i === SOURCE_PATCHED_LINE || undefined}>
          <span className="bx-code-n">{SOURCE_FIRST_LINE + i}</span>
          {text}
        </code>
      ))}
    </Tile>
  );
}

function Annotate() {
  return (
    <Tile kind="pin" title="Notes your agent can read">
      <span className="bx-el">
        Ship it today
        <i className="bx-marker">1</i>
      </span>
      <code className="bx-bubble">
        <span>.hero-title</span> | "Tighten the line height"
      </code>
      <span className="bx-el bx-el--pill">
        Save changes
        <i className="bx-marker">2</i>
      </span>
      <code className="bx-bubble">
        <span>button.cta</span> | "Full width on mobile"
      </code>
    </Tile>
  );
}

function Viewports() {
  return (
    <Tile kind="views" title="Desktop and mobile">
      <span className="bx-screen bx-screen--desk">
        <code className="bx-label">1440</code>
        <i />
      </span>
      <span className="bx-screen bx-screen--phone">
        <code className="bx-label">390</code>
        <i />
      </span>
    </Tile>
  );
}

/** A dark feature grid for PixelAgent itself, drawn in the tool's own marks, to resize tiles on. */
export function Bento() {
  return (
    <div className="site-bento">
      <div className="bx-grid">
        <Hero />
        <Budget />
        <Undo />
        <Keys />
        <Scope />
        <Source />
        <Diff />
        <Annotate />
        <Viewports />
      </div>
    </div>
  );
}
