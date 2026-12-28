import { useEffect, useState } from 'react';

const INTERACT_KEY = 'Alt';

export const INTERACT_KEY_LABEL =
  typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)
    ? '⌥ Option'
    : 'Alt';

/**
 * Browsers read Alt+click on a link as "download", and router links skip
 * client navigation on any modified click. Replace such a click with the same
 * click minus the modifier so a link behaves as it would with PixelAgent off.
 */
export function forwardLinkClick(e: MouseEvent): void {
  if (!e.altKey || !(e.target instanceof Element) || !e.target.closest('a[href]')) return;
  e.preventDefault();
  e.stopPropagation();
  e.target.dispatchEvent(
    new MouseEvent('click', {
      bubbles: true,
      cancelable: true,
      composed: true,
      view: e.view,
      detail: e.detail,
      button: e.button,
      clientX: e.clientX,
      clientY: e.clientY,
      screenX: e.screenX,
      screenY: e.screenY,
    })
  );
}

/**
 * True while the reviewer holds the interact key. Picking stands down for as
 * long as it is held so clicks reach the host page. `keyup` never arrives if
 * the window loses focus with the key down, so blur and tab-hide release it.
 */
export function useInteractKey(enabled = true): boolean {
  const [held, setHeld] = useState(false);

  useEffect(() => {
    if (!enabled) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === INTERACT_KEY) setHeld(true);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === INTERACT_KEY) setHeld(false);
    };
    const release = () => setHeld(false);

    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    window.addEventListener('blur', release);
    document.addEventListener('visibilitychange', release);

    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp, true);
      window.removeEventListener('blur', release);
      document.removeEventListener('visibilitychange', release);
      setHeld(false);
    };
  }, [enabled]);

  return held;
}
