import React from 'react';
import { cn } from '@/lib/utils';

interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  interactive?: boolean;
}

export const Card: React.FC<CardProps> = ({
  interactive = false,
  className,
  children,
  ...props
}) => {
  return (
    <div
      className={cn(
        'bg-surface border border-border rounded-xl shadow-subtle',
        interactive && 'transition-colors duration-150 hover:border-border-strong',
        className
      )}
      {...props}
    >
      {children}
    </div>
  );
};
