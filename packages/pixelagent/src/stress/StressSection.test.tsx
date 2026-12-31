/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { getCssSelector } from '@pixelagent/shared';
import { afterEach, expect, it, vi } from 'vitest';
import { CheckPanel } from '../check/CheckPanel';
import { componentAt, nameOf, widerThan } from './componentAt';

vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });

afterEach(() => {
  onClose.mockClear();
  cleanup();
  document.body.innerHTML = '';
});

const CARD = 'background: white; border-radius: 12px';
const onClose = vi.fn();

it('stretches the component clicked on the page, a wider one, then the whole page', () => {
  document.body.innerHTML = `
    <main>
      <div id="row">
        <div id="paid" style="${CARD}"><h3 id="title">Paid</h3><p>Now</p></div>
        <div style="${CARD}"><h3 id="other">Overdue</h3><p>Late</p></div>
      </div>
      <p id="foot">Total</p>
    </main>`;
  const texts = () => ['title', 'other', 'foot'].map((id) => document.getElementById(id)!.textContent);
  const title = document.getElementById('title')!;
  document.elementsFromPoint = () => [title];
  const pageClick = vi.fn();
  title.addEventListener('click', pageClick);
  render(
    <div data-pixelagent-root="">
      <CheckPanel
        annotations={[]}
        onAddNote={vi.fn()}
        fixes={new Map()}
        onFixesChange={vi.fn()}
        onApply={vi.fn()}
        applyStatus={null}
        onClose={onClose}
      />
    </div>
  );
  const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
  expect(screen.getByText(/to click the page/)).toBeTruthy();

  document.elementsFromPoint = () => [document.querySelector('main')!];
  fireEvent.click(document.querySelector('main')!);
  expect(texts()).toEqual(['Paid', 'Overdue', 'Total']);
  document.elementsFromPoint = () => [title];

  fireEvent.keyDown(window, { key: 'Alt' });
  fireEvent.click(title);
  fireEvent.keyUp(window, { key: 'Alt' });
  expect(pageClick).toHaveBeenCalledTimes(1);
  expect(texts()).toEqual(['Paid', 'Overdue', 'Total']);

  fireEvent.click(title);
  expect(pageClick).toHaveBeenCalledTimes(1);
  expect(texts()).toEqual(['PaidPaid', 'Overdue', 'Total']);

  document.elementsFromPoint = () => [document.getElementById('other')!];
  fireEvent.mouseMove(document.getElementById('other')!);
  expect(document.querySelector('.pa-outline-receded')).toBeNull();
  document.elementsFromPoint = () => [title];

  press('Wider');
  expect(texts()).toEqual(['PaidPaid', 'OverdueOverdue', 'Total']);

  press('Whole page');
  expect(texts()).toEqual(['PaidPaid', 'OverdueOverdue', 'TotalTotal']);

  fireEvent.click(title);
  fireEvent.keyDown(document.body, { key: 'Escape' });
  expect(texts()).toEqual(['Paid', 'Overdue', 'Total']);
  expect(screen.queryByRole('button', { name: 'Whole page' })).toBeNull();
  expect(onClose).not.toHaveBeenCalled();

  fireEvent.keyDown(document.body, { key: 'Escape' });
  expect(onClose).toHaveBeenCalledTimes(1);
});

it('does not count a note on one card as a note on every card like it', () => {
  document.body.innerHTML = `
    <main><div id="a" style="${CARD}"><h3 class="t">Paid</h3><i>1</i></div><div id="b" style="${CARD}"><h3 class="t">Late</h3><i>2</i></div></main>`;
  const heads = [...document.querySelectorAll('.t')];
  for (const head of heads) {
    Object.defineProperty(head, 'clientWidth', { value: 50 });
    Object.defineProperty(head, 'scrollWidth', { get: () => (head.textContent!.length > 4 ? 90 : 50) });
  }
  document.elementsFromPoint = () => [heads[0]];
  const note = {
    id: '1',
    selector: getCssSelector(heads[0]),
    note: 'Text overflows by 40px at ×2 length',
    createdAt: 0,
  };
  render(
    <div data-pixelagent-root="">
      <CheckPanel
        annotations={[note]}
        onAddNote={vi.fn()}
        fixes={new Map()}
        onFixesChange={vi.fn()}
        onApply={vi.fn()}
        applyStatus={null}
        onClose={onClose}
      />
    </div>
  );
  fireEvent.click(heads[0]);
  expect(screen.getAllByRole('button', { name: 'Note added' })).toHaveLength(1);
  fireEvent.click(screen.getByRole('button', { name: 'Wider' }));
  expect(screen.getByTitle('2 elements')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Note added' })).toBeNull();
});

it('takes the innermost component around an element, else the group it sits in', () => {
  document.body.innerHTML = `
    <header id="top"><nav id="nav"><a id="link">Home</a></nav><b id="logo">Acme</b></header>
    <aside id="side"><p id="menu">Menu</p></aside>
    <section id="hero">
      <div id="square"><h3 id="headline">Hi</h3><p>There</p></div>
      <button id="cta"><span id="label">Go</span></button>
    </section>
    <p id="loose">Text</p>`;
  const at = (id: string) => {
    return componentAt(document.getElementById(id)!).id;
  };
  expect(['link', 'logo', 'menu', 'label', 'headline', 'square', 'loose'].map(at)).toEqual([
    'nav', 'top', 'side', 'cta', 'square', 'square', 'loose',
  ]);
});

it('widens past wrappers that add no text, and ends at the page', () => {
  document.body.innerHTML = `
    <section id="plans"><h2>Plans</h2><div><div id="card" style="${CARD}"><b>Pro</b><i>$9</i></div></div></section>`;
  const plans = widerThan(document.getElementById('card')!);
  expect(plans?.id).toBe('plans');
  expect(widerThan(plans!)).toBeNull();
});

it('picks the control a key press activated, not what sits at the corner of the page', () => {
  document.body.innerHTML = `
    <main>
      <div style="${CARD}"><h3>Paid</h3><button id="open">Open</button></div>
      <p id="foot">Total</p>
    </main>`;
  const open = document.getElementById('open')!;
  document.elementsFromPoint = () => [document.getElementById('foot')!];
  render(
    <div data-pixelagent-root="">
      <CheckPanel
        annotations={[]}
        onAddNote={vi.fn()}
        fixes={new Map()}
        onFixesChange={vi.fn()}
        onApply={vi.fn()}
        applyStatus={null}
        onClose={onClose}
      />
    </div>
  );
  fireEvent.click(open, { detail: 0 });
  expect([open.textContent, document.getElementById('foot')!.textContent]).toEqual(['OpenOpen', 'Total']);
});

it('names a box with no id, class or text of its own by its React component', () => {
  function Plan() {
    return (
      <div>
        <b className="tier">Pro</b>
        <i>$9</i>
      </div>
    );
  }
  const { container } = render(<Plan />);
  expect(nameOf(container.firstElementChild!)).toBe('Plan');
  expect(nameOf(container.querySelector('b')!)).toBe('b.tier');
});
