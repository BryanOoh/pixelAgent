/** @vitest-environment jsdom */
import { StrictMode, useState, type ComponentProps } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { labelWithoutTag, tagOfLabel } from '../ui/ElementLabel';
import { EditPanel, type EditToolbarApi } from './EditPanel';
import { springEasing } from './motion';
import { columnSnap, coveredColumns, draggedSize, resizeTarget, sizeProperties } from './useResizeHandles';

type GetByRole = ReturnType<typeof render>['getByRole'];
const plural = (n: number) => `${n} change${n === 1 ? '' : 's'}`;
function applyFromReview(getByRole: GetByRole, n: number) {
  fireEvent.click(getByRole('button', { name: `Review ${n} pending change${n === 1 ? '' : 's'}` }));
  fireEvent.click(getByRole('button', { name: `Apply ${plural(n)}` }));
}
const undoKey = () => fireEvent.keyDown(window, { key: 'z', metaKey: true });

vi.stubGlobal(
  'ResizeObserver',
  class {
    observe() {}
    disconnect() {}
  }
);

vi.stubGlobal('matchMedia', () => ({ matches: false }));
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
      onlyMedia={undefined}
      onOnlyMediaChange={() => {}}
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

it('leaves the classes the page keeps on its root alone, puts back only a theme switched here, and writes to no unset one', async () => {
  Element.prototype.getAnimations = () => [];
  const style = document.createElement('style');
  style.textContent = 'html.band-wood p { margin: 0; } html.room-open p { margin: 0; } .dark p { color: white; }';
  document.head.append(style);
  const root = document.documentElement;
  root.className = 'band-wood room-open dark';
  const target = document.createElement('p');
  Object.defineProperty(target, 'innerText', { value: 'Hello' });
  document.body.append(target);

  const { findByRole, getByLabelText, getByTitle, queryByText, unmount } = render(
    <StrictMode>
      <EditPanel
        selectedElement={target}
        hoveredElement={null}
        onSelectElement={() => {}}
        onHoverElement={() => {}}
        targetScope="this-instance"
        onTargetScopeChange={() => {}}
        onlyMedia={undefined}
        onOnlyMediaChange={() => {}}
        elementState="normal"
        onElementStateChange={() => {}}
        onApply={async () => ({ applied: false })}
        applyStatus={null}
        isToolbarTarget={() => true}
        onDeactivate={() => {}}
      />
    </StrictMode>
  );
  expect(root.className).toBe('band-wood room-open dark');

  await findByRole('heading');
  fireEvent.keyDown(window, { key: '1' });
  const switchTo = (value: string) =>
    fireEvent.change(getByTitle('class').parentElement!.querySelector('select')!, { target: { value } });
  fireEvent.change(getByLabelText('Write to'), { target: { value: 'class' } });
  expect(queryByText(/under this variant only/)).toBeTruthy();
  switchTo('');
  expect(queryByText(/under this variant only/)).toBeNull();
  expect(root.className).toBe('band-wood room-open');
  switchTo('room-open');
  root.classList.add('room-lit');
  unmount();
  expect(root.className).toBe('band-wood room-open room-lit dark');

  root.removeAttribute('class');
  style.remove();
  target.remove();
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
      onlyMedia={undefined}
      onOnlyMediaChange={() => {}}
      onDeactivate={() => {}}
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
      onlyMedia={undefined}
      onOnlyMediaChange={() => {}}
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
  const { findByRole, getByRole, queryByRole } = render(
    <EditPanel
      selectedElement={el}
      hoveredElement={null}
      onSelectElement={onSelectElement}
      onHoverElement={() => {}}
      targetScope="this-instance"
      onTargetScopeChange={() => {}}
      onlyMedia={undefined}
      onOnlyMediaChange={() => {}}
      elementState="normal"
      onElementStateChange={() => {}}
      onApply={async () => ({ applied: false })}
      applyStatus={null}
      isToolbarTarget={() => true}
      onDeactivate={onDeactivate}
    />
  );
  await findByRole('heading');
  expect(queryByRole('button', { name: 'Motion' })).toBeNull();
  fireEvent.click(getByRole('button', { name: 'Show names' }));
  expect(getByRole('button', { name: 'Typography' }).dataset).toMatchObject({ label: 'Typography', key: '3' });
  fireEvent.click(getByRole('button', { name: 'Hide names' }));
  fireEvent.click(getByRole('button', { name: /^More/ }));
  expect(getByRole('button', { name: 'Motion' }).className).toContain('pa-edit-rail-btn--empty');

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

it('targets state and width from the top rows and keeps Pin under Advanced', async () => {
  const el = document.createElement('p');
  Object.defineProperty(el, 'innerText', { value: 'Hello' });
  document.body.append(el);
  const onElementStateChange = vi.fn();
  const onOnlyMediaChange = vi.fn();
  const { findByRole, getByLabelText, getByRole } = render(
    <EditPanel
      selectedElement={el}
      hoveredElement={null}
      onSelectElement={() => {}}
      onHoverElement={() => {}}
      targetScope="this-instance"
      onTargetScopeChange={() => {}}
      onlyMedia={undefined}
      onOnlyMediaChange={onOnlyMediaChange}
      elementState="normal"
      onElementStateChange={onElementStateChange}
      onApply={async () => ({ applied: false })}
      applyStatus={null}
      isToolbarTarget={() => true}
      onDeactivate={() => {}}
    />
  );
  await findByRole('heading');
  fireEvent.keyDown(window, { key: '1' });

  fireEvent.change(getByLabelText('State'), { target: { value: 'hover' } });
  expect(onElementStateChange).toHaveBeenCalledWith('hover');

  const width = getByLabelText('Width') as HTMLSelectElement;
  const limited = width.options[1].value;
  fireEvent.change(width, { target: { value: limited } });
  expect(onOnlyMediaChange).toHaveBeenCalledWith(limited);

  const advanced = getByRole('button', { name: 'Hold hover', hidden: true }).closest('details');
  expect(advanced?.open).toBe(false);
  el.remove();
});

it('records a scrubbed transition duration as one pending change', async () => {
  Element.prototype.getAnimations = () => [];
  Element.prototype.setPointerCapture = () => {};
  Element.prototype.hasPointerCapture = () => false;
  const sheet = document.createElement('style');
  sheet.textContent =
    '.fade { transition-property: opacity; transition-duration: 0.15s; transition-delay: 0s; transition-timing-function: ease; }';
  const el = document.createElement('div');
  el.className = 'fade';
  Object.defineProperty(el, 'innerText', { value: '' });
  document.body.append(sheet, el);
  const onApply = vi.fn(async () => ({ applied: false }));
  const { container, findByRole, getByRole, getByText, getByLabelText } = render(
    <EditPanel
      selectedElement={el}
      hoveredElement={null}
      onSelectElement={() => {}}
      onHoverElement={() => {}}
      targetScope="this-instance"
      onTargetScopeChange={() => {}}
      onlyMedia={undefined}
      onOnlyMediaChange={() => {}}
      elementState="normal"
      onElementStateChange={() => {}}
      onApply={onApply}
      applyStatus={null}
      isToolbarTarget={() => true}
      onDeactivate={() => {}}
    />
  );
  await findByRole('heading');
  expect(getByRole('button', { name: 'Motion' }).className).not.toContain('pa-edit-rail-btn--empty');
  fireEvent.click(getByRole('button', { name: 'Motion' }));
  expect((getByLabelText('Duration value') as HTMLInputElement).value).toBe('150ms');

  const label = getByText('Duration');
  const pointer = (type: string, clientX: number) =>
    fireEvent(label, Object.assign(new MouseEvent(type, { bubbles: true, clientX }), { pointerId: 1 }));
  pointer('pointerdown', 0);
  pointer('pointermove', 45);
  pointer('pointerup', 45);

  expect(el.style.getPropertyValue('transition-duration')).toBe('300ms');
  applyFromReview(getByRole, 1);
  const [[pending]] = onApply.mock.calls as unknown as [[Map<Element, Map<string, unknown>>]];
  expect(pending.get(el)?.get('normal')).toEqual([
    { property: 'transition-duration', oldValue: '0.15s', newValue: '300ms' },
  ]);

  fireEvent.click(getByRole('button', { name: 'Motion' }));
  fireEvent.change(container.querySelector('.pa-motion-easing select')!, {
    target: { value: springEasing(0.2) },
  });
  expect((getByLabelText('Bounce value') as HTMLInputElement).value).toBe('0.2');
  fireEvent.change(getByLabelText('Bounce value'), { target: { value: '0.4' } });
  applyFromReview(getByRole, 2);
  const calls = onApply.mock.calls as unknown as Array<
    [Map<Element, Map<string, Array<Record<string, string>>>>]
  >;
  const easing = calls[1][0]
    .get(el)
    ?.get('normal')
    ?.find((change) => change.property === 'transition-timing-function');
  expect(easing?.oldValue).toBe('ease');
  expect(easing?.newValue).toBe(springEasing(0.4));
  expect(easing?.newValue.startsWith('linear(')).toBe(true);
  sheet.remove();
  el.remove();
});

it('slows the preview without touching the timing that Apply writes, and lets go of it on a new selection', async () => {
  vi.stubGlobal('CSSAnimation', class {});
  vi.stubGlobal('CSSTransition', class {});
  Element.prototype.setPointerCapture = () => {};
  Element.prototype.hasPointerCapture = () => false;
  const sheet = document.createElement('style');
  sheet.textContent =
    '.fade { transition-property: opacity; transition-duration: 0.15s; transition-delay: 0s; transition-timing-function: ease; }';
  const el = document.createElement('div');
  el.className = 'fade';
  Object.defineProperty(el, 'innerText', { value: '' });
  const other = document.createElement('div');
  other.className = 'fade';
  Object.defineProperty(other, 'innerText', { value: '' });
  document.body.append(sheet, el, other);
  const running = Object.assign(new CSSTransition(), { playbackRate: 1 });
  Element.prototype.getAnimations = function () {
    return this === el ? [running] : [];
  };
  const onApply = vi.fn(async () => ({ applied: false }));
  const panel = (selected: Element) => (
    <EditPanel
      selectedElement={selected}
      hoveredElement={null}
      onSelectElement={() => {}}
      onHoverElement={() => {}}
      targetScope="this-instance"
      onTargetScopeChange={() => {}}
      onlyMedia={undefined}
      onOnlyMediaChange={() => {}}
      elementState="normal"
      onElementStateChange={() => {}}
      onApply={onApply}
      applyStatus={null}
      isToolbarTarget={() => true}
      onDeactivate={() => {}}
    />
  );
  const { findByRole, getByRole, getByText, queryByRole, rerender } = render(panel(el));
  await findByRole('heading');
  fireEvent.click(getByRole('button', { name: 'Motion' }));

  const speed = getByRole('button', { name: 'Preview speed' });
  expect(speed.textContent).toBe('100%');
  fireEvent.click(speed);
  expect(running.playbackRate).toBe(0.25);
  fireEvent.click(speed);
  expect(speed.textContent).toBe('5%');
  expect(running.playbackRate).toBe(0.05);
  expect(queryByRole('button', { name: 'Review 1 pending change' })).toBeNull();

  const label = getByText('Duration');
  const pointer = (type: string, clientX: number) =>
    fireEvent(label, Object.assign(new MouseEvent(type, { bubbles: true, clientX }), { pointerId: 1 }));
  pointer('pointerdown', 0);
  pointer('pointermove', 45);
  pointer('pointerup', 45);
  applyFromReview(getByRole, 1);
  const [[pending]] = onApply.mock.calls as unknown as [[Map<Element, Map<string, unknown>>]];
  expect(pending.get(el)?.get('normal')).toEqual([
    { property: 'transition-duration', oldValue: '0.15s', newValue: '300ms' },
  ]);

  rerender(panel(other));
  await waitFor(() => expect(running.playbackRate).toBe(1));
  sheet.remove();
  el.remove();
  other.remove();
});

it('drags Weight in steps of 100, keeps Bold in agreement and undoes one step at a time', async () => {
  Element.prototype.setPointerCapture = () => {};
  Element.prototype.hasPointerCapture = () => false;
  const el = document.createElement('p');
  el.style.fontWeight = '400';
  Object.defineProperty(el, 'innerText', { value: 'Hello' });
  document.body.append(el);
  const { findByRole, getByRole, getByText, getByLabelText } = render(
    <EditPanel
      selectedElement={el}
      hoveredElement={null}
      onSelectElement={() => {}}
      onHoverElement={() => {}}
      targetScope="this-instance"
      onTargetScopeChange={() => {}}
      onlyMedia={undefined}
      onOnlyMediaChange={() => {}}
      elementState="normal"
      onElementStateChange={() => {}}
      onApply={async () => ({ applied: false })}
      applyStatus={null}
      isToolbarTarget={() => true}
      onDeactivate={() => {}}
    />
  );
  await findByRole('heading');
  fireEvent.click(getByRole('button', { name: 'Typography' }));
  const field = getByLabelText('Weight value') as HTMLInputElement;
  const bold = getByRole('button', { name: 'Bold' });
  const label = getByText('Weight');
  const pointer = (type: string, clientX: number) =>
    fireEvent(label, Object.assign(new MouseEvent(type, { bubbles: true, clientX }), { pointerId: 1 }));

  pointer('pointerdown', 0);
  pointer('pointermove', 12);
  pointer('pointermove', 14);
  expect([el.style.fontWeight, bold.getAttribute('aria-pressed')]).toEqual(['500', 'false']);
  pointer('pointermove', 24);
  expect([el.style.fontWeight, bold.getAttribute('aria-pressed')]).toEqual(['600', 'true']);
  pointer('pointermove', 0);
  expect(field.value).toBe('400');
  pointer('pointermove', 500);
  pointer('pointermove', 540);
  pointer('pointerup', 500);
  expect(field.value).toBe('900');

  fireEvent.click(bold);
  expect(field.value).toBe('400');
  undoKey();
  expect([field.value, bold.getAttribute('aria-pressed')]).toEqual(['900', 'true']);
  undoKey();
  expect(field.value).toBe('400');
  el.remove();
});

it('lists pending changes from the count badge and explains a blocked Escape, and offers Apply and Reset to the host', async () => {
  const el = document.createElement('p');
  Object.defineProperty(el, 'innerText', { value: 'Hello', writable: true });
  document.body.append(el);
  const onSelectElement = vi.fn();
  let toolbarApi: EditToolbarApi | null = null;
  const { findByRole, getByRole, queryByRole } = render(
    <EditPanel
      onToolbarApi={(api) => {
        toolbarApi = api;
      }}
      selectedElement={el}
      hoveredElement={null}
      onSelectElement={onSelectElement}
      onHoverElement={() => {}}
      targetScope="this-instance"
      onTargetScopeChange={() => {}}
      onlyMedia={undefined}
      onOnlyMediaChange={() => {}}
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
  expect(toolbarApi).toMatchObject({ pendingCount: 0, ownPendingCount: 0 });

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

  expect(toolbarApi).toMatchObject({ pendingCount: 1, ownPendingCount: 1 });
  act(() => toolbarApi?.reset());
  expect(toolbarApi).toMatchObject({ pendingCount: 0, ownPendingCount: 0 });
  expect(queryByRole('button', { name: /Review/ })).toBeNull();
  el.remove();
});

it('applies only the selected version, drops the others, and keeps what a partial apply left unwritten', async () => {
  const el = document.createElement('p');
  el.textContent = 'Hello';
  Object.defineProperty(el, 'innerText', {
    get: () => el.textContent,
    set: (text: string) => {
      el.textContent = text;
    },
  });
  document.body.append(el);
  type Pending = Parameters<ComponentProps<typeof EditPanel>['onApply']>[0];
  const onApply = vi.fn(async (pending: Pending) => ({
    applied: true,
    unwritten: onApply.mock.calls.length === 1 ? pending : undefined,
  }));
  let toolbarApi: EditToolbarApi | null = null;
  const { findByRole, getByRole } = render(
    <EditPanel
      onToolbarApi={(api) => {
        toolbarApi = api;
      }}
      selectedElement={el}
      hoveredElement={null}
      onSelectElement={() => {}}
      onHoverElement={() => {}}
      targetScope="this-instance"
      onTargetScopeChange={() => {}}
      onlyMedia={undefined}
      onOnlyMediaChange={() => {}}
      elementState="normal"
      onElementStateChange={() => {}}
      onApply={onApply}
      applyStatus={null}
      isToolbarTarget={() => true}
      onDeactivate={() => {}}
    />
  );
  await findByRole('heading', { name: 'Content' });

  fireEvent.change(getByRole('textbox'), { target: { value: 'Goodbye' } });
  act(() => toolbarApi?.addVersion());
  fireEvent.change(getByRole('textbox'), { target: { value: 'Later' } });
  expect(toolbarApi).toMatchObject({ activeVersion: 2, versions: [{ id: 1 }, { id: 2 }] });

  act(() => toolbarApi?.selectVersion(1));
  expect((getByRole('textbox') as HTMLTextAreaElement).value).toBe('Goodbye');
  fireEvent.click(getByRole('button', { name: 'Review 1 pending change' }));
  fireEvent.click(getByRole('button', { name: 'Apply V1, 1 change. Discards V2' }));
  await waitFor(() => expect(toolbarApi?.versions).toHaveLength(1));
  expect(getByRole('button', { name: 'Apply 1 change' })).toBeTruthy();
  expect(toolbarApi).toMatchObject({ pendingCount: 1, activeVersion: 1, versions: [{ id: 1, count: 1 }] });
  expect(el.textContent).toBe('Goodbye');
  const [sent] = onApply.mock.calls[0];
  expect(sent.get(el)?.get('normal')?.map((c) => c.newValue)).toEqual(['Goodbye']);

  act(() => toolbarApi?.apply());
  await waitFor(() => expect(toolbarApi).toMatchObject({ pendingCount: 0, versions: [{ id: 1 }] }));
  expect(onApply).toHaveBeenCalledTimes(2);
  el.remove();
});

it('resizes the selected element from a corner handle as pending width and height', async () => {
  const el = document.createElement('div');
  el.style.cssText = 'width: 100px; height: 50px';
  const inline = document.createElement('span');
  inline.style.display = 'inline';
  for (const node of [el, inline]) Object.defineProperty(node, 'innerText', { value: '' });
  document.body.append(el, inline);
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
  const panel = (selected: Element) => (
    <EditPanel
      selectedElement={selected}
      hoveredElement={null}
      onSelectElement={() => {}}
      onHoverElement={() => {}}
      targetScope="this-instance"
      onTargetScopeChange={() => {}}
      onlyMedia={undefined}
      onOnlyMediaChange={() => {}}
      elementState="normal"
      onElementStateChange={() => {}}
      onApply={onApply}
      applyStatus={null}
      isToolbarTarget={() => true}
      onDeactivate={() => {}}
    />
  );
  const { container, getByRole, rerender } = render(panel(el));
  const handle = (id: string) => container.querySelector(`.pa-size-handle--${id}`)!;
  await waitFor(() => expect(handle('se')).toBeTruthy());

  fireEvent.pointerDown(handle('se'), { button: 0, clientX: 0, clientY: 0 });
  fireEvent.pointerMove(handle('se'), { clientX: 20, clientY: 10 });
  fireEvent.pointerUp(handle('se'));
  expect(el.style.width).toBe('120px');

  fireEvent.pointerDown(handle('w'), { button: 0, clientX: 0, clientY: 0 });
  fireEvent.pointerMove(handle('w'), { clientX: 30, clientY: 40 });
  fireEvent.keyDown(window, { key: 'Escape' });
  fireEvent.pointerMove(handle('w'), { clientX: 60, clientY: 40 });
  expect(el.style.width).toBe('120px');

  applyFromReview(getByRole, 2);
  expect(onApply.mock.calls[0][0].get(el)?.get('normal')).toEqual([
    { property: 'width', oldValue: '100px', newValue: '120px' },
    { property: 'height', oldValue: '50px', newValue: '60px' },
  ]);

  fireEvent.click(getByRole('button', { name: /^More/ }));
  fireEvent.click(getByRole('button', { name: 'Motion' }));
  expect(container.querySelector('.pa-size-handle')).toBeNull();
  expect(container.querySelector('.pa-spacing-handle')).toBeNull();
  expect(container.querySelector('.pa-highlight-primary')).toBeTruthy();
  fireEvent.click(getByRole('button', { name: 'Motion' }));
  expect(handle('se')).toBeTruthy();

  rerender(panel(inline));
  await waitFor(() => expect(container.querySelector('.pa-highlight-primary')).toBeTruthy());
  expect(container.querySelector('.pa-size-handle')).toBeNull();
  el.remove();
  inline.remove();
});

it('keeps the aspect ratio with Shift and stops at the minimum size', () => {
  const start = { width: 200, height: 100 };
  expect(draggedSize(start, 'se', 50, 0, true)).toEqual({ width: 250, height: 125 });
  expect(draggedSize(start, 'nw', 500, 20, false)).toEqual({ width: 8, height: 80 });
  expect(draggedSize(start, 'e', 10.4, 99, false)).toEqual({ width: 210, height: null });
  expect(draggedSize(start, 'se', 9, 3, false, 4)).toEqual({ width: 208, height: 104 });
});

it('resizes with the property the layout uses, not a fixed width and height', () => {
  const row = document.createElement('div');
  row.style.display = 'flex';
  const item = document.createElement('div');
  const block = document.createElement('section');
  block.style.display = 'block';
  const sized = document.createElement('div');
  sized.style.cssText = 'display: block; width: 100px; height: 50px';
  const image = document.createElement('img');
  row.append(item);
  document.body.append(row, block, sized, image);

  expect(sizeProperties(item)).toEqual({ width: 'flex-basis', height: 'min-height' });
  expect(sizeProperties(block)).toEqual({ width: 'max-width', height: 'min-height' });
  expect(sizeProperties(sized)).toEqual({ width: 'width', height: 'height' });
  expect(sizeProperties(image)).toEqual({ width: 'width', height: 'height' });
  for (const el of [row, block, sized, image]) el.remove();
});

it('snaps a width to the twelve columns of its container, gaps included', () => {
  expect(columnSnap(390, 1200, 0)).toEqual({ span: 4, value: '33.3333%' });
  expect(columnSnap(300, 1200, 24)).toEqual({ span: 3, value: 'calc(25% - 18px)' });
  expect(columnSnap(5000, 1200, 24)).toEqual({ span: 12, value: '100%' });
  expect(columnSnap(1, 1200, 24).span).toBe(1);
  expect(coveredColumns(102, 282, 1200, 24).flatMap((on, i) => (on ? [i] : []))).toEqual([1, 2, 3]);
});

it('resizes a flex item by columns, and a picture that fills one resizes the item', async () => {
  Element.prototype.setPointerCapture ??= () => {};
  const row = document.createElement('div');
  row.style.display = 'flex';
  Object.defineProperty(row, 'clientWidth', { value: 1200 });
  const item = document.createElement('div');
  item.style.cssText = 'width: 300px; height: 50px; flex-grow: 1';
  const image = document.createElement('img');
  for (const node of [item, image]) Object.defineProperty(node, 'innerText', { value: '' });
  item.append(image);
  row.append(item);
  document.body.append(row);
  expect(resizeTarget(image)).toBe(item);
  expect(resizeTarget(item)).toBe(item);

  const onSelectElement = vi.fn();
  const panel = (selected: Element) => (
    <EditPanel
      selectedElement={selected}
      hoveredElement={null}
      onSelectElement={onSelectElement}
      onHoverElement={() => {}}
      targetScope="this-instance"
      onTargetScopeChange={() => {}}
      onlyMedia={undefined}
      onOnlyMediaChange={() => {}}
      elementState="normal"
      onElementStateChange={() => {}}
      onApply={async () => ({ applied: false })}
      applyStatus={null}
      isToolbarTarget={() => true}
      onDeactivate={() => {}}
    />
  );
  const { container, rerender } = render(panel(item));
  const handle = () => container.querySelector('.pa-size-handle--e')!;
  await waitFor(() => expect(handle()).toBeTruthy());

  fireEvent.pointerDown(handle(), { button: 0, clientX: 0, clientY: 0 });
  fireEvent.pointerMove(window, { clientX: 100, clientY: 0 });
  expect(container.querySelector('.pa-size-label')?.textContent).toContain('flex-basis 4 / 12');
  expect(container.querySelectorAll('.pa-column-guide > span')).toHaveLength(12);
  fireEvent.pointerUp(window);
  expect(container.querySelector('.pa-column-guide')).toBeNull();
  expect(item.style.flexBasis).toBe('33.3333%');
  expect(item.style.flexGrow).toBe('0');

  fireEvent.pointerDown(handle(), { button: 0, clientX: 0, clientY: 0 });
  fireEvent.pointerMove(window, { clientX: 101, clientY: 0, altKey: true });
  fireEvent.pointerUp(window);
  expect(item.style.flexBasis).toBe('401px');

  rerender(panel(image));
  await waitFor(() => expect(handle()).toBeTruthy());
  fireEvent.pointerDown(handle(), { button: 0, clientX: 0, clientY: 0 });
  expect(onSelectElement).toHaveBeenCalledWith(item);
  fireEvent.pointerUp(window);
  row.remove();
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
  const { findByRole, getByRole } = render(
    <EditPanel
      selectedElement={el}
      hoveredElement={null}
      onSelectElement={() => {}}
      onHoverElement={() => {}}
      targetScope="this-instance"
      onTargetScopeChange={() => {}}
      onlyMedia={undefined}
      onOnlyMediaChange={() => {}}
      elementState="normal"
      onElementStateChange={() => {}}
      onApply={onApply}
      applyStatus={null}
      isToolbarTarget={() => true}
      onDeactivate={() => {}}
    />
  );

  const band = await findByRole('slider', { name: 'padding-top' });
  const pointer = (type: string, clientY: number, altKey = false) => {
    const event = new MouseEvent(type, { bubbles: true, clientX: 200, clientY, altKey });
    Object.defineProperty(event, 'pointerId', { value: 1 });
    fireEvent(band, event);
  };
  pointer('pointermove', 108);
  expect(document.querySelector('.pa-tooltip')?.textContent).toBe('padding-top 16 · drag');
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

  undoKey();
  expect(el.style.padding).toBe('16px');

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
        onlyMedia={undefined}
        onOnlyMediaChange={() => {}}
        onApply={onApply}
        applyStatus={null}
        isToolbarTarget={() => true}
        onDeactivate={() => {}}
      />
    );
  }
  const { container, findByRole, getByRole } = render(<Harness />);

  const handle = await findByRole('button', { name: /^Grid span 1 column by 1 row/ });
  fireEvent.pointerDown(handle, { button: 0, pointerId: 1, clientX: 0, clientY: 0 });
  fireEvent.pointerMove(handle, { pointerId: 1, clientX: 200, clientY: 30 });
  fireEvent.pointerUp(handle, { pointerId: 1, clientX: 200, clientY: 30 });
  fireEvent.keyDown(handle, { key: 'ArrowDown' });

  expect(container.querySelector('.pa-edit-outlines .pa-size-handle')).toBeNull();
  if (!container.querySelector('[aria-label="Width value"]')) {
    fireEvent.click(getByRole('button', { name: 'Layout' }));
  }
  expect(getByRole('textbox', { name: 'Width value' })).toHaveProperty('disabled', true);
  expect(getByRole('textbox', { name: 'Height value' })).toHaveProperty('disabled', true);

  applyFromReview(getByRole, 2);
  expect(onApply.mock.calls[0][0].get(card)?.get('normal')).toEqual([
    { property: 'grid-column', oldValue: 'auto', newValue: 'span 2' },
    { property: 'grid-row', oldValue: 'auto', newValue: 'span 2' },
  ]);
});

it('records one object-position change when a cropped image is dragged inside its frame', async () => {
  const img = document.createElement('img');
  img.style.cssText = 'object-fit: cover; object-position: 50% 50%';
  Object.defineProperties(img, {
    naturalWidth: { value: 400 },
    naturalHeight: { value: 200 },
    clientWidth: { value: 200 },
    clientHeight: { value: 200 },
  });
  document.body.append(img);
  const onApply = vi.fn(async (_pending: Map<Element, Map<string, unknown>>) => ({ applied: false }));
  const { findByRole, getByRole } = render(
    <EditPanel
      selectedElement={img}
      hoveredElement={null}
      onSelectElement={() => {}}
      onHoverElement={() => {}}
      targetScope="this-instance"
      onTargetScopeChange={() => {}}
      elementState="normal"
      onlyMedia={undefined}
      onOnlyMediaChange={() => {}}
      onElementStateChange={() => {}}
      onApply={onApply}
      applyStatus={null}
      isToolbarTarget={() => true}
      onDeactivate={() => {}}
    />
  );

  const handle = await findByRole('button', { name: 'Drag to reposition image' });
  handle.setPointerCapture = () => {};
  const pointer = (type: string, clientX: number, clientY: number) =>
    fireEvent(
      handle,
      Object.assign(new MouseEvent(type, { bubbles: true, clientX, clientY }), { pointerId: 1 })
    );
  pointer('pointerdown', 100, 100);
  pointer('pointermove', 130, 140);
  expect(img.style.objectPosition).toBe('35% 50%');
  pointer('pointermove', 150, 140);
  pointer('pointerup', 150, 140);
  expect(img.style.objectPosition).toBe('25% 50%');

  fireEvent.keyDown(handle, { key: 'ArrowLeft', shiftKey: true });
  expect(img.style.objectPosition).toBe('35% 50%');

  applyFromReview(getByRole, 1);
  expect(onApply.mock.calls[0][0].get(img)?.get('normal')).toEqual([
    { property: 'object-position', oldValue: '50% 50%', newValue: '35% 50%' },
  ]);

  undoKey();
  expect(img.style.objectPosition).toBe('25% 50%');
  undoKey();
  expect(img.style.objectPosition).toBe('50% 50%');
  img.remove();
});

it('drops the outline and label of a selected element the page has removed', async () => {
  const target = document.createElement('p');
  Object.defineProperty(target, 'innerText', { value: 'Hello' });
  document.body.append(target);

  const { container, findByRole } = render(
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
      onlyMedia={undefined}
      onOnlyMediaChange={() => {}}
      onDeactivate={() => {}}
    />
  );
  await findByRole('button', { name: 'Layout' });
  expect(container.querySelector('.pa-tooltip')).not.toBeNull();

  target.remove();
  await waitFor(() => expect(container.querySelector('.pa-tooltip')).toBeNull());
  expect(container.querySelector('.pa-highlight')).toBeNull();
});

it('follows a selected element the page has replaced with a new node', async () => {
  document.body.innerHTML = '<main><section class="hero">Hello</section><hr /></main>';
  const main = document.body.firstElementChild!;
  Object.defineProperty(main.firstElementChild, 'innerText', { value: 'Hello' });
  const onSelectElement = vi.fn();

  const { findByRole } = render(
    <EditPanel
      selectedElement={main.firstElementChild}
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
      onlyMedia={undefined}
      onOnlyMediaChange={() => {}}
      onDeactivate={() => {}}
    />
  );
  await findByRole('button', { name: 'Layout' });

  main.innerHTML = '<hr /><section class="hero">Hello</section>';
  await waitFor(() => expect(onSelectElement).toHaveBeenCalledWith(main.lastElementChild));
});

/** A canvas whose scene holds `set > monitor`, both stamped, with every ray hitting the monitor. */
function mountThreeScene() {
  const canvas = document.createElement('canvas');
  document.body.append(canvas);
  const vec = (v: number) => ({
    x: v,
    y: v,
    z: v,
    set(x: number, y: number, z: number) {
      Object.assign(this, { x, y, z });
    },
  });
  const monitor = {
    uuid: 'monitor',
    name: 'monitor',
    type: 'Group',
    parent: null,
    children: [],
    position: vec(0),
    rotation: vec(0),
    scale: vec(1),
    matrixWorld: { elements: [] },
    paSrc: 'group@src/Scene.tsx:17',
  };
  const set = { ...monitor, uuid: 'set', name: 'set', children: [monitor], paSrc: 'group@src/Scene.tsx:16' };
  Object.assign(monitor, { parent: set });
  const raycaster = { setFromCamera() {}, intersectObjects: () => [{ object: monitor }] };
  const scene = {
    isScene: true,
    children: [set],
    __r3f: { root: { getState: () => ({ raycaster, invalidate() {} }) } },
  };
  const renderer = { isWebGLRenderer: true, domElement: canvas, render(_scene: unknown, _camera: unknown) {} };
  (window as unknown as { __THREE_DEVTOOLS__: EventTarget }).__THREE_DEVTOOLS__.dispatchEvent(
    new CustomEvent('observe', { detail: renderer })
  );
  renderer.render(scene, {});
  return { canvas, monitor };
}

it('picks a three.js object by level, edits it in the Transform section and sends it with the one Apply', async () => {
  const { canvas, monitor } = mountThreeScene();

  const onApply = vi.fn(async (..._sent: unknown[]) => ({ applied: true }));
  let toolbarApi: EditToolbarApi | null = null;
  const { findByRole, getByRole } = render(
    <EditPanel
      onToolbarApi={(api) => {
        toolbarApi = api;
      }}
      selectedElement={canvas}
      hoveredElement={null}
      onSelectElement={() => {}}
      onHoverElement={() => {}}
      targetScope="this-instance"
      onTargetScopeChange={() => {}}
      onlyMedia={undefined}
      onOnlyMediaChange={() => {}}
      elementState="normal"
      onElementStateChange={() => {}}
      onApply={onApply}
      applyStatus={null}
      isToolbarTarget={() => true}
      onDeactivate={() => {}}
    />
  );

  fireEvent.click(canvas);
  expect(await findByRole('heading', { name: 'Transform' })).toBeTruthy();
  const current = (name: string) => getByRole('button', { name }).getAttribute('aria-current');
  expect(current('set')).toBe('true');
  fireEvent.click(canvas);
  expect(current('set')).toBe('true');
  fireEvent.dblClick(canvas);
  expect(current('monitor')).toBe('true');
  fireEvent.keyDown(window, { key: 'Escape' });
  expect(current('set')).toBe('true');
  fireEvent.click(getByRole('button', { name: 'monitor' }));
  expect(current('monitor')).toBe('true');
  fireEvent.change(getByRole('textbox', { name: 'Rotation Y' }), { target: { value: '30' } });
  expect(monitor.rotation.y).toBeCloseTo(Math.PI / 6);
  await waitFor(() => expect(toolbarApi).toMatchObject({ pendingCount: 1, ownPendingCount: 1 }));

  undoKey();
  expect(monitor.rotation.y).toBe(0);
  fireEvent.change(getByRole('textbox', { name: 'Rotation Y' }), { target: { value: '30' } });

  await act(async () => toolbarApi!.apply());
  expect(onApply.mock.calls[0][2]).toEqual([
    expect.objectContaining({
      stylingSystem: 'jsx-props',
      tagName: 'group',
      sourceFile: 'src/Scene.tsx',
      lineNumber: 17,
      changes: [{ property: 'rotation', oldValue: '[0, 0, 0]', newValue: '[0, 0.5236, 0]' }],
    }),
  ]);
  await waitFor(() => expect(toolbarApi).toMatchObject({ pendingCount: 0 }));
  canvas.remove();
});

it('keeps material and light changes pending, undoes them and sends each to its own JSX tag', async () => {
  const { canvas, monitor } = mountThreeScene();
  const colour = (hex: string) => ({
    r: 1,
    g: 1,
    b: 1,
    hex,
    set(value: string) {
      this.hex = value.slice(1);
    },
    getHexString() {
      return this.hex;
    },
  });
  const material = {
    uuid: 'shell',
    name: '',
    type: 'MeshStandardMaterial',
    color: colour('ffffff'),
    roughness: 0.4,
    metalness: 0,
    opacity: 1,
    transparent: false,
    paSrc: 'meshStandardMaterial@src/Scene.tsx:18',
  };
  const sun = {
    ...monitor,
    uuid: 'sun',
    name: 'sun',
    type: 'DirectionalLight',
    isLight: true,
    intensity: 2,
    color: colour('ffffff'),
    paSrc: undefined,
  };
  Object.assign(monitor, { material });
  const fill = { ...sun, uuid: 'fill', name: 'fill', visible: true };
  const sky = { ...sun, uuid: 'sky', name: 'sky', type: 'HemisphereLight' };
  (monitor.parent as unknown as { children: unknown[] }).children.push(sky, sun, fill);

  const onApply = vi.fn(async (..._sent: unknown[]) => ({ applied: true }));
  let api: EditToolbarApi | null = null;
  const { findByRole, getByRole, getAllByRole } = render(
    <EditPanel
      onToolbarApi={(next) => {
        api = next;
      }}
      selectedElement={canvas}
      hoveredElement={null}
      onSelectElement={() => {}}
      onHoverElement={() => {}}
      targetScope="this-instance"
      onTargetScopeChange={() => {}}
      onlyMedia={undefined}
      onOnlyMediaChange={() => {}}
      elementState="normal"
      onElementStateChange={() => {}}
      onApply={onApply}
      applyStatus={null}
      isToolbarTarget={() => true}
      onDeactivate={() => {}}
    />
  );

  fireEvent.click(canvas);
  fireEvent.click(await findByRole('button', { name: 'Material' }));
  expect(getByRole('heading', { name: 'Material' })).toBeTruthy();
  fireEvent.change(getByRole('textbox', { name: 'Opacity value' }), { target: { value: '0.5' } });
  expect([material.opacity, material.transparent]).toEqual([0.5, true]);
  act(() => api!.undo());
  expect([material.opacity, material.transparent]).toEqual([1, false]);

  fireEvent.click(getByRole('button', { name: 'Metal' }));
  expect([material.roughness, material.metalness]).toEqual([0.3, 1]);
  act(() => api!.undo());
  expect([material.roughness, material.metalness]).toEqual([0.4, 0]);

  fireEvent.click(getAllByRole('button', { name: /^Color:/ })[0]);
  fireEvent.change(document.querySelector('.pa-color-picker-input')!, { target: { value: '27364a' } });
  expect(material.color.hex).toBe('27364a');
  fireEvent.click(getByRole('button', { name: 'Lights' }));
  fireEvent.change(getByRole('textbox', { name: 'Intensity value' }), { target: { value: '3.5' } });
  expect(sun.intensity).toBe(3.5);
  await waitFor(() => expect(api).toMatchObject({ pendingCount: 2 }));

  fireEvent.click(getByRole('button', { name: 'Light on' }));
  expect((sun as { visible?: boolean }).visible).toBe(false);
  fireEvent.click(getByRole('button', { name: 'Light on' }));
  expect((sun as { visible?: boolean }).visible).toBe(true);

  fireEvent.click(getByRole('button', { name: 'Show only this light' }));
  expect(fill.visible).toBe(false);
  fireEvent.click(getByRole('button', { name: 'Show only this light' }));
  expect(fill.visible).toBe(true);

  fireEvent.click(getByRole('button', { name: 'Side light' }));
  expect([sun.intensity, fill.intensity]).toEqual([2.4, 1]);
  act(() => api!.undo());
  expect([sun.intensity, fill.intensity]).toEqual([3.5, 2]);

  await act(async () => api!.apply());
  expect(onApply.mock.calls[0][2]).toEqual([
    expect.objectContaining({
      tagName: 'meshStandardMaterial',
      sourceFile: 'src/Scene.tsx',
      lineNumber: 18,
      changes: [{ property: 'color', oldValue: '#ffffff', newValue: '#27364a' }],
    }),
    expect.objectContaining({
      tagName: 'DirectionalLight',
      sourceFile: null,
      elementSelector: expect.stringContaining('light "sun"'),
      changes: [{ property: 'intensity', oldValue: '2', newValue: '3.5' }],
    }),
  ]);
  canvas.remove();
});

it('keeps a three.js object change in the version it was made in', async () => {
  const { canvas, monitor } = mountThreeScene();
  const onApply = vi.fn(async (..._sent: unknown[]) => ({ applied: true }));
  let api: EditToolbarApi | null = null;
  const { findByRole, getByRole } = render(
    <EditPanel
      onToolbarApi={(next) => {
        api = next;
      }}
      selectedElement={canvas}
      hoveredElement={null}
      onSelectElement={() => {}}
      onHoverElement={() => {}}
      targetScope="this-instance"
      onTargetScopeChange={() => {}}
      onlyMedia={undefined}
      onOnlyMediaChange={() => {}}
      elementState="normal"
      onElementStateChange={() => {}}
      onApply={onApply}
      applyStatus={null}
      isToolbarTarget={() => true}
      onDeactivate={() => {}}
    />
  );
  const turnTo = (degrees: string) =>
    fireEvent.change(getByRole('textbox', { name: 'Rotation Y' }), { target: { value: degrees } });
  const counts = () => api!.versions.map((v) => `V${v.id}:${v.count}`).join(' ');

  fireEvent.click(canvas);
  await findByRole('heading', { name: 'Transform' });
  fireEvent.dblClick(canvas);
  turnTo('30');
  await waitFor(() => expect(counts()).toBe('V1:1'));

  act(() => api!.addVersion());
  expect(monitor.rotation.y).toBeCloseTo(Math.PI / 6);
  turnTo('60');
  await waitFor(() => expect(counts()).toBe('V1:1 V2:1'));
  expect(api!.versions[1].summary).toEqual(['rotation [0, 1.0472, 0]']);

  act(() => api!.selectVersion(1));
  expect(monitor.rotation.y).toBeCloseTo(Math.PI / 6);
  act(() => api!.selectVersion(2));
  expect(monitor.rotation.y).toBeCloseTo(Math.PI / 3);

  await act(async () => api!.apply());
  expect(onApply.mock.calls[0][2]).toEqual([
    expect.objectContaining({
      changes: [{ property: 'rotation', oldValue: '[0, 0, 0]', newValue: '[0, 1.0472, 0]' }],
    }),
  ]);
  canvas.remove();
});
