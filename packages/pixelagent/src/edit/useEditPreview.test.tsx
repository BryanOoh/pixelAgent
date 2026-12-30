/** @vitest-environment jsdom */
import { act, cleanup, fireEvent, render as renderPanel, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { ElementState, TargetScope } from '@pixelagent/shared';
import { useEditPreview } from './useEditPreview';
import { VariablesSection } from './VariablesSection';

type Props = { el: Element | null; scope: TargetScope; state: ElementState };

function render(initial: Props) {
  return renderHook(({ el, scope, state }: Props) => useEditPreview(el, scope, state), {
    initialProps: initial,
  });
}

// jsdom does not implement innerText (returns undefined), which getEditableTextInfo
// reads on every selected element. Mirror it onto textContent so elements behave
// like a browser.
if (!Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'innerText')) {
  Object.defineProperty(HTMLElement.prototype, 'innerText', {
    configurable: true,
    get(this: HTMLElement) {
      return this.textContent;
    },
  });
}

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  document.head.innerHTML = '';
});

describe('useEditPreview — scope', () => {
  it('reapplies a this-instance edit to every instance when scope expands', () => {
    const a = document.createElement('button');
    a.className = 'btn';
    const b = document.createElement('button');
    b.className = 'btn';
    document.body.append(a, b);

    const { result, rerender } = render({ el: a, scope: 'this-instance', state: 'normal' });

    act(() => result.current.updateProperty('font-size', '22px'));
    expect(a.style.fontSize).toBe('22px');
    expect(b.style.fontSize).toBe('');

    rerender({ el: a, scope: 'all-instances', state: 'normal' });
    expect(a.style.fontSize).toBe('22px');
    expect(b.style.fontSize).toBe('22px');
  });

  it('reset reverts inline edits on ALL instances after a scope expand (regression)', () => {
    const a = document.createElement('button');
    a.className = 'btn';
    const b = document.createElement('button');
    b.className = 'btn';
    document.body.append(a, b);

    const { result, rerender } = render({ el: a, scope: 'this-instance', state: 'normal' });

    act(() => result.current.updateProperty('font-size', '22px'));
    rerender({ el: a, scope: 'all-instances', state: 'normal' });
    expect(b.style.fontSize).toBe('22px');

    act(() => result.current.reset());

    // Before the fix `b` (added by the scope expansion) kept its 22px override
    // because initialInlineRef only snapshotted the original this-instance target.
    expect(a.style.fontSize).toBe('');
    expect(b.style.fontSize).toBe('');
  });

  it('revertPreviews clears every instance touched at all-instances scope', () => {
    const a = document.createElement('button');
    a.className = 'btn';
    const b = document.createElement('button');
    b.className = 'btn';
    document.body.append(a, b);

    const { result, rerender } = render({ el: a, scope: 'this-instance', state: 'normal' });
    act(() => result.current.updateProperty('font-size', '22px'));
    rerender({ el: a, scope: 'all-instances', state: 'normal' });

    act(() => result.current.revertPreviews());

    expect(a.style.fontSize).toBe('');
    expect(b.style.fontSize).toBe('');
  });
  it('previews a grid span on the selected item only, whatever the scope', () => {
    const a = document.createElement('div');
    a.className = 'card';
    const b = document.createElement('div');
    b.className = 'card';
    document.body.append(a, b);

    const { result, rerender } = render({ el: a, scope: 'all-instances', state: 'normal' });

    act(() => result.current.updateProperties({ 'grid-column': 'span 2', color: 'red' }));
    expect([a.style.getPropertyValue('grid-column'), a.style.color]).toEqual(['span 2', 'red']);
    expect([b.style.getPropertyValue('grid-column'), b.style.color]).toEqual(['', 'red']);

    rerender({ el: a, scope: 'this-instance', state: 'normal' });
    rerender({ el: a, scope: 'all-instances', state: 'normal' });
    expect(a.style.getPropertyValue('grid-column')).toBe('span 2');
    expect(b.style.getPropertyValue('grid-column')).toBe('');
  });

  it('re-reads the size an edit changed without setting it', () => {
    const style = document.createElement('style');
    style.textContent = '.card { width: 178px } .card[style*="span 2"] { width: 368px }';
    document.head.append(style);
    const a = document.createElement('div');
    a.className = 'card';
    document.body.append(a);

    const b = document.createElement('div');
    document.body.append(b);

    const { result, rerender } = render({ el: a, scope: 'this-instance', state: 'normal' });
    expect(result.current.values.width).toBe('178px');

    act(() => result.current.updateProperties({ 'grid-column': 'span 2' }));
    expect(result.current.values.width).toBe('368px');

    rerender({ el: b, scope: 'this-instance', state: 'normal' });
    rerender({ el: a, scope: 'this-instance', state: 'normal' });
    expect(result.current.values.width).toBe('368px');

    act(() => result.current.updateProperties({ width: '200px' }));
    act(() => result.current.updateProperties({ 'grid-column': 'span 1' }));
    expect(result.current.values.width).toBe('200px');
  });
});

describe('useEditPreview — state', () => {
  it('does not bleed a normal-state edit into the hover preview', () => {
    const a = document.createElement('button');
    a.className = 'only-btn';
    document.body.append(a);

    const { result, rerender } = render({ el: a, scope: 'this-instance', state: 'normal' });

    act(() => result.current.updateProperty('font-size', '22px'));
    expect(a.style.fontSize).toBe('22px');

    rerender({ el: a, scope: 'this-instance', state: 'hover' });
    expect(a.style.fontSize).toBe('');

    rerender({ el: a, scope: 'this-instance', state: 'normal' });
    expect(a.style.fontSize).toBe('22px');
  });

  it('surfaces an existing :hover rule as the inline preview', () => {
    const style = document.createElement('style');
    style.textContent = '.hov:hover { opacity: 0.5; }';
    document.head.appendChild(style);

    const a = document.createElement('button');
    a.className = 'hov';
    document.body.append(a);

    const { rerender } = render({ el: a, scope: 'this-instance', state: 'normal' });
    expect(a.style.opacity).toBe('');

    rerender({ el: a, scope: 'this-instance', state: 'hover' });
    expect(a.style.opacity).toBe('0.5');

    rerender({ el: a, scope: 'this-instance', state: 'normal' });
    expect(a.style.opacity).toBe('');
  });

  it('buckets pending changes by (element, state)', () => {
    const a = document.createElement('button');
    a.className = 'bkt';
    document.body.append(a);

    const { result, rerender } = render({ el: a, scope: 'this-instance', state: 'normal' });

    act(() => result.current.updateProperty('font-size', '22px'));
    rerender({ el: a, scope: 'this-instance', state: 'hover' });
    act(() => result.current.updateProperty('color', 'rgb(255, 0, 0)'));

    expect(result.current.totalPendingCount).toBe(2);
    const buckets = result.current.pendingByElement.get(a);
    expect(buckets?.get('normal')?.map((c) => c.property)).toEqual(['font-size']);
    expect(buckets?.get('hover')?.map((c) => c.property)).toEqual(['color']);
  });
});

describe('useEditPreview — undo', () => {
  it('takes the pending change back together with the style', () => {
    const el = document.createElement('button');
    document.body.append(el);
    const { result } = render({ el, scope: 'this-instance', state: 'normal' });

    act(() => result.current.updateProperty('font-size', '22px'));
    act(() => result.current.updateProperty('font-size', '30px'));
    act(() => result.current.updateProperty('opacity', '0.5'));

    act(() => result.current.undo());
    act(() => result.current.undo());
    expect(el.style.fontSize).toBe('22px');
    expect(result.current.pendingChanges).toMatchObject([{ property: 'font-size', newValue: '22px' }]);

    act(() => result.current.undo());
    expect(el.style.fontSize).toBe('');
    expect(result.current.totalPendingCount).toBe(0);
  });
});

describe('useEditPreview — undo of a drag', () => {
  it('takes a whole drag back in one step, and the edit before it in the next', () => {
    const el = document.createElement('p');
    document.body.append(el);
    const { result } = render({ el, scope: 'this-instance', state: 'normal' });

    act(() => result.current.updateProperty('font-size', '18px'));
    window.dispatchEvent(new Event('pointerdown'));
    for (const size of ['19px', '20px', '21px']) {
      act(() => result.current.updateProperty('font-size', size));
    }
    window.dispatchEvent(new Event('pointerup'));
    act(() => result.current.updateProperty('color', 'red'));

    act(() => result.current.undo());
    expect(el.style.fontSize).toBe('21px');
    act(() => result.current.undo());
    expect(el.style.fontSize).toBe('18px');
    act(() => result.current.undo());
    expect(el.style.fontSize).toBe('');
  });
});

describe('useEditPreview — compare', () => {
  it('shows the original while peeking and puts every edit back after', () => {
    const el = document.createElement('p');
    el.style.color = 'red';
    el.textContent = 'Before';
    document.body.append(el);

    const { result } = render({ el, scope: 'this-instance', state: 'normal' });
    act(() => result.current.updateProperty('color', 'blue'));
    act(() => result.current.updateProperty('font-size', '22px'));
    act(() => result.current.updateText('After'));

    let putBack = () => {};
    act(() => {
      putBack = result.current.peekOriginal();
    });
    expect([el.style.color, el.style.fontSize, el.textContent]).toEqual(['red', '', 'Before']);
    expect(result.current.totalPendingCount).toBe(3);

    act(() => putBack());
    expect([el.style.color, el.style.fontSize, el.textContent]).toEqual(['blue', '22px', 'After']);
    expect(result.current.totalPendingCount).toBe(3);

    act(() => result.current.reset());
    expect([el.style.color, el.style.fontSize, el.textContent]).toEqual(['red', '', 'Before']);
  });
});

describe('useEditPreview — text', () => {
  it('reset reverts text edits on ALL instances to their own originals (regression)', () => {
    const a = document.createElement('a');
    a.className = 'lnk';
    a.textContent = 'One';
    const b = document.createElement('a');
    b.className = 'lnk';
    b.textContent = 'Two';
    document.body.append(a, b);

    const { result, rerender } = render({ el: a, scope: 'this-instance', state: 'normal' });
    expect(result.current.textKind).toBe('textContent');

    rerender({ el: a, scope: 'all-instances', state: 'normal' });
    act(() => result.current.updateText('ZZZ'));
    expect(a.textContent).toBe('ZZZ');
    expect(b.textContent).toBe('ZZZ');

    act(() => result.current.reset());

    // Before the fix `b` kept 'ZZZ' because initialTextRef held a single snapshot.
    expect(a.textContent).toBe('One');
    expect(b.textContent).toBe('Two');
  });
});

describe('useEditPreview — other elements', () => {
  it('can reset an edit that only touched a descendant of the selection', () => {
    const section = document.createElement('section');
    const child = document.createElement('p');
    section.append(child);
    document.body.append(section);

    const { result } = render({ el: section, scope: 'this-instance', state: 'normal' });
    expect(result.current.canReset).toBe(false);

    act(() =>
      result.current.updateElements({}, [{ element: child, changes: { 'font-size': '22px' } }])
    );
    expect(child.style.fontSize).toBe('22px');
    expect(result.current.canReset).toBe(true);

    act(() => result.current.reset());
    expect(child.style.fontSize).toBe('');
    expect(result.current.canReset).toBe(false);
  });
});

describe('useEditPreview — several elements', () => {
  it('revertPreviews reverts every edited element, not only the selected one', () => {
    const a = document.createElement('p');
    a.textContent = 'First';
    const b = document.createElement('button');
    b.style.fontSize = '12px';
    document.body.append(a, b);

    const { result, rerender } = render({ el: a, scope: 'this-instance', state: 'normal' });
    act(() => result.current.updateProperty('font-weight', '700'));
    act(() => result.current.updateText('Changed'));

    rerender({ el: b, scope: 'this-instance', state: 'normal' });
    act(() => result.current.updateProperty('font-size', '30px'));

    rerender({ el: a, scope: 'this-instance', state: 'normal' });
    rerender({ el: b, scope: 'this-instance', state: 'normal' });
    expect(result.current.totalPendingCount).toBe(3);

    act(() => {
      result.current.clearAllPending();
      result.current.revertPreviews();
    });

    expect(a.style.fontWeight).toBe('');
    expect(a.textContent).toBe('First');
    expect(b.style.fontSize).toBe('12px');
  });

  it('after a partial Apply keeps the unwritten change previewed, pending and resettable', () => {
    const a = document.createElement('p');
    const b = document.createElement('h2');
    document.body.append(a, b);

    const { result, rerender } = render({ el: a, scope: 'this-instance', state: 'normal' });
    act(() => result.current.updateProperty('font-size', '22px'));
    act(() => result.current.updateProperty('color', 'red'));
    rerender({ el: b, scope: 'this-instance', state: 'normal' });
    act(() => result.current.updateProperty('font-size', '30px'));

    const keep = new Map([
      [a as Element, new Map([['normal' as const, [{ property: 'color', oldValue: '', newValue: 'red' }]]])],
    ]);
    act(() => {
      result.current.revertPreviews(keep);
      result.current.clearAllPending(keep);
    });

    expect(a.style.color).toBe('red');
    expect(a.style.fontSize).toBe('');
    expect(b.style.fontSize).toBe('');
    expect(result.current.totalPendingCount).toBe(1);

    act(() => result.current.reset());
    expect(a.style.color).toBe('');
  });

  it('keeps the original value as oldValue when an edited element is selected again', () => {
    const a = document.createElement('p');
    a.textContent = 'First';
    a.style.fontSize = '12px';
    const b = document.createElement('button');
    document.body.append(a, b);

    const { result, rerender } = render({ el: a, scope: 'this-instance', state: 'normal' });
    act(() => result.current.updateProperty('font-size', '22px'));
    act(() => result.current.updateText('Changed'));

    rerender({ el: b, scope: 'this-instance', state: 'normal' });
    rerender({ el: a, scope: 'this-instance', state: 'normal' });
    expect(result.current.values['font-size']).toBe('22px');
    expect(a.style.fontSize).toBe('22px');

    act(() => result.current.updateProperty('font-size', '30px'));
    act(() => result.current.updateText('Again'));
    expect(result.current.pendingChanges).toEqual([
      { property: 'font-size', oldValue: '12px', newValue: '30px' },
      { property: 'textContent', oldValue: 'First', newValue: 'Again' },
    ]);

    act(() => result.current.updateProperty('font-size', '12px'));
    expect(result.current.pendingChanges.map((c) => c.property)).toEqual(['textContent']);
  });

  it('takes the state overlay off an element when another one is selected', () => {
    const style = document.createElement('style');
    style.textContent = '.hov:hover { opacity: 0.5; cursor: pointer; }';
    document.head.appendChild(style);
    const a = document.createElement('button');
    a.className = 'hov';
    const b = document.createElement('button');
    document.body.append(a, b);

    const { result, rerender } = render({ el: a, scope: 'this-instance', state: 'normal' });
    act(() => result.current.updateProperty('font-size', '22px'));
    rerender({ el: a, scope: 'this-instance', state: 'hover' });
    act(() => result.current.updateProperty('color', 'rgb(255, 0, 0)'));
    expect(a.style.opacity).toBe('0.5');

    rerender({ el: b, scope: 'this-instance', state: 'hover' });
    expect(a.style.opacity).toBe('');
    expect(a.style.cursor).toBe('');
    expect(a.style.color).toBe('');
    expect(a.style.fontSize).toBe('22px');

    rerender({ el: a, scope: 'this-instance', state: 'hover' });
    expect(a.style.opacity).toBe('0.5');
    expect(a.style.color).toBe('rgb(255, 0, 0)');
    expect(result.current.totalPendingCount).toBe(2);

    rerender({ el: a, scope: 'this-instance', state: 'normal' });
    expect(a.style.cursor).toBe('');
    expect(a.style.fontSize).toBe('22px');
  });
});

describe('useEditPreview — versions', () => {
  it('keeps each version’s edits apart and puts the selected one on the page', () => {
    const a = document.createElement('button');
    const b = document.createElement('p');
    b.textContent = 'Before';
    document.body.append(a, b);
    const { result, rerender } = render({ el: a, scope: 'this-instance', state: 'normal' });

    act(() => result.current.updateProperty('font-size', '22px'));
    act(() => result.current.addVersion());
    expect(result.current.versions).toEqual([
      { id: 1, count: 1, summary: ['font-size 22px'] },
      { id: 2, count: 1, summary: ['font-size 22px'] },
    ]);
    expect(result.current.activeVersion).toBe(2);
    expect(a.style.fontSize).toBe('22px');
    expect(result.current.canUndo).toBe(false);

    act(() => result.current.updateProperty('font-size', '30px'));
    rerender({ el: b, scope: 'this-instance', state: 'normal' });
    act(() => result.current.updateProperty('color', 'red'));
    act(() => result.current.updateText('After'));
    expect(result.current.versions[1]).toMatchObject({
      count: 3,
      summary: ['text After', 'color red', 'font-size 30px'],
    });

    act(() => result.current.selectVersion(1));
    expect([a.style.fontSize, b.style.color, b.textContent]).toEqual(['22px', '', 'Before']);
    expect(result.current.totalPendingCount).toBe(1);
    expect(result.current.pendingByElement.get(a)?.get('normal')).toMatchObject([
      { property: 'font-size', newValue: '22px' },
    ]);
    expect(result.current.pendingByElement.has(b)).toBe(false);

    act(() => result.current.selectVersion(2));
    expect([a.style.fontSize, b.style.color, b.textContent]).toEqual(['30px', 'red', 'After']);
    expect(result.current.values.color).toBe('red');

    act(() => result.current.reset());
    expect([a.style.fontSize, b.style.color, b.textContent]).toEqual(['', '', 'Before']);
    expect(result.current.versions).toEqual([
      { id: 1, count: 1, summary: ['font-size 22px'] },
      { id: 2, count: 0, summary: [] },
    ]);

    act(() => result.current.selectVersion(1));
    expect(a.style.fontSize).toBe('22px');
  });

  it('undoes inside the selected version only, and deletes any version but the last', () => {
    const el = document.createElement('button');
    document.body.append(el);
    const { result } = render({ el, scope: 'this-instance', state: 'normal' });

    act(() => result.current.updateProperty('font-size', '22px'));
    act(() => result.current.addVersion());
    act(() => result.current.updateProperty('font-size', '30px'));
    act(() => result.current.addVersion());
    act(() => result.current.updateProperty('font-size', '40px'));

    act(() => result.current.selectVersion(1));
    act(() => result.current.undo());
    expect(el.style.fontSize).toBe('');
    expect(result.current.canUndo).toBe(false);

    act(() => result.current.removeVersion(2));
    expect(result.current.versions.map((v) => v.id)).toEqual([1, 3]);
    expect(result.current.removedVersion).toBe(2);
    expect(el.style.fontSize).toBe('');

    act(() => result.current.restoreVersion());
    expect(result.current.versions.map((v) => v.id)).toEqual([1, 2, 3]);
    expect(result.current.removedVersion).toBeNull();
    act(() => result.current.selectVersion(2));
    expect(el.style.fontSize).toBe('30px');
    act(() => result.current.removeVersion(2));
    act(() => result.current.restoreVersion());
    act(() => result.current.selectVersion(2));
    expect(el.style.fontSize).toBe('30px');
    act(() => result.current.removeVersion(2));
    act(() => result.current.selectVersion(1));

    act(() => result.current.removeVersion(1));
    expect(result.current.versions).toEqual([{ id: 3, count: 1, summary: ['font-size 40px'] }]);
    expect(result.current.activeVersion).toBe(3);
    expect(el.style.fontSize).toBe('40px');

    act(() => result.current.removeVersion(3));
    expect(result.current.versions).toHaveLength(1);
    expect(el.style.fontSize).toBe('40px');
  });
});

describe('useEditPreview — variables', () => {
  function Panel({ el }: { el: Element }) {
    const edit = useEditPreview(el, 'this-instance', 'normal');
    return (
      <>
        <VariablesSection
          selectedElement={el}
          pendingByElement={edit.pendingByElement}
          restores={edit.restores}
          onChange={edit.updateVariable}
        />
        <button onClick={edit.undo}>Undo</button>
        <button onClick={edit.reset} disabled={!edit.canReset}>
          Reset
        </button>
      </>
    );
  }

  it('the field follows Undo and Reset, and still says Apply can write it', () => {
    const style = document.createElement('style');
    style.textContent = '.theme { --space: 24px; } .card { padding: var(--space); }';
    document.head.append(style);
    const card = document.createElement('div');
    card.className = 'card';
    const theme = document.createElement('div');
    theme.className = 'theme';
    theme.append(card);
    document.body.append(theme);

    const view = renderPanel(<Panel el={card} />);
    const field = view.getByLabelText('--space') as HTMLInputElement;
    fireEvent.change(field, { target: { value: '30px' } });
    fireEvent.change(field, { target: { value: '37px' } });

    fireEvent.click(view.getByText('Undo'));
    expect(field.value).toBe('30px');
    expect(view.queryByText(/Apply cannot write it/)).toBeNull();

    fireEvent.click(view.getByText('Undo'));
    expect(field.value).toBe('24px');

    fireEvent.change(field, { target: { value: '40px' } });
    fireEvent.click(view.getByText('Reset'));
    expect(field.value).toBe('24px');
  });
});
