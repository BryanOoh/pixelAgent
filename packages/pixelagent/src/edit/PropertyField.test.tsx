/** @vitest-environment jsdom */
import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PropertyField } from './PropertyField';

function Harness({ seen }: { seen: string[] }) {
  const [value, setValue] = useState('14px');
  return (
    <PropertyField
      property="font-size"
      label="Font size"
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

  it('reads a bare number above 1 typed into Opacity as a percentage', () => {
    const seen: string[] = [];
    render(
      <PropertyField property="opacity" label="Opacity" value="1" onChange={(v) => seen.push(v)} />
    );
    const input = screen.getByLabelText('Opacity value') as HTMLInputElement;
    expect(input.value).toBe('100%');

    fireEvent.change(input, { target: { value: '80' } });
    fireEvent.change(input, { target: { value: '0.5' } });
    fireEvent.change(input, { target: { value: '250' } });

    expect(seen).toEqual(['0.8', '0.5', '1']);
  });
});
