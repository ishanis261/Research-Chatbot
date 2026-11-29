import React from 'react';
import { RESEARCH_DOMAINS } from '@/lib/domains';
import { ResearchDomain } from '@/lib/types';
import {
  Cpu,
  HeartPulse,
  Dna,
  Wrench,
  Sprout,
  Globe,
  Users,
} from 'lucide-react';

interface DomainBadgeProps {
  domain: ResearchDomain;
  size?: 'sm' | 'md' | 'lg';
  showIcon?: boolean;
}

const ICON_MAP = {
  Cpu,
  HeartPulse,
  Dna,
  Wrench,
  Sprout,
  Globe,
  Users,
};

export const DomainBadge: React.FC<DomainBadgeProps> = ({
  domain,
  size = 'md',
  showIcon = true,
}) => {
  const meta = RESEARCH_DOMAINS[domain] || RESEARCH_DOMAINS.computer_science_ai;
  const IconComponent = (ICON_MAP as Record<string, React.ComponentType<{ className?: string }>>)[meta.iconName] || Cpu;

  const sizeClasses = {
    sm: 'text-[11px] px-2 py-0.5 gap-1',
    md: 'text-xs px-2.5 py-0.5 gap-1.5 font-medium',
    lg: 'text-xs px-3 py-1 gap-1.5 font-medium',
  };

  return (
    <span
      className={`inline-flex items-center rounded-md border font-medium whitespace-nowrap ${meta.badgeBg} ${meta.badgeText} ${sizeClasses[size]}`}
    >
      {showIcon && <IconComponent className={size === 'sm' ? 'w-3 h-3' : 'w-3.5 h-3.5'} />}
      <span>{meta.shortLabel}</span>
    </span>
  );
};
