import React from 'react';
import { ShieldAlert } from 'lucide-react';

interface ClinicalDisclaimerBannerProps {
  className?: string;
}

export const ClinicalDisclaimerBanner: React.FC<ClinicalDisclaimerBannerProps> = ({
  className = '',
}) => {
  return (
    <div
      className={`rounded-xl border border-status-warningBorder bg-status-warningBg px-4 py-3 text-ink-primary ${className}`}
    >
      <div className="flex items-start gap-2.5">
        <ShieldAlert className="w-4 h-4 text-status-warning shrink-0 mt-0.5" />
        <p className="text-xs leading-relaxed text-ink-secondary">
          <span className="font-semibold">Academic &amp; Literature Scope Notice: </span>
          ResearchMind AI synthesizes published scientific literature for scholarly evaluation and educational review only. Its outputs <strong>must not</strong> be used as clinical diagnostic judgments, medical treatment protocols, or direct healthcare decisions.
        </p>
      </div>
    </div>
  );
};
