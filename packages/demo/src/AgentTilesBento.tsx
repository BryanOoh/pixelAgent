import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import './agent-tiles-bento.css';

function Tile({ kind, title, note, children }: { kind: string; title: string; note?: string; children: ReactNode }) {
  return (
    <section className={`bx-tile bx-${kind}`}>
      <div className="bx-art" aria-hidden="true">
        {children}
      </div>
      <header className="bx-copy">
        <h3 className="bx-title">{title}</h3>
        {note ? <p className="bx-note">{note}</p> : null}
      </header>
    </section>
  );
}

function Hero() {
  return (
    <Tile kind="hero" title="Say what to change." note="An agent that reads the code, makes the edit and shows its work.">
      <div className="bx-prompt">
        <span className="bx-prompt-text">
          Make the CTA full width on mobile
          <i className="bx-caret" />
        </span>
        <code className="bx-label bx-chip">Hero.tsx</code>
        <code className="bx-label bx-chip">Button.tsx</code>
        <svg className="bx-send" viewBox="0 0 24 24">
          <path d="M12 18V7M7 11.5L12 6.5l5 5" />
        </svg>
      </div>
    </Tile>
  );
}

const PLAN_STEPS = [
  ['done', 'Read Hero.tsx'],
  ['done', 'Edit Button.tsx'],
  ['run', 'Run tests'],
  ['todo', 'Open pull request'],
];

function Plan() {
  return (
    <Tile kind="plan" title="Plans, then acts">
      {PLAN_STEPS.map(([state, text]) => (
        <span key={text} className="bx-step" data-state={state}>
          {text}
        </span>
      ))}
    </Tile>
  );
}

const TOOLS = [
  ['git', 17, 22],
  ['shell', 80, 20],
  ['files', 19, 80],
  ['browser', 78, 82],
] as const;

function Tools() {
  return (
    <Tile kind="tools" title="Works with your tools">
      <i className="bx-rings" />
      <code className="bx-core">›_</code>
      {TOOLS.map(([name, x, y]) => (
        <code key={name} className="bx-label bx-chip bx-tool" style={{ left: `${x}%`, top: `${y}%` }}>
          {name}
        </code>
      ))}
    </Tile>
  );
}

const CONTEXT_USED = 38;
const CONTEXT_ROLL_MS = 1100;

function Context() {
  const ref = useRef<HTMLDivElement>(null);
  const [value, setValue] = useState(0);
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setValue(CONTEXT_USED);
      return;
    }
    let frame = 0;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        observer.disconnect();
        const start = performance.now();
        const tick = (now: number) => {
          const t = Math.min(1, (now - start) / CONTEXT_ROLL_MS);
          setValue(Math.round(CONTEXT_USED * (1 - (1 - t) ** 3)));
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
    <Tile kind="stat" title="Watches its context">
      <code className="bx-label">context used</code>
      <div ref={ref} className="bx-number">
        {value}
        <small>%</small>
      </div>
      <i className="bx-meter" style={{ '--fill': `${value}%` } as CSSProperties} />
    </Tile>
  );
}

const MEMORY_LAYERS = [0, 1, 2, 3, 4];

function Memory() {
  return (
    <Tile kind="memory" title="Remembers the project">
      {MEMORY_LAYERS.map((i) => (
        <span key={i} className="bx-layer" style={{ '--i': i } as CSSProperties}>
          {i === MEMORY_LAYERS.length - 1 ? <code className="bx-label">notes.md</code> : null}
        </span>
      ))}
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
    <Tile kind="source" title="Finds the right line">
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

const DIFF_LINES = [
  ['', '<button'],
  ['−', '  className="w-auto"'],
  ['+', '  className="w-full sm:w-auto"'],
  ['', '>'],
  ['', '  Save changes'],
  ['', '</button>'],
];

function Diff() {
  return (
    <Tile kind="diff" title="Shows the diff before it lands">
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

function Ask() {
  return (
    <Tile kind="ask" title="Asks before it pushes">
      <div className="bx-card">
        <code className="bx-label">wants to run</code>
        <code className="bx-cmd">git push</code>
        <span className="bx-btns">
          <span className="bx-btn">Deny</span>
          <span className="bx-btn bx-btn--go">Allow</span>
        </span>
      </div>
    </Tile>
  );
}

const AGENT_COLUMNS = 9;
const AGENTS = Array.from({ length: AGENT_COLUMNS * 8 }, (_, i) => i);
const RUNNING_AGENTS = [AGENT_COLUMNS * 2 + 3, AGENT_COLUMNS * 3 + 5, AGENT_COLUMNS * 4 + 4];

function Fleet() {
  return (
    <Tile kind="fleet" title="Runs a few at once">
      <div className="bx-dots" style={{ '--cols': AGENT_COLUMNS } as CSSProperties}>
        {AGENTS.map((i) => (
          <i key={i} className="bx-dot" data-on={RUNNING_AGENTS.includes(i) || undefined} />
        ))}
      </div>
    </Tile>
  );
}

/** The coding agent's feature grid as nine small tiles in two rows, to resize tiles on. */
export function AgentTilesBento() {
  return (
    <div className="site-agent-tiles-bento">
      <div className="bx-grid">
        <Hero />
        <Plan />
        <Tools />
        <Context />
        <Memory />
        <Source />
        <Diff />
        <Ask />
        <Fleet />
      </div>
    </div>
  );
}
