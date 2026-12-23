/** @vitest-environment jsdom */
import { expect, it, vi } from 'vitest';
import { fireEvent, render } from '@testing-library/react';
import { labelWithoutTag, tagOfLabel } from '../ui/ElementLabel';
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
      onDeactivate={() => {}}
    />
  );

  await findByRole('heading', { name: 'Content' });

  fireEvent.click(getByRole('button', { name: 'Layout' }));
  expect(getByRole('heading', { name: 'Layout' })).toBeTruthy();
  expect(queryByRole('heading', { name: 'Content' })).toBeNull();

  fireEvent.click(getByRole('button', { name: 'Layout' }));
  expect(queryByRole('heading')).toBeNull();
});

it('exits on Escape from the empty state', () => {
  const onDeactivate = vi.fn();
  const { getByText } = render(
    <EditPanel
      selectedElement={null}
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
      onDeactivate={onDeactivate}
    />
  );

  expect(getByText('Pick an element')).toBeTruthy();
  fireEvent.keyDown(window, { key: 'Escape' });
  expect(onDeactivate).toHaveBeenCalledOnce();
});

it('drops the tag from an element label, since the tag has its own chip', () => {
  expect(labelWithoutTag('span', 'span.site-hero-title')).toBe('.site-hero-title');
  expect(labelWithoutTag('button', 'button · Get started')).toBe('Get started');
  expect(labelWithoutTag('div', 'div')).toBe('');
  expect(labelWithoutTag('button', '#save')).toBe('#save');
  expect(labelWithoutTag('span', 'HeroTitle')).toBe('HeroTitle');
});

it('finds the tag in a stored label only when there is one', () => {
  expect(tagOfLabel('p.site-hero-lead')).toBe('p');
  expect(tagOfLabel('button · Get started')).toBe('button');
  expect(tagOfLabel('div')).toBe('div');
  expect(tagOfLabel('#save')).toBeNull();
  expect(tagOfLabel('HeroTitle')).toBeNull();
  expect(tagOfLabel('close')).toBeNull();
});
