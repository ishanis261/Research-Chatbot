'use client';

import React, { useState } from 'react';
import { Check, Copy, Download, Quote } from 'lucide-react';
import { Paper } from '@/lib/types';
import {
  CitationFormat,
  formatCitation,
} from '@/lib/citations';

interface CitationExportControlsProps {
  paper: Paper;
}

const FORMAT_LABELS: Record<CitationFormat, string> = {
  bibtex: 'BibTeX',
  ris: 'RIS',
  apa: 'APA',
  ieee: 'IEEE',
};

function downloadCitation(paper: Paper, format: 'bibtex' | 'ris') {
  const content = formatCitation(paper, format);
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const safeTitle = paper.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60) || 'citation';
  link.href = url;
  link.download = `${safeTitle}.${format === 'bibtex' ? 'bib' : 'ris'}`;
  link.click();
  URL.revokeObjectURL(url);
}

export const CitationExportControls: React.FC<CitationExportControlsProps> = ({
  paper,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [format, setFormat] = useState<CitationFormat>('bibtex');
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState<string | null>(null);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(formatCitation(paper, format));
      setCopied(true);
      setCopyError(null);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
      setCopyError('Clipboard access is unavailable in this browser.');
    }
  };

  return (
    <div className="relative inline-flex" onClick={(event) => event.stopPropagation()}>
      <button
        type="button"
        onClick={() => setIsOpen((open) => !open)}
        aria-expanded={isOpen}
        aria-label="Cite or export paper"
        className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-md border border-border bg-surface hover:bg-surface-muted text-ink-secondary hover:text-ink-primary text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
      >
        <Quote className="w-3.5 h-3.5" />
        Cite / Export
      </button>
      {isOpen && (
        <div className="absolute right-0 top-full z-40 mt-2 w-72 rounded-lg border border-border bg-surface p-3 shadow-lg space-y-2.5">
          <label className="block text-[11px] font-medium text-ink-secondary">
            Citation format
            <select
              value={format}
              onChange={(event) => setFormat(event.target.value as CitationFormat)}
              className="mt-1 h-8 w-full rounded-md border border-border bg-surface-subtle px-2 text-xs text-ink-primary"
            >
              {(Object.keys(FORMAT_LABELS) as CitationFormat[]).map((value) => (
                <option key={value} value={value}>
                  {FORMAT_LABELS[value]}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center justify-center gap-1.5 h-8 w-full rounded-md bg-accent px-3 text-xs font-medium text-white hover:bg-accent-hover"
          >
            {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? 'Copied' : `Copy ${FORMAT_LABELS[format]}`}
          </button>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => downloadCitation(paper, 'bibtex')}
              className="inline-flex items-center justify-center gap-1 h-7 rounded-md border border-border bg-surface-subtle text-[11px] font-medium text-ink-secondary hover:text-ink-primary"
            >
              <Download className="w-3 h-3" />
              Download .bib
            </button>
            <button
              type="button"
              onClick={() => downloadCitation(paper, 'ris')}
              className="inline-flex items-center justify-center gap-1 h-7 rounded-md border border-border bg-surface-subtle text-[11px] font-medium text-ink-secondary hover:text-ink-primary"
            >
              <Download className="w-3 h-3" />
              Download .ris
            </button>
          </div>
          {copyError && (
            <p role="status" className="text-[11px] text-status-error">
              {copyError}
            </p>
          )}
        </div>
      )}
    </div>
  );
};
