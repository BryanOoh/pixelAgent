/** @vitest-environment jsdom */
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { labelWithoutTag, tagOfLabel } from '../ui/ElementLabel';
import { EditPanel } from './EditPanel';

vi.stubGlobal(
  'ResizeObserver',
  class {
    observe() {}
    disconnect() {}
  }
);

afterEach(cleanup);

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

it('switches sections with digit keys and steps back on Escape', async () => {
  const el = document.createElement('p');
  Object.defineProperty(el, 'innerText', { value: 'Hello' });
  document.body.append(el);
  const onSelectElement = vi.fn();
  const onDeactivate = vi.fn();
  const { findByRole, queryByRole } = render(
    <EditPanel
      selectedElement={el}
      hoveredElement={null}
      onSelectElement={onSelectElement}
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
  await findByRole('heading');

  fireEvent.keyDown(window, { key: '4' });
  expect(queryByRole('heading', { name: 'Layout' })).toBeTruthy();

  fireEvent.keyDown(window, { key: 'Escape' });
  expect(queryByRole('heading')).toBeNull();
  expect(onSelectElement).not.toHaveBeenCalled();

  fireEvent.keyDown(window, { key: 'Escape' });
  expect(onSelectElement).toHaveBeenCalledWith(null);
  expect(onDeactivate).not.toHaveBeenCalled();
  el.remove();
});

it('lists pending changes from the count badge and explains a blocked Escape', async () => {
  const el = document.createElement('p');
  Object.defineProperty(el, 'innerText', { value: 'Hello', writable: true });
  document.body.append(el);
  const onSelectElement = vi.fn();
  const { findByRole, getByRole, queryByRole } = render(
    <EditPanel
      selectedElement={el}
      hoveredElement={null}
      onSelectElement={onSelectElement}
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
  expect(queryByRole('button', { name: /Review/ })).toBeNull();

  fireEvent.change(getByRole('textbox'), { target: { value: 'Goodbye' } });
  fireEvent.click(await findByRole('button', { name: 'Review 1 pending change' }));
  expect(getByRole('heading', { name: 'Changes' })).toBeTruthy();
  expect(getByRole('listitem').textContent).toBe('textHelloGoodbye');
  expect(getByRole('button', { name: 'Apply 1 change' })).toBeTruthy();

  fireEvent.keyDown(window, { key: 'Escape' });
  expect(queryByRole('heading')).toBeNull();
  fireEvent.keyDown(window, { key: 'Escape' });
  expect(getByRole('status').textContent).toBe('1 unapplied · Apply or Reset');
  expect(onSelectElement).not.toHaveBeenCalled();
  el.remove();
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
