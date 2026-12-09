import React from 'react';
import { cn } from '@/lib/utils';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger';
  size?: 'xs' | 'sm' | 'md' | 'lg';
}

const VARIANT_CLASSES: Record<NonNullable<ButtonProps['variant']>, string> = {
  primary:
    'bg-gradient-to-r from-accent to-accent-secondary text-white hover:brightness-110 border border-white/10 shadow-subtle',
  secondary:
    'bg-surface-muted text-ink-primary hover:bg-border border border-border',
  outline:
    'bg-surface text-ink-primary hover:bg-surface-subtle border border-border shadow-subtle',
  ghost:
    'bg-transparent text-ink-secondary hover:text-ink-primary hover:bg-surface-muted border border-transparent',
  danger:
    'bg-status-errorBg text-status-error hover:brightness-125 border border-status-errorBorder',
};

const SIZE_CLASSES: Record<NonNullable<ButtonProps['size']>, string> = {
  xs: 'h-7 px-2.5 text-[11px] rounded-md gap-1',
  sm: 'h-8 px-3 text-xs rounded-lg gap-1.5',
  md: 'h-9 px-3.5 text-xs rounded-lg gap-2',
  lg: 'h-10 px-4 text-sm rounded-lg gap-2',
};

export const Button: React.FC<ButtonProps> = ({
  variant = 'outline',
  size = 'md',
  className,
  children,
  ...props
}) => {
  return (
    <button
      className={cn(
        'inline-flex items-center justify-center font-medium transition-all duration-200 hover:-translate-y-px focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 disabled:opacity-50 disabled:pointer-events-none disabled:hover:translate-y-0 select-none',
        VARIANT_CLASSES[variant],
        SIZE_CLASSES[size],
        className
      )}
      {...props}
    >
      {children}
    </button>
  );
};
