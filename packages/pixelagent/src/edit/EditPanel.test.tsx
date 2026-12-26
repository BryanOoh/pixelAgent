/** @vitest-environment jsdom */
import { useState, type ComponentProps } from 'react';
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

it('resizes the grid item around the selected element and records its span as pending', async () => {
  const sheet = document.createElement('style');
  sheet.textContent = `
    .bento { display: grid; grid-template-columns: 100px 100px 100px; grid-template-rows: 80px 80px; column-gap: 10px; row-gap: 10px; }
    .bento > div { grid-column: auto; grid-row: auto; grid-column-start: auto; grid-column-end: auto; grid-row-start: auto; grid-row-end: auto; }
    .bento > div:first-child { display: grid; grid-template-columns: 20px 60px; grid-template-rows: 20px; }
    .bento strong { grid-column-start: auto; grid-column-end: auto; grid-row-start: auto; grid-row-end: auto; }
  `;
  const grid = document.createElement('div');
  grid.className = 'bento';
  const card = document.createElement('div');
  const title = document.createElement('strong');
  card.append(title);
  for (const el of [card, title]) Object.defineProperty(el, 'innerText', { value: 'Card' });
  grid.append(card, document.createElement('div'));
  document.body.append(sheet, grid);
  Element.prototype.setPointerCapture = () => {};
  vi.stubGlobal(
    'PointerEvent',
    class extends MouseEvent {
      pointerId: number;
      constructor(type: string, init: PointerEventInit = {}) {
        super(type, init);
        this.pointerId = init.pointerId ?? 0;
      }
    }
  );
  const onApply = vi.fn<ComponentProps<typeof EditPanel>['onApply']>(async () => ({
    applied: false,
  }));

  function Harness() {
    const [selected, setSelected] = useState<Element | null>(title);
    return (
      <EditPanel
        selectedElement={selected}
        hoveredElement={null}
        onSelectElement={setSelected}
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
  }
  const { findByRole, getByRole } = render(<Harness />);

  const handle = await findByRole('button', { name: /^Grid span 1 column by 1 row/ });
  fireEvent.pointerDown(handle, { button: 0, pointerId: 1, clientX: 0, clientY: 0 });
  fireEvent.pointerMove(handle, { pointerId: 1, clientX: 200, clientY: 30 });
  fireEvent.pointerUp(handle, { pointerId: 1, clientX: 200, clientY: 30 });
  fireEvent.keyDown(handle, { key: 'ArrowDown' });

  fireEvent.click(getByRole('button', { name: 'Apply 2 pending changes' }));
  expect(onApply.mock.calls[0][0].get(card)?.get('normal')).toEqual([
    { property: 'grid-column', oldValue: 'auto', newValue: 'span 2' },
    { property: 'grid-row', oldValue: 'auto', newValue: 'span 2' },
  ]);
});
