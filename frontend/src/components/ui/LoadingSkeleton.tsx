import React from 'react';
import { cn } from '@/lib/utils';

interface LoadingSkeletonProps {
  count?: number;
  className?: string;
}

export const LoadingSkeleton: React.FC<LoadingSkeletonProps> = ({
  count = 3,
  className,
}) => {
  return (
    <div className={cn('space-y-3', className)}>
      {Array.from({ length: count }).map((_, idx) => (
        <div
          key={idx}
          className="rounded-xl border border-border bg-surface p-5 space-y-3 animate-pulse"
        >
          <div className="flex items-center gap-2">
            <div className="h-4 w-20 rounded bg-surface-muted" />
            <div className="h-4 w-14 rounded bg-surface-subtle" />
          </div>
          <div className="h-5 w-3/4 rounded bg-surface-muted" />
          <div className="h-3 w-1/2 rounded bg-surface-subtle" />
          <div className="h-10 w-full rounded bg-surface-subtle" />
        </div>
      ))}
    </div>
  );
};
