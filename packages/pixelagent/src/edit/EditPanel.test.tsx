/** @vitest-environment jsdom */
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';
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

it('records a whole padding drag as one pending change and one undo step', async () => {
  Element.prototype.setPointerCapture ??= () => {};
  const el = document.createElement('div');
  el.style.padding = '16px';
  Object.defineProperty(el, 'innerText', { value: '' });
  el.getBoundingClientRect = () => new DOMRect(100, 100, 200, 120);
  document.body.append(el);
  const onApply = vi.fn(async (_pending: Map<Element, Map<string, unknown>>) => ({
    applied: false,
  }));
  const { findByTitle, getByRole } = render(
    <EditPanel
      selectedElement={el}
      hoveredElement={null}
      onSelectElement={() => {}}
      onHoverElement={() => {}}
      targetScope="this-instance"
      onTargetScopeChange={() => {}}
      elementState="normal"
      onElementStateChange={() => {}}
      onApply={onApply}
      applyStatus={null}
      isToolbarTarget={() => true}
      onDeactivate={() => {}}
    />
  );

  const band = await findByTitle('padding-top');
  const pointer = (type: string, clientY: number, altKey = false) => {
    const event = new MouseEvent(type, { bubbles: true, clientX: 200, clientY, altKey });
    Object.defineProperty(event, 'pointerId', { value: 1 });
    fireEvent(band, event);
  };
  pointer('pointerdown', 108);
  pointer('pointermove', 112);
  pointer('pointermove', 116);
  pointer('pointerup', 116);
  expect(el.style.paddingTop).toBe('24px');
  expect(el.style.paddingBottom).toBe('16px');

  fireEvent.click(getByRole('button', { name: 'Review 1 pending change' }));
  fireEvent.click(getByRole('button', { name: 'Apply 1 change' }));
  expect(onApply.mock.calls[0][0].get(el)?.get('normal')).toEqual([
    { property: 'padding-top', oldValue: '16px', newValue: '24px' },
  ]);

  fireEvent.click(getByRole('button', { name: 'Undo' }));
  expect(el.style.padding).toBe('16px');
  expect(getByRole('button', { name: 'Undo' })).toHaveProperty('disabled', true);

  pointer('pointerdown', 108);
  pointer('pointermove', 116, true);
  expect(el.style.padding).toBe('24px 16px');
  pointer('pointermove', 116);
  expect(el.style.padding).toBe('24px 16px 16px');
  pointer('pointerup', 116);

  await waitFor(() => expect(band.getAttribute('aria-valuenow')).toBe('24'));
  fireEvent.keyDown(band, { key: 'ArrowUp' });
  expect(el.style.paddingTop).toBe('25px');
  fireEvent.keyDown(band, { key: 'Enter' });
  const input = getByRole('textbox', { name: 'padding-top' });
  fireEvent.change(input, { target: { value: '40' } });
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(el.style.paddingTop).toBe('40px');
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
