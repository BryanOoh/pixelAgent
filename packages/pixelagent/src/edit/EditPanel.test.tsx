/** @vitest-environment jsdom */
import { expect, it, vi } from 'vitest';
import { fireEvent, render } from '@testing-library/react';
import { EditPanel } from './EditPanel';

vi.stubGlobal(
  'ResizeObserver',
  class {
    observe() {}
    disconnect() {}
  }
);

it('opens one section at a time from the rail and closes it on a second click', async () => {
  const target = document.createElement('p');
  Object.defineProperty(target, 'innerText', { value: 'Hello' });
  document.body.append(target);

  const { findByRole, getByRole, queryByRole } = render(
    <EditPanel
      selectedElement={target}
      hoveredElement={null}
      onSelectElement={() => {}}
      onHoverElement={() => {}}
      targetScope="this-instance"
      onTargetScopeChange={() => {}}
      elementState="normal"
      onElementStateChange={() => {}}
      onApply={async () => ({ applied: false })}
      applyStatus={null}
      isToolbarTarget={() => true}
    />
  );

  await findByRole('heading', { name: 'Content' });

  fireEvent.click(getByRole('button', { name: 'Layout' }));
  expect(getByRole('heading', { name: 'Layout' })).toBeTruthy();
  expect(queryByRole('heading', { name: 'Content' })).toBeNull();

  fireEvent.click(getByRole('button', { name: 'Layout' }));
  expect(queryByRole('heading')).toBeNull();
});

it('lets a click through to the page while Alt is held instead of selecting', () => {
  const onHostClick = vi.fn();
  const onSelectElement = vi.fn();
  const hostButton = document.createElement('button');
  hostButton.addEventListener('click', onHostClick);
  document.body.append(hostButton);
  document.elementsFromPoint = () => [hostButton];

  render(
    <EditPanel
      selectedElement={null}
      hoveredElement={null}
      onSelectElement={onSelectElement}
      onHoverElement={() => {}}
      targetScope="this-instance"
      onTargetScopeChange={() => {}}
      elementState="normal"
      onElementStateChange={() => {}}
      onApply={async () => ({ applied: false })}
      applyStatus={null}
      isToolbarTarget={() => false}
    />
  );

  fireEvent.keyDown(window, { key: 'Alt' });
  fireEvent.click(hostButton, { altKey: true });
  expect(onHostClick).toHaveBeenCalledTimes(1);
  expect(onSelectElement).not.toHaveBeenCalled();

  fireEvent.keyUp(window, { key: 'Alt' });
  fireEvent.click(hostButton);
  expect(onHostClick).toHaveBeenCalledTimes(1);
  expect(onSelectElement).toHaveBeenCalledWith(hostButton);
});
