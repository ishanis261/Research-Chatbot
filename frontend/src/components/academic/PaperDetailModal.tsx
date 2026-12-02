'use client';

import React, { useEffect, useState } from 'react';
import { Paper, ResearchDomain } from '@/lib/types';
import { DomainBadge } from './DomainBadge';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { formatNumber, generateBibTeX } from '@/lib/utils';
import {
  buildSafeArxivUrl,
  buildSafeDoiUrl,
  buildSafePubmedUrl,
  sanitizeExternalUrl,
} from '@/lib/url-safety';
import {
  X,
  ExternalLink,
  FileText,
  ShieldCheck,
  AlertTriangle,
  Bookmark,
  BookmarkCheck,
  Copy,
  Check,
  User,
  Building2,
  Globe,
} from 'lucide-react';

interface PaperDetailModalProps {
  paper: Paper | null;
  onClose: () => void;
  onToggleSave?: (paperId: string) => void;
}

export const PaperDetailModal: React.FC<PaperDetailModalProps> = ({
  paper,
  onClose,
  onToggleSave,
}) => {
  const [copiedBib, setCopiedBib] = useState(false);
  const [isSaved, setIsSaved] = useState(paper?.is_saved ?? false);

  useEffect(() => {
    setIsSaved(paper?.is_saved ?? false);
  }, [paper?.id, paper?.is_saved]);

  if (!paper) return null;

  const handleCopyBib = () => {
    const bib = generateBibTeX(paper);
    navigator.clipboard.writeText(bib);
    setCopiedBib(true);
    setTimeout(() => setCopiedBib(false), 2000);
  };

  const handleSave = () => {
    setIsSaved(!isSaved);
    if (onToggleSave) onToggleSave(paper.id);
  };

  const doiUrl = buildSafeDoiUrl(paper.doi);
  const safePdfUrl = sanitizeExternalUrl(paper.open_access_pdf, { allowHttp: true });
  const safeArxivUrl = buildSafeArxivUrl(paper.arxiv_id);
  const safePubmedUrl = buildSafePubmedUrl(paper.pubmed_id);
  const safePaperUrl = sanitizeExternalUrl(paper.url, { allowHttp: true });

  return (
    <Modal isOpen={Boolean(paper)} onClose={onClose} maxWidthClass="max-w-3xl">
      {/* Header Bar */}
      <div className="px-6 py-4 border-b border-border flex items-center justify-between bg-surface-subtle gap-3">
        <div className="flex items-center gap-2 flex-wrap">
          {paper.source && (
            <span className="text-[11px] font-medium text-accent bg-accent-soft border border-accent-border px-2 py-0.5 rounded-md">
              {paper.source}
            </span>
          )}
          {paper.domain && (
            <DomainBadge domain={paper.domain as ResearchDomain} size="sm" />
          )}
          {paper.is_peer_reviewed === true && (
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-status-success bg-status-successBg border border-status-successBorder px-2 py-0.5 rounded-md">
              <ShieldCheck className="w-3.5 h-3.5" />
              Peer-Reviewed
            </span>
          )}
          {paper.is_peer_reviewed === false && (
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-700 bg-status-warningBg border border-status-warningBorder px-2 py-0.5 rounded-md">
              <AlertTriangle className="w-3.5 h-3.5 text-status-warning" />
              Preprint
            </span>
          )}
          {paper.is_open_access && (
            <span className="text-[11px] font-medium text-status-success bg-status-successBg border border-status-successBorder px-2 py-0.5 rounded-md">
              Open Access
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={handleSave}
            className={`p-1.5 rounded-lg border transition-colors ${
              isSaved
                ? 'border-accent-border bg-accent-soft text-accent'
                : 'border-border bg-surface text-ink-secondary hover:bg-surface-muted'
            }`}
            title={isSaved ? 'Saved to Library' : 'Save to Library'}
            aria-label={isSaved ? 'Saved to Library' : 'Save to Library'}
          >
            {isSaved ? <BookmarkCheck className="w-4 h-4" /> : <Bookmark className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-ink-muted hover:text-ink-primary hover:bg-surface-muted rounded-lg transition-colors"
            title="Close"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto p-6 space-y-5 text-ink-primary">
        <div className="space-y-1.5">
          <h2 className="text-lg font-semibold leading-snug text-ink-primary">
            {paper.title}
          </h2>
          {(paper.journal_or_conference || paper.publisher) && (
            <p className="text-xs text-ink-secondary flex items-center gap-1.5">
              <Globe className="w-3.5 h-3.5 text-ink-muted shrink-0" />
              {[paper.journal_or_conference, paper.publisher, paper.publication_year]
                .filter(Boolean)
                .join(' · ')}
            </p>
          )}
        </div>

        {/* Authors */}
        <div className="p-4 rounded-xl border border-border bg-surface-subtle space-y-2.5">
          <h4 className="text-[11px] font-semibold uppercase tracking-wider text-ink-secondary flex items-center gap-1.5">
            <User className="w-3.5 h-3.5" />
            Authors &amp; Affiliations
          </h4>
          {paper.authors && paper.authors.length > 0 ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
              {paper.authors.map((author, idx) => (
                <div
                  key={idx}
                  className="bg-surface p-2.5 rounded-lg border border-border"
                >
                  <p className="font-medium text-ink-primary">{author.name}</p>
                  {author.affiliation && (
                    <p className="text-[11px] text-ink-secondary flex items-center gap-1 mt-0.5">
                      <Building2 className="w-3 h-3 text-ink-muted shrink-0" />
                      <span className="truncate">{author.affiliation}</span>
                    </p>
                  )}
                  {author.orcid && (
                    <p className="text-[10px] text-ink-muted font-mono mt-0.5">
                      ORCID: {author.orcid}
                    </p>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs italic text-ink-muted">
              Author metadata unavailable from publisher.
            </p>
          )}
        </div>

        {/* Abstract */}
        <div className="space-y-2">
          <h4 className="text-[11px] font-semibold uppercase tracking-wider text-ink-secondary">
            Abstract
          </h4>
          {paper.abstract ? (
            <p className="text-xs text-ink-primary leading-relaxed whitespace-pre-line bg-surface-subtle p-4 rounded-xl border border-border">
              {paper.abstract}
            </p>
          ) : (
            <div className="p-4 rounded-xl border border-dashed border-border-strong bg-surface-subtle text-xs text-ink-muted italic">
              Full abstract not provided in index feed. Review directly via the publisher or DOI link below.
            </div>
          )}
        </div>

        {/* Metadata Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <div className="p-3 rounded-lg border border-border bg-surface">
            <span className="text-[11px] text-ink-secondary block">Verified Citations</span>
            <span className="text-sm font-semibold text-ink-primary mt-0.5 block">
              {paper.citation_count !== null && paper.citation_count !== undefined ? (
                formatNumber(paper.citation_count)
              ) : (
                <span className="text-xs text-ink-muted font-normal italic">Not reported</span>
              )}
            </span>
          </div>

          <div className="p-3 rounded-lg border border-border bg-surface">
            <span className="text-[11px] text-ink-secondary block">Publication Year</span>
            <span className="text-sm font-semibold text-ink-primary mt-0.5 block">
              {paper.publication_year || 'Unlisted'}
            </span>
          </div>

          <div className="p-3 rounded-lg border border-border bg-surface">
            <span className="text-[11px] text-ink-secondary block">Data Source</span>
            <span className="text-sm font-semibold text-ink-primary mt-0.5 block truncate">
              {paper.source || 'Scholarly Graph'}
            </span>
          </div>

          <div className="p-3 rounded-lg border border-border bg-surface">
            <span className="text-[11px] text-ink-secondary block">Integrity Status</span>
            <span className="text-xs font-mono font-medium text-status-success mt-1 block truncate">
              {paper.verification_status || 'verified_doi'}
            </span>
          </div>
        </div>

        {/* BibTeX Box */}
        <div className="p-4 rounded-xl bg-surface-subtle border border-border text-xs font-mono space-y-2">
          <div className="flex items-center justify-between border-b border-border pb-2">
            <span className="text-[11px] font-sans font-semibold text-ink-secondary uppercase tracking-wider">
              BibTeX Academic Citation
            </span>
            <button
              type="button"
              onClick={handleCopyBib}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-surface hover:bg-surface-muted border border-border text-ink-primary text-[11px] font-sans font-medium transition-colors"
            >
              {copiedBib ? (
                <>
                  <Check className="w-3.5 h-3.5 text-status-success" />
                  <span className="text-status-success">Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 text-ink-secondary" />
                  <span>Copy BibTeX</span>
                </>
              )}
            </button>
          </div>
          <pre className="overflow-x-auto whitespace-pre-wrap text-[11px] text-ink-primary">
            {generateBibTeX(paper)}
          </pre>
        </div>
      </div>

      {/* Footer Actions */}
      <div className="px-6 py-3.5 border-t border-border bg-surface-subtle flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-3 text-xs">
          {doiUrl && (
            <a
              href={doiUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-accent hover:text-accent-hover font-medium hover:underline"
            >
              View on Publisher (DOI)
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          )}
          {!doiUrl && safePaperUrl && (
            <a
              href={safePaperUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-accent hover:text-accent-hover font-medium hover:underline"
            >
              View Source
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          )}
          {safeArxivUrl && paper.arxiv_id && (
            <a
              href={safeArxivUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-ink-secondary hover:text-ink-primary font-mono text-[11px] hover:underline"
            >
              arXiv:{paper.arxiv_id}
              <ExternalLink className="w-3 h-3" />
            </a>
          )}
          {safePubmedUrl && paper.pubmed_id && (
            <a
              href={safePubmedUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-ink-secondary hover:text-ink-primary font-mono text-[11px] hover:underline"
            >
              PMID:{paper.pubmed_id}
              <ExternalLink className="w-3 h-3" />
            </a>
          )}
        </div>

        <div className="flex items-center gap-2">
          {safePdfUrl && (
            <a
              href={safePdfUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-status-success hover:bg-green-700 text-white text-xs font-medium transition-colors"
            >
              <FileText className="w-3.5 h-3.5" />
              Read Full PDF
            </a>
          )}
          <Button variant="outline" size="sm" onClick={onClose}>
            Close
          </Button>
        </div>
      </div>
    </Modal>
  );
};
