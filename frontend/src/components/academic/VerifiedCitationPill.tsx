'use client';

import React, { useState } from 'react';
import { VerifiedCitation } from '@/lib/types';
import { CheckCircle2, ExternalLink, ChevronDown, ChevronUp, Quote } from 'lucide-react';

interface VerifiedCitationPillProps {
  citation: VerifiedCitation;
}

export const VerifiedCitationPill: React.FC<VerifiedCitationPillProps> = ({ citation }) => {
  const [isExpanded, setIsExpanded] = useState(false);

  const doiUrl = citation.doi
    ? citation.doi.startsWith('http')
      ? citation.doi
      : `https://doi.org/${citation.doi}`
    : null;

  return (
    <div className="inline-block my-0.5 mr-1.5 align-middle">
      <button
        type="button"
        onClick={() => setIsExpanded(!isExpanded)}
        aria-expanded={isExpanded}
        className="inline-flex items-center gap-1.5 rounded-md border border-border bg-surface-subtle hover:bg-accent-soft hover:border-accent-border px-2 py-1 text-[11px] text-ink-primary cursor-pointer transition-colors select-none group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
        title="Inspect verified citation"
      >
        <CheckCircle2 className="w-3 h-3 text-status-success shrink-0" />
        <span className="font-medium truncate max-w-[200px]">{citation.source_title}</span>
        {citation.page_number && (
          <span className="text-[10px] text-ink-secondary font-mono">p.{citation.page_number}</span>
        )}
        {isExpanded ? (
          <ChevronUp className="w-3 h-3 text-ink-muted" />
        ) : (
          <ChevronDown className="w-3 h-3 text-ink-muted" />
        )}
      </button>

      {isExpanded && (
        <div className="mt-1.5 p-3 rounded-lg border border-border bg-surface text-ink-primary text-xs shadow-card space-y-2 max-w-md">
          <div className="flex items-center justify-between font-semibold border-b border-border pb-1.5">
            <span className="flex items-center gap-1.5 text-ink-primary text-[11px]">
              <CheckCircle2 className="w-3.5 h-3.5 text-status-success" />
              Verified Source Citation
            </span>
            {doiUrl && (
              <a
                href={doiUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-accent hover:text-accent-hover text-[11px] font-medium hover:underline"
              >
                DOI
                <ExternalLink className="w-3 h-3" />
              </a>
            )}
          </div>

          <div className="text-[11px] text-ink-primary">
            <span className="font-medium text-ink-secondary">Source: </span>
            {citation.source_title}
          </div>

          {citation.section_name && (
            <div className="text-[11px] text-ink-primary">
              <span className="font-medium text-ink-secondary">Section: </span>
              {citation.section_name}
            </div>
          )}

          {citation.exact_quote && (
            <div className="bg-surface-subtle rounded-md p-2.5 text-[11px] text-ink-secondary border-l-2 border-accent flex gap-2">
              <Quote className="w-3.5 h-3.5 text-accent shrink-0 mt-0.5" />
              <span className="leading-relaxed italic">&ldquo;{citation.exact_quote}&rdquo;</span>
            </div>
          )}

          <div className="flex items-center justify-between text-[10px] text-ink-muted pt-0.5 font-mono">
            <span>{citation.verification_status}</span>
            {citation.page_number && <span>Page {citation.page_number}</span>}
          </div>
        </div>
      )}
    </div>
  );
};
