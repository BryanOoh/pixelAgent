/** @vitest-environment jsdom */
import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { PixelAgent } from './PixelAgent';

afterEach(cleanup);

vi.stubGlobal(
  'ResizeObserver',
  class {
    observe() {}
    disconnect() {}
  }
);
vi.stubGlobal('matchMedia', () => ({
  matches: false,
  addEventListener() {},
  removeEventListener() {},
}));

it('lets a click through to the page while Alt is held, and picks again on release', async () => {
  const onHostClick = vi.fn();
  const hostButton = document.createElement('button');
  Object.defineProperty(hostButton, 'innerText', { value: 'Open menu' });
  hostButton.addEventListener('click', onHostClick);
  document.body.append(hostButton);
  document.elementsFromPoint = () => [hostButton];

  const { getByRole, queryByRole } = render(<PixelAgent />);
  fireEvent.click(getByRole('button', { name: 'Annotate' }));

  fireEvent.keyDown(window, { key: 'Alt' });
  const passed = fireEvent.click(hostButton, { altKey: true });
  expect(onHostClick).toHaveBeenCalledTimes(1);
  expect(passed).toBe(true);
  expect(queryByRole('dialog', { name: 'Add annotation' })).toBeNull();

  const linkClicks: boolean[] = [];
  const link = document.createElement('a');
  link.href = '#tab';
  link.addEventListener('click', (e) => linkClicks.push(e.altKey));
  document.body.append(link);
  expect(fireEvent.click(link, { altKey: true })).toBe(false);
  expect(linkClicks).toEqual([false]);

  fireEvent.keyUp(window, { key: 'Alt' });
  fireEvent.click(hostButton);
  expect(onHostClick).toHaveBeenCalledTimes(1);
  expect(getByRole('dialog', { name: 'Add annotation' })).toBeTruthy();

  hostButton.remove();
  await waitFor(() => expect(queryByRole('dialog', { name: 'Add annotation' })).toBeNull());
});

it('switches mode straight from the toolbar, without closing first', () => {
  const { getByRole, queryByRole } = render(<PixelAgent />);
  const pressed = (name: string) => getByRole('button', { name }).getAttribute('aria-pressed');

  fireEvent.click(getByRole('button', { name: 'Annotate' }));
  expect(pressed('Annotate')).toBe('true');
  expect(getByRole('combobox', { name: 'Capture mode' })).toBeTruthy();

  fireEvent.click(getByRole('button', { name: 'Edit' }));
  expect(pressed('Edit')).toBe('true');
  expect(pressed('Annotate')).toBe('false');
  expect(queryByRole('combobox', { name: 'Capture mode' })).toBeNull();

  fireEvent.click(getByRole('button', { name: 'Close' }));
  expect(pressed('Edit')).toBe('false');

  const chrome = () =>
    document.querySelector('[data-pixelagent-toolbar-portal]')?.getAttribute('data-pa-chrome');
  const before = chrome();
  fireEvent.click(getByRole('button', { name: 'PixelAgent settings' }));
  expect(getByRole('note').textContent).toContain('Apply only copies to the clipboard');
  fireEvent.click(getByRole('button', { name: before === 'dim' ? /^Frosted glass/ : /^Dim glass/ }));
  expect(chrome()).toBe(before === 'dim' ? 'frost' : 'dim');
});

it('renders nothing on the server and hydrates without a mismatch', async () => {
  const container = document.createElement('div');
  document.body.append(container);
  container.innerHTML = renderToString(<PixelAgent />);
  expect(container.innerHTML).toBe('');

  const onRecoverableError = vi.fn();
  const root = await act(async () => hydrateRoot(container, <PixelAgent />, { onRecoverableError }));
  expect(onRecoverableError).not.toHaveBeenCalled();
  expect(document.querySelector('[data-pixelagent-toolbar-portal]')).not.toBeNull();

  act(() => root.unmount());
  container.remove();
});

it('adds its stylesheet when it mounts, not when the module is imported', () => {
  document.getElementById('pixelagent-base-styles')?.remove();
  vi.resetModules();
  return import('./PixelAgent').then(({ PixelAgent: Fresh }) => {
    expect(document.getElementById('pixelagent-base-styles')).toBeNull();
    render(<Fresh />);
    expect(document.getElementById('pixelagent-base-styles')).not.toBeNull();
  });
});
