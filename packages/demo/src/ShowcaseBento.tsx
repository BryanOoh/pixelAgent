import type { CSSProperties, ReactNode } from 'react';
import './showcase-bento.css';

function Tile({ kind, title, children }: { kind: string; title?: string; children: ReactNode }) {
  return (
    <section className={`sb-tile sb-${kind}`}>
      {title ? <h3 className="sb-title">{title}</h3> : null}
      <div className="sb-art" aria-hidden="true">
        {children}
      </div>
    </section>
  );
}

function Hero() {
  return (
    <Tile kind="hero">
      <div className="sb-brand">
        <p className="sb-wordmark">
          <svg viewBox="0 0 24 24">
            <rect x="3" y="14" width="4" height="4" />
            <path d="M7 5h12v12L7 5z" />
          </svg>
          PixelAgent
        </p>
        <p className="sb-tagline">Point at it. Change it.</p>
      </div>
      <div className="sb-pick">
        <code className="sb-chip sb-chip--name">button.cta</code>
        <span className="sb-cta">Save changes</span>
        {['0 0', '100% 0', '0 100%', '100% 100%'].map((at) => {
          const [left, top] = at.split(' ');
          return <i key={at} className="sb-knob" style={{ left, top }} />;
        })}
        <code className="sb-chip sb-chip--size">248 × 64</code>
        <svg className="sb-cursor" viewBox="0 0 24 24">
          <path d="M5 3v15l4-3.6 2.8 6.6 2.6-1.1-2.8-6.5 5.4-.3z" />
        </svg>
      </div>
    </Tile>
  );
}

function Tokens() {
  return (
    <Tile kind="tokens" title="Tokens per Apply">
      <span className="sb-atmost">at most</span>
      <b className="sb-count">300</b>
    </Tile>
  );
}

function Steps() {
  return (
    <Tile kind="steps" title="50 steps back">
      <div className="sb-stack">
        {[0, 1, 2, 3, 4].map((i) => (
          <i key={i} style={{ '--i': i } as CSSProperties}>
            {i === 4 ? 'state 50' : null}
          </i>
        ))}
      </div>
    </Tile>
  );
}

function Keys() {
  return (
    <Tile kind="keys" title="Undo like anywhere">
      <kbd className="sb-key">⌘</kbd>
      <kbd className="sb-key">Z</kbd>
    </Tile>
  );
}

function Scope() {
  return (
    <Tile kind="scope" title="This one, or all of them">
      <div className="sb-dots">
        {Array.from({ length: 18 }, (_, i) => (
          <i key={i} data-on={i === 7 || undefined} />
        ))}
      </div>
    </Tile>
  );
}

function Diff() {
  return (
    <Tile kind="diff" title="One diff, not a rewrite">
      <div className="sb-code">
        <span className="sb-file">Button.tsx</span>
        <span>{'<button'}</span>
        <span data-sign="-">className="rounded-md"</span>
        <span data-sign="+">className="rounded-xl"</span>
        <span>{'>'}</span>
      </div>
    </Tile>
  );
}

const SOURCE = [
  [41, '<h1'],
  [42, '  className="hero-title"'],
  [43, '>'],
  [44, '  Ship it today'],
  [45, '</h1>'],
] as const;

function Source() {
  return (
    <Tile kind="source" title="Lands on the right line">
      <div className="sb-code">
        <span className="sb-file">Hero.tsx</span>
        {SOURCE.map(([number, text]) => (
          <span key={number} data-hit={number === 42 || undefined}>
            <i>{number}</i>
            {text}
          </span>
        ))}
      </div>
    </Tile>
  );
}

function Notes() {
  return (
    <Tile kind="notes" title="Notes agents can read">
      <span className="sb-marked">
        Ship it today
        <b>1</b>
      </span>
      <code className="sb-quote">
        .hero-title |<br />
        "Tighten the line height"
      </code>
    </Tile>
  );
}

function Viewports() {
  return (
    <Tile kind="viewports" title="Desktop and mobile">
      <div className="sb-screens">
        <span className="sb-screen">
          <code>1440</code>
          <i />
        </span>
        <span className="sb-screen sb-screen--phone">
          <code>390</code>
          <i />
        </span>
      </div>
    </Tile>
  );
}

export function ShowcaseBento() {
  return (
    <div className="site-showcase-bento">
      <div className="sb-grid">
        <Hero />
        <Tokens />
        <Steps />
        <Keys />
        <Scope />
        <Diff />
        <Source />
        <Notes />
        <Viewports />
      </div>
    </div>
  );
}
