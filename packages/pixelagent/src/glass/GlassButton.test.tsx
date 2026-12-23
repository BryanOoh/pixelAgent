/** @vitest-environment jsdom */
import { expect, it, vi } from 'vitest';
import { fireEvent, render } from '@testing-library/react';
import { GlassButton } from './GlassButton';

it('records the press point and still calls the consumer handler', () => {
  const onPointerDown = vi.fn();
  const { getByRole } = render(<GlassButton onPointerDown={onPointerDown}>Apply</GlassButton>);
  const button = getByRole('button');
  fireEvent(button, new MouseEvent('pointerdown', { bubbles: true, clientX: 12, clientY: 7 }));
  expect(button.style.getPropertyValue('--pa-press-x')).toBe('12px');
  expect(button.style.getPropertyValue('--pa-press-y')).toBe('7px');
  expect(onPointerDown).toHaveBeenCalledOnce();
});
