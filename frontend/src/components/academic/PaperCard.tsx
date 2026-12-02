'use client';

import React, { useEffect, useState } from 'react';
import { Paper, ResearchDomain } from '@/lib/types';
import { DomainBadge } from './DomainBadge';
import { formatNumber, generateBibTeX } from '@/lib/utils';
import {
  buildSafeArxivUrl,
  buildSafeDoiUrl,
  buildSafePubmedUrl,
  sanitizeExternalUrl,
} from '@/lib/url-safety';
import {
  Bookmark,
  BookmarkCheck,
  ExternalLink,
  FileText,
  Quote,
  Check,
  Copy,
  ChevronDown,
  ChevronUp,
  ShieldCheck,
  AlertTriangle,
  Info,
  Maximize2,
} from 'lucide-react';

interface PaperCardProps {
  paper: Paper;
  onToggleSave?: (paperId: string) => void;
  onSelectPaper?: (paper: Paper) => void;
  showDomain?: boolean;
}

export const PaperCard: React.FC<PaperCardProps> = ({
  paper,
  onToggleSave,
  onSelectPaper,
  showDomain = true,
}) => {
  const [isSaved, setIsSaved] = useState(paper.is_saved ?? false);
  const [showAbstract, setShowAbstract] = useState(false);
  const [showBibTeX, setShowBibTeX] = useState(false);
  const [copiedBib, setCopiedBib] = useState(false);

  useEffect(() => {
    setIsSaved(paper.is_saved ?? false);
  }, [paper.is_saved]);

  const handleSave = () => {
    setIsSaved(!isSaved);
    if (onToggleSave) onToggleSave(paper.id);
  };

  const handleCopyBib = () => {
    const bib = generateBibTeX(paper);
    navigator.clipboard.writeText(bib);
    setCopiedBib(true);
    setTimeout(() => setCopiedBib(false), 2000);
  };

  const authorDisplay =
    paper.authors && paper.authors.length > 0
      ? paper.authors.map((a) => a.name).join(', ')
      : 'Authors not reported';

  const doiUrl = buildSafeDoiUrl(paper.doi);
  const safePdfUrl = sanitizeExternalUrl(paper.open_access_pdf, { allowHttp: true });
  const safeArxivUrl = buildSafeArxivUrl(paper.arxiv_id);
  const safePubmedUrl = buildSafePubmedUrl(paper.pubmed_id);

  return (
    <article className="rounded-xl border border-border bg-surface p-5 shadow-subtle hover:border-border-strong transition-colors duration-150 space-y-3 text-ink-primary">
      {/* Header Metadata & Actions */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-1.5 flex-wrap">
          {paper.source && (
            <span className="text-[11px] font-medium text-ink-secondary bg-surface-muted border border-border px-2 py-0.5 rounded-md">
              {paper.source}
            </span>
          )}

          {showDomain && paper.domain && (
            <DomainBadge domain={paper.domain as ResearchDomain} size="sm" />
          )}

          {paper.publication_year ? (
            <span className="text-[11px] font-mono font-medium text-ink-secondary bg-surface-subtle border border-border px-2 py-0.5 rounded-md">
              {paper.publication_year}
            </span>
          ) : (
            <span className="text-[11px] text-ink-muted italic bg-surface-subtle px-2 py-0.5 rounded-md">
              Year unlisted
            </span>
          )}

          {paper.is_peer_reviewed === true && (
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-status-success bg-status-successBg border border-status-successBorder px-2 py-0.5 rounded-md">
              <ShieldCheck className="w-3 h-3" />
              Peer-Reviewed
            </span>
          )}

          {paper.is_peer_reviewed === false && (
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-700 bg-status-warningBg border border-status-warningBorder px-2 py-0.5 rounded-md">
              <AlertTriangle className="w-3 h-3 text-status-warning" />
              Preprint
            </span>
          )}

          {paper.is_open_access && (
            <span className="text-[11px] font-medium text-status-success bg-status-successBg border border-status-successBorder px-2 py-0.5 rounded-md">
              Open Access
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 ml-auto">
          {onSelectPaper && (
            <button
              type="button"
              onClick={() => onSelectPaper(paper)}
              className="p-1.5 text-ink-muted hover:text-ink-primary hover:bg-surface-muted rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
              title="View Complete Paper Details"
              aria-label="View complete paper details"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowBibTeX(!showBibTeX)}
            className={`p-1.5 rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 ${
              showBibTeX
                ? 'bg-accent-soft text-accent'
                : 'text-ink-muted hover:text-ink-primary hover:bg-surface-muted'
            }`}
            title="Export BibTeX Citation"
            aria-label="Toggle BibTeX citation"
          >
            <Quote className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={handleSave}
            className={`p-1.5 rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 ${
              isSaved
                ? 'text-accent bg-accent-soft border border-accent-border'
                : 'text-ink-muted hover:text-ink-primary hover:bg-surface-muted'
            }`}
            title={isSaved ? 'Remove from Saved Library' : 'Save to Library'}
            aria-label={isSaved ? 'Remove from Saved Library' : 'Save to Library'}
          >
            {isSaved ? <BookmarkCheck className="w-3.5 h-3.5" /> : <Bookmark className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {/* Title & Authors */}
      <div className="space-y-1">
        <h3
          onClick={() => onSelectPaper && onSelectPaper(paper)}
          className={`text-sm sm:text-[15px] font-semibold text-ink-primary leading-snug transition-colors ${
            onSelectPaper ? 'cursor-pointer hover:text-accent' : ''
          }`}
        >
          {paper.title}
        </h3>
        <p className="text-xs text-ink-secondary line-clamp-1">{authorDisplay}</p>
        {(paper.journal_or_conference || paper.publisher) && (
          <p className="text-[11px] text-ink-muted">
            {[paper.journal_or_conference, paper.publisher].filter(Boolean).join(' · ')}
          </p>
        )}
      </div>

      {/* Abstract */}
      <div className="text-xs text-ink-secondary leading-relaxed">
        {paper.abstract ? (
          <>
            <p className={showAbstract ? '' : 'line-clamp-2'}>{paper.abstract}</p>
            <button
              type="button"
              onClick={() => setShowAbstract(!showAbstract)}
              className="text-[11px] font-medium text-accent hover:text-accent-hover mt-1 inline-flex items-center gap-0.5"
            >
              {showAbstract ? (
                <>
                  Show less <ChevronUp className="w-3 h-3" />
                </>
              ) : (
                <>
                  Read abstract <ChevronDown className="w-3 h-3" />
                </>
              )}
            </button>
          </>
        ) : (
          <p className="text-ink-muted italic flex items-center gap-1 text-[11px]">
            <Info className="w-3 h-3" />
            Abstract not provided by publisher metadata.
          </p>
        )}
      </div>

      {/* Tags */}
      {paper.tags && paper.tags.length > 0 && (
        <div className="flex items-center gap-1.5 flex-wrap">
          {paper.tags.map((tag, i) => (
            <span
              key={i}
              className="text-[11px] bg-surface-subtle text-ink-secondary border border-border px-2 py-0.5 rounded-md"
            >
              #{tag}
            </span>
          ))}
        </div>
      )}

      {/* Footer Links */}
      <div className="flex items-center justify-between pt-2.5 border-t border-border text-xs text-ink-secondary flex-wrap gap-2">
        <span className="font-medium text-ink-primary text-[11px]">
          {paper.citation_count !== null && paper.citation_count !== undefined ? (
            `${formatNumber(paper.citation_count)} citations`
          ) : (
            <span className="text-ink-muted italic font-normal">Citations not reported</span>
          )}
        </span>

        <div className="flex items-center gap-3 text-[11px]">
          {safePdfUrl && (
            <a
              href={safePdfUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-status-success hover:underline font-medium"
            >
              <FileText className="w-3.5 h-3.5" />
              PDF
            </a>
          )}
          {doiUrl && (
            <a
              href={doiUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-accent hover:text-accent-hover font-medium hover:underline"
            >
              DOI
              <ExternalLink className="w-3 h-3" />
            </a>
          )}
          {safeArxivUrl && paper.arxiv_id && (
            <a
              href={safeArxivUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-ink-secondary hover:text-ink-primary font-mono hover:underline"
            >
              arXiv:{paper.arxiv_id}
            </a>
          )}
          {safePubmedUrl && paper.pubmed_id && (
            <a
              href={safePubmedUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-ink-secondary hover:text-ink-primary font-mono hover:underline"
            >
              PMID:{paper.pubmed_id}
            </a>
          )}
        </div>
      </div>

      {/* Expandable BibTeX */}
      {showBibTeX && (
        <div className="p-3 bg-surface-subtle border border-border rounded-lg text-xs font-mono space-y-2">
          <div className="flex items-center justify-between text-ink-secondary">
            <span className="text-[10px] font-sans font-semibold uppercase tracking-wider">
              BibTeX Citation
            </span>
            <button
              type="button"
              onClick={handleCopyBib}
              className="inline-flex items-center gap-1 text-[11px] text-accent hover:text-accent-hover font-sans font-medium"
            >
              {copiedBib ? (
                <>
                  <Check className="w-3.5 h-3.5 text-status-success" />
                  <span className="text-status-success">Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copy</span>
                </>
              )}
            </button>
          </div>
          <pre className="overflow-x-auto text-ink-primary text-[11px] leading-relaxed max-h-40">
            {generateBibTeX(paper)}
          </pre>
        </div>
      )}
    </article>
  );
};
