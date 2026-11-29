import React from 'react';
import { Sparkles } from 'lucide-react';

interface SuggestionBadgeProps {
  label?: string;
  size?: 'sm' | 'md';
}

export const SuggestionBadge: React.FC<SuggestionBadgeProps> = ({
  label = 'AI Suggestion',
  size = 'md',
}) => {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-md border border-accent-border bg-accent-soft text-accent font-medium ${
        size === 'sm' ? 'text-[10px] px-2 py-0.5' : 'text-xs px-2.5 py-0.5'
      }`}
    >
      <Sparkles className={size === 'sm' ? 'w-2.5 h-2.5' : 'w-3 h-3'} />
      <span>{label}</span>
    </span>
  );
};
