import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';

const DOCK_ITEMS = ['A', 'E', 'P', 'H', 'S'];
const PHOTOS = ['dunes', 'glacier', 'harbor', 'ridge'];
const RING_PHOTOS = [...PHOTOS, ...PHOTOS];
const MARQUEE_ITEMS = ['Vite', 'Next.js', 'Remix', 'Tailwind', 'CSS Modules', 'MCP'];

export function MotionLab() {
  const reveal = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    const el = reveal.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      ([entry]) => el.toggleAttribute('data-shown', entry.isIntersecting),
      { threshold: 0.6 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <div className="lab">
      <Tile name="Glow card" tryIt="Hold hover, then Variables: --lift">
        <article className="lab-glow">Weekly report</article>
      </Tile>

      <Tile name="Arrow reveal" tryIt="Hold hover; four transitions">
        <button type="button" className="lab-arrow">
          <span className="lab-arrow-icon" aria-hidden="true">
            <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
              <path d="M3 8h10M9 4l4 4-4 4" />
            </svg>
          </span>
          Get started
        </button>
      </Tile>

      <Tile name="Link underline" tryIt="Easing preset on background-size">
        <nav className="lab-links" aria-label="Sample links">
          <a href="#" className="lab-link">
            Work
          </a>
          <a href="#" className="lab-link">
            Writing
          </a>
          <a href="#" className="lab-link">
            About
          </a>
        </nav>
      </Tile>

      <Tile name="Image reveal" tryIt="Hold hover, select the caption">
        <figure className="lab-shot">
          <img className="lab-shot-img" src="/photos/harbor.svg" alt="Harbor at dusk" />
          <figcaption className="lab-shot-caption">Harbor at dusk</figcaption>
        </figure>
      </Tile>

      <Tile name="Expanding bars" tryIt="Scope All; widen and dim apart">
        <div className="lab-bars">
          {[...PHOTOS, 'dunes'].map((photo, index) => (
            <span
              key={index}
              className="lab-bar"
              style={{ backgroundImage: `url(/photos/${photo}.svg)` }}
            />
          ))}
        </div>
      </Tile>

      <Tile name="Dock" tryIt="Scope All, hold hover, overshoot">
        <div className="lab-dock" role="toolbar" aria-label="Sample dock">
          {DOCK_ITEMS.map((item) => (
            <button key={item} type="button" className="lab-dock-item">
              {item}
            </button>
          ))}
        </div>
      </Tile>

      <Tile name="Press" tryIt="State Active, hold it, change scale">
        <button type="button" className="lab-press">
          Press and hold
        </button>
      </Tile>

      <Tile name="Ripple" tryIt="Press it; State Active, Replay">
        <button type="button" className="lab-ripple">
          Tap me
        </button>
      </Tile>

      <Tile name="Switch" tryIt="Click the thumb: overshoot easing">
        <label className="lab-switch">
          <input type="checkbox" aria-label="Notifications" />
          <span className="lab-switch-thumb" />
        </label>
      </Tile>

      <Tile name="Focus ring" tryIt="State Focus, hold it, edit the ring">
        <input
          className="lab-field"
          type="email"
          placeholder="you@example.com"
          aria-label="Email"
        />
      </Tile>

      <Tile name="Blur-in headline" tryIt="Replay; drag the curve, lower Speed">
        <p className="lab-blur-in">Ship the details</p>
      </Tile>

      <Tile name="Scroll reveal" tryIt="Scroll out and back to rerun">
        <p ref={reveal} className="lab-reveal">
          Revealed on scroll
        </p>
      </Tile>

      <Tile name="Toast" tryIt="Replay; lower Speed to watch it land">
        <div className="lab-toast" role="status">
          <span className="lab-toast-dot" aria-hidden="true" />
          Changes applied
        </div>
      </Tile>

      <Tile name="Text morph" tryIt="Loop length; the curve shapes the melt">
        <p className="lab-morph" aria-label="Design, Adjust, Ship">
          <span className="lab-morph-word" aria-hidden="true" />
          <svg width="0" height="0" aria-hidden="true">
            <filter id="lab-goo">
              <feColorMatrix values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 255 -100" />
            </filter>
          </svg>
        </p>
      </Tile>

      <Tile name="Shimmer text" tryIt="Variables: --sheen-speed">
        <p className="lab-sheen">Generating response…</p>
      </Tile>

      <Tile name="Border beam" tryIt="Loop duration, or Speed 0.5×">
        <button type="button" className="lab-beam">
          Upgrade to Pro
        </button>
      </Tile>

      <Tile name="Round carousel" tryIt="Easing shapes every step; try overshoot">
        <div className="lab-ring" aria-hidden="true">
          {RING_PHOTOS.map((photo, index) => (
            <span
              key={index}
              className="lab-ring-card"
              style={{ backgroundImage: `url(/photos/${photo}.svg)` }}
            />
          ))}
        </div>
      </Tile>

      <Tile name="Marquee" tryIt="Variables: --marquee-speed">
        <div className="lab-marquee">
          <ul className="lab-marquee-track">
            {[...MARQUEE_ITEMS, ...MARQUEE_ITEMS].map((item, index) => (
              <li key={index} aria-hidden={index >= MARQUEE_ITEMS.length || undefined}>
                {item}
              </li>
            ))}
          </ul>
        </div>
      </Tile>

      <Tile name="Skeleton" tryIt="Loop duration and easing">
        <div className="lab-skeleton" aria-hidden="true">
          <span className="lab-skeleton-line" />
          <span className="lab-skeleton-line" />
          <span className="lab-skeleton-line" />
        </div>
      </Tile>

      <Tile name="Aurora" tryIt="Variables: --aurora-speed">
        <div className="lab-aurora" aria-hidden="true" />
      </Tile>
    </div>
  );
}

function Tile({ name, tryIt, children }: { name: string; tryIt: string; children: ReactNode }) {
  return (
    <section className="lab-tile">
      <div className="lab-stage">{children}</div>
      <h3 className="lab-tile-name">{name}</h3>
      <p className="lab-tile-try">{tryIt}</p>
    </section>
  );
}
