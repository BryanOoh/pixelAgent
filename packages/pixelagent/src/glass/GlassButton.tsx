import type { ButtonHTMLAttributes, ReactNode } from 'react';

export type GlassButtonVariant = 'regular' | 'ghost' | 'glass-primary' | 'icon';

interface GlassButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: GlassButtonVariant;
  children: ReactNode;
}

export function GlassButton({
  variant = 'regular',
  className = '',
  children,
  onPointerDown,
  ...props
}: GlassButtonProps) {
  return (
    <button
      type="button"
      className={`pa-glass-btn pa-glass-btn--${variant} ${className}`.trim()}
      {...props}
      onPointerDown={(e) => {
        const rect = e.currentTarget.getBoundingClientRect();
        e.currentTarget.style.setProperty('--pa-press-x', `${e.clientX - rect.left}px`);
        e.currentTarget.style.setProperty('--pa-press-y', `${e.clientY - rect.top}px`);
        onPointerDown?.(e);
      }}
    >
      {children}
    </button>
  );
}
