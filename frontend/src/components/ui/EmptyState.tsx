import React from 'react';
import { cn } from '@/lib/utils';

interface EmptyStateProps {
  icon: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
  className?: string;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  icon,
  title,
  description,
  action,
  className,
}) => {
  return (
    <div
      className={cn(
        'rounded-xl border border-dashed border-border-strong bg-surface p-10 text-center flex flex-col items-center justify-center gap-3',
        className
      )}
    >
      <div className="w-10 h-10 rounded-lg bg-surface-muted border border-border flex items-center justify-center text-ink-secondary">
        {icon}
      </div>
      <div className="space-y-1 max-w-md">
        <h3 className="text-sm font-semibold text-ink-primary">{title}</h3>
        <p className="text-xs text-ink-secondary leading-relaxed">{description}</p>
      </div>
      {action && <div className="pt-1">{action}</div>}
    </div>
  );
};
