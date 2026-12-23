/** @vitest-environment jsdom */
import { expect, it } from 'vitest';
import { act, fireEvent, renderHook } from '@testing-library/react';
import { useInteractKey } from './useInteractKey';

it('is held between Alt keydown and keyup, and lets go when the window loses focus', () => {
  const { result } = renderHook(() => useInteractKey());
  expect(result.current).toBe(false);

  act(() => void fireEvent.keyDown(window, { key: 'Alt' }));
  expect(result.current).toBe(true);
  act(() => void fireEvent.keyUp(window, { key: 'Alt' }));
  expect(result.current).toBe(false);

  act(() => void fireEvent.keyDown(window, { key: 'Alt' }));
  act(() => void fireEvent.blur(window));
  expect(result.current).toBe(false);

  act(() => void fireEvent.keyDown(window, { key: 'Alt' }));
  act(() => void fireEvent(document, new Event('visibilitychange')));
  expect(result.current).toBe(false);
});

it('ignores the key while disabled', () => {
  const { result } = renderHook(() => useInteractKey(false));
  act(() => void fireEvent.keyDown(window, { key: 'Alt' }));
  expect(result.current).toBe(false);
});
