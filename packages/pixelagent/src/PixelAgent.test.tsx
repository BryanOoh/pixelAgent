/** @vitest-environment jsdom */
import { expect, it, vi } from 'vitest';
import { fireEvent, render, waitFor } from '@testing-library/react';
import { PixelAgent } from './PixelAgent';

vi.stubGlobal(
  'ResizeObserver',
  class {
    observe() {}
    disconnect() {}
  }
);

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
