/** @vitest-environment jsdom */
import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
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
