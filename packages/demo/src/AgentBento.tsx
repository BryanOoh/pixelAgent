import type { ReactNode } from 'react';
import './agent-bento.css';

function Tile({ kind, title, note, children }: { kind: string; title: string; note: string; children: ReactNode }) {
  return (
    <section className={`bx-tile bx-${kind}`}>
      <div className="bx-art" aria-hidden="true">
        {children}
      </div>
      <header className="bx-copy">
        <h3 className="bx-title">
          <svg className="bx-title-mark" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 3 3 8l9 5 9-5-9-5ZM3 12l9 5 9-5M3 16l9 5 9-5" />
          </svg>
          {title}
        </h3>
        <p className="bx-note">{note}</p>
      </header>
    </section>
  );
}

const MODES = ['Ask first', 'Plan only', 'Auto-edit'];
const PICKED_MODE = 'Auto-edit';

function Prompt() {
  return (
    <Tile
      kind="prompt"
      title="Ask in plain words"
      note="Describe the change. The agent finds where it lives and how far it may go."
    >
      <div className="bx-ask">
        <div className="bx-bar bx-glass" data-focus>
          <span className="bx-bar-text">
            Make the CTA full width on mobile
            <i className="bx-caret" />
          </span>
          <span className="bx-pill">+</span>
          <span className="bx-pill">Hero.tsx</span>
          <span className="bx-pill bx-pill--open">{PICKED_MODE}</span>
          <svg className="bx-send" viewBox="0 0 24 24">
            <path d="M12 18V7M7 11.5 12 6.5l5 5" />
          </svg>
        </div>
        <div className="bx-menu bx-glass">
          {MODES.map((mode) => (
            <span key={mode} className="bx-menu-item" data-on={mode === PICKED_MODE || undefined}>
              {mode}
            </span>
          ))}
          <svg className="bx-cursor" viewBox="0 0 24 24">
            <path d="M5 3l14 8-6.2 1.6L9.6 19z" />
          </svg>
        </div>
      </div>
    </Tile>
  );
}

const TOOLS = [
  ['git', 22, 18, 'M43 44V18H22'],
  ['shell', 78, 18, 'M57 44V18H78'],
  ['files', 12, 50, 'M40 50H12'],
  ['browser', 88, 50, 'M60 50H88'],
  ['tests', 22, 82, 'M43 56V82H22'],
  ['deploy', 78, 82, 'M57 56V82H78'],
] as const;

function Tools() {
  return (
    <Tile kind="tools" title="Works across your tools" note="Git, the shell, your files and the browser, from one place.">
      <svg className="bx-wires" viewBox="0 0 100 100" preserveAspectRatio="none">
        {TOOLS.map(([name, , , path]) => (
          <path key={name} d={path} />
        ))}
      </svg>
      <span className="bx-core bx-glass" data-focus>
        <code>›_</code>
      </span>
      {TOOLS.map(([name, x, y]) => (
        <code key={name} className="bx-node bx-glass" style={{ left: `${x}%`, top: `${y}%` }}>
          {name}
        </code>
      ))}
    </Tile>
  );
}

const STEPS = [
  [2, 'Read Hero.tsx'],
  [1, 'Found the CTA in Button.tsx'],
  [0, 'Making the button full width'],
  [1, 'Run the tests'],
  [2, 'Open a pull request'],
] as const;

function Work() {
  return (
    <Tile kind="work" title="Shows its work" note="Every step is on screen as it happens, so you can stop it early.">
      {STEPS.map(([depth, text]) => (
        <span
          key={text}
          className={depth ? 'bx-step' : 'bx-step bx-glass'}
          data-depth={depth || undefined}
          data-focus={!depth || undefined}
        >
          {text}
        </span>
      ))}
    </Tile>
  );
}

const COMMANDS = [
  ['git push', 'Publish the branch', 'Allow'],
  ['npm test', 'Run the test suite', 'Allowed'],
  ['rm -rf dist', 'Delete the build output', 'Ask'],
  ['vercel deploy', 'Ship to production', 'Ask'],
];

function Guard() {
  return (
    <Tile kind="guard" title="Asks before it's risky" note="Pushing, deleting and deploying wait for your yes.">
      {COMMANDS.map(([command, what, answer], i) => (
        <span key={command} className="bx-row bx-glass" data-focus={i === 0 || undefined} data-depth={i || undefined}>
          <code className="bx-row-mark">$</code>
          <span className="bx-row-text">
            <code>{command}</code>
            <small>{what}</small>
          </span>
          <span className="bx-row-answer">{answer}</span>
        </span>
      ))}
    </Tile>
  );
}

const FILE_LINES = ['<h1 className="hero-title">', '  Ship it today', '</h1>', '<Button variant="cta">', '  Save changes', '</Button>'];

function Diff() {
  return (
    <Tile kind="diff" title="A diff, not a rewrite" note="Only the lines that change, ready to review.">
      <div className="bx-file bx-glass">
        <code className="bx-file-name">Hero.tsx</code>
        {FILE_LINES.map((line) => (
          <code key={line}>{line}</code>
        ))}
      </div>
      <div className="bx-patch bx-glass" data-focus>
        <code className="bx-patch-name">
          Button.tsx <b data-sign="+">+1</b> <b data-sign="−">−1</b>
        </code>
        <code data-sign="−">− className="w-auto"</code>
        <code data-sign="+">+ className="w-full"</code>
      </div>
    </Tile>
  );
}

/** A dark feature grid for a coding agent, each tile a lit fragment of its interface, to resize tiles on. */
export function AgentBento() {
  return (
    <div className="site-agent-bento">
      <div className="bx-grid">
        <Prompt />
        <Tools />
        <Work />
        <Guard />
        <Diff />
      </div>
    </div>
  );
}
