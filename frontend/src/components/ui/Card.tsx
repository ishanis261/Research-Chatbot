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
        'glass-panel animate-fade-in rounded-xl',
        interactive &&
          'transition-all duration-200 hover:-translate-y-0.5 hover:border-accent/40 hover:shadow-popover',
        className
      )}
      {...props}
    >
      {children}
    </div>
  );
};
