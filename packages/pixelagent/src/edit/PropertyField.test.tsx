/** @vitest-environment jsdom */
import { useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ColorPickerPopover } from './ColorPickerPopover';
import { ColorTokenPopover } from './ColorTokenPopover';
import { PropertyField } from './PropertyField';

function Harness({
  seen,
  property = 'font-size',
  label = 'Font size',
  initial = '14px',
}: {
  seen: string[];
  property?: string;
  label?: string;
  initial?: string;
}) {
  const [value, setValue] = useState(initial);
  return (
    <PropertyField
      property={property}
      label={label}
      value={value}
      onChange={(next) => {
        seen.push(next);
        setValue(next);
      }}
    />
  );
}

afterEach(cleanup);

describe('PropertyField', () => {
  it('keeps the same input while a bare number is typed and commits it as px', () => {
    const seen: string[] = [];
    render(<Harness seen={seen} />);
    const input = screen.getByLabelText('Font size value') as HTMLInputElement;

    fireEvent.change(input, { target: { value: '1' } });
    fireEvent.change(input, { target: { value: '18' } });

    expect(screen.getByLabelText('Font size value')).toBe(input);
    expect(input.value).toBe('18');
    expect(seen).toEqual(['1px', '18px']);
  });

  it('reads a percentage or a bare number above 1 typed into Opacity as a percentage', () => {
    const seen: string[] = [];
    render(
      <PropertyField property="opacity" label="Opacity" value="1" onChange={(v) => seen.push(v)} />
    );
    const input = screen.getByLabelText('Opacity value') as HTMLInputElement;
    expect(input.value).toBe('100%');

    fireEvent.change(input, { target: { value: '80' } });
    fireEvent.change(input, { target: { value: '45%' } });
    fireEvent.change(input, { target: { value: '0.5' } });
    fireEvent.change(input, { target: { value: '250' } });

    expect(seen).toEqual(['0.8', '0.45', '0.5', '1']);
  });

  it('shows a fractional width as whole pixels at rest and in full while focused', () => {
    render(<Harness seen={[]} property="width" label="Width" initial="150.531px" />);
    const input = screen.getByLabelText('Width value') as HTMLInputElement;

    expect(input.value).toBe('151px');
    fireEvent.focus(input);
    expect(input.value).toBe('150.531px');
  });

  it('nudges Letter spacing by a tenth of a pixel and adds px to a bare number', () => {
    const seen: string[] = [];
    render(<Harness seen={seen} property="letter-spacing" label="Letter spacing" initial="0px" />);
    const input = screen.getByLabelText('Letter spacing value') as HTMLInputElement;

    fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.change(input, { target: { value: '1.5' } });

    expect(seen).toEqual(['-0.1px', '-0.2px', '1.5px']);
  });
});

it('applies a picked colour token by its name, not its value', () => {
  const onApply = vi.fn();
  const { getByLabelText, getByRole } = render(
    <ColorTokenPopover
      presets={[{ id: 'color-ink', name: 'Ink', value: '#0a0a0a', varName: '--color-ink' }]}
      value="rgb(255, 255, 255)"
      onApply={onApply}
    />
  );
  fireEvent.click(getByLabelText('Color tokens'));
  fireEvent.click(getByRole('option', { name: /Ink/ }));
  expect(onApply).toHaveBeenCalledWith('var(--color-ink)');
});

it('edits the value of a colour token that Apply can write, and offers no edit for the rest', () => {
  const onEdit = vi.fn();
  const ink = { id: 'color-ink', name: 'Ink', value: '#0a0a0a', varName: '--color-ink' };
  const { getByLabelText, queryByLabelText } = render(
    <ColorTokenPopover
      presets={[ink, { id: 'color-brand', name: 'Brand', value: '#ff0000', varName: '--color-brand' }]}
      value="rgb(255, 255, 255)"
      onApply={vi.fn()}
      editable={new Set(['--color-ink'])}
      onEdit={onEdit}
    />
  );
  fireEvent.click(getByLabelText('Color tokens'));
  expect(queryByLabelText('Edit Brand')).toBeNull();
  fireEvent.click(getByLabelText('Edit Ink'));
  fireEvent.click(getByLabelText('--color-ink: #0A0A0A'));
  fireEvent.change(getByLabelText('Hex'), { target: { value: '112233' } });
  expect(onEdit).toHaveBeenCalledWith(ink, '#112233');
});

it('saves the current colour as a new token under a name no token has yet', () => {
  const onCreate = vi.fn();
  const onApply = vi.fn();
  const { getByLabelText, getByRole } = render(
    <ColorTokenPopover
      presets={[{ id: 'color-ink', name: 'Ink', value: '#0a0a0a', varName: '--color-ink' }]}
      value="rgb(194, 65, 12)"
      onApply={onApply}
      onCreate={onCreate}
    />
  );
  fireEvent.click(getByLabelText('Color tokens'));
  fireEvent.click(getByRole('button', { name: 'New token from #C2410C' }));
  const save = getByRole('button', { name: 'Save token' }) as HTMLButtonElement;
  fireEvent.change(getByLabelText('Token name'), { target: { value: '--color-ink' } });
  expect(save.disabled).toBe(true);
  fireEvent.change(getByLabelText('Token name'), { target: { value: '--color-Brand Warm' } });
  fireEvent.click(save);
  expect(onCreate).toHaveBeenCalledWith('--color-brand-warm', '#c2410c');
  expect(onApply).toHaveBeenCalledWith('var(--color-brand-warm)');
});

it('takes a hex colour typed one character at a time, and three digits on Enter', () => {
  const onChange = vi.fn();
  function Field() {
    const [value, setValue] = useState('#ffffff');
    return (
      <ColorPickerPopover
        label="Color"
        value={value}
        onChange={(next) => {
          onChange(next);
          setValue(next);
        }}
      />
    );
  }
  const { getByLabelText } = render(<Field />);
  fireEvent.click(getByLabelText('Color: #FFFFFF'));
  const hex = getByLabelText('Hex') as HTMLInputElement;
  const type = (text: string) => {
    hex.focus();
    fireEvent.change(hex, { target: { value: '' } });
    for (const key of text) fireEvent.change(hex, { target: { value: hex.value + key } });
  };

  type('ff303');
  expect(hex.value).toBe('FF303');
  expect(onChange).not.toHaveBeenCalled();
  fireEvent.change(hex, { target: { value: hex.value + '0' } });
  expect(onChange.mock.calls).toEqual([['#ff3030']]);

  type('0af');
  fireEvent.keyDown(hex, { key: 'Enter' });
  expect(onChange).toHaveBeenLastCalledWith('#00aaff');
  expect(hex.value).toBe('00AAFF');
});
