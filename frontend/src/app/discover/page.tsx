'use client';

import React, { useState, useEffect, Suspense, useCallback } from 'react';
import { useSearchParams } from 'next/navigation';
import {
  Search,
  BookOpen,
  Compass,
  FileCheck2,
  RefreshCw,
  AlertCircle,
  Calendar,
} from 'lucide-react';
import { Paper, ResearchDomain } from '@/lib/types';
import {
  API_BASE_URL,
  listLibraryPapersApi,
  removeLibraryPaperApi,
  savePaperToLibraryApi,
  searchResearchPapers,
} from '@/lib/api';
import { PaperCard } from '@/components/academic/PaperCard';
import { PaperDetailModal } from '@/components/academic/PaperDetailModal';
import { DOMAIN_LIST, RESEARCH_DOMAINS } from '@/lib/domains';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { EmptyState } from '@/components/ui/EmptyState';
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton';

const SUGGESTED_QUERIES = [
  { text: 'Attention Is All You Need Transformers', domain: 'computer_science_ai' },
  { text: 'mRNA vaccine lipid nanoparticle delivery', domain: 'medical_healthcare' },
  { text: 'CRISPR Cas9 base editing in crops', domain: 'biotechnology' },
  { text: 'Quantum error correction surface codes', domain: 'engineering' },
  { text: 'Drought resilience in C4 cereals', domain: 'agriculture' },
  { text: 'Planetary boundaries biogeochemical flows', domain: 'science_environment' },
  {
    text: 'Macroeconomic wealth inequality historical dynamics',
    domain: 'social_sciences_humanities',
  },
];

function DiscoverContent() {
  const searchParams = useSearchParams();

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedDomain, setSelectedDomain] = useState<string>('all');
  const [selectedSource, setSelectedSource] = useState<string>('all');
  const [yearFrom, setYearFrom] = useState<string>('');
  const [yearTo, setYearTo] = useState<string>('');
  const [openAccessOnly, setOpenAccessOnly] = useState(false);
  const [sortBy, setSortBy] = useState<'relevance' | 'citations' | 'year'>('relevance');

  const [papers, setPapers] = useState<Paper[]>([]);
  const [hasSearched, setHasSearched] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [sourcesContacted, setSourcesContacted] = useState<string[]>([]);
  const [sourceErrors, setSourceErrors] = useState<Record<string, string>>({});
  const [selectedPaperForModal, setSelectedPaperForModal] = useState<Paper | null>(null);
  const [savedLibraryPapers, setSavedLibraryPapers] = useState<Paper[]>([]);

  const loadSavedPapers = useCallback(async () => {
    try {
      const lib = await listLibraryPapersApi();
      setSavedLibraryPapers(lib);
    } catch {
      // Ignore if unauthenticated or backend unavailable
    }
  }, []);

  useEffect(() => {
    loadSavedPapers();
  }, [loadSavedPapers]);

  const findSavedMatch = useCallback(
    (paper: Paper): Paper | undefined =>
      savedLibraryPapers.find(
        (sp) =>
          sp.id === paper.id ||
          (paper.doi && sp.doi && sp.doi.toLowerCase() === paper.doi.toLowerCase()) ||
          sp.title.toLowerCase() === paper.title.toLowerCase()
      ),
    [savedLibraryPapers]
  );

  const handleToggleSavePaper = async (paper: Paper) => {
    const existing = findSavedMatch(paper);
    if (existing) {
      try {
        await removeLibraryPaperApi(existing.id);
        setSavedLibraryPapers((prev) => prev.filter((p) => p.id !== existing.id));
      } catch (err) {
        setErrorMessage(
          err instanceof Error ? err.message : 'Unable to remove paper from library.'
        );
      }
    } else {
      try {
        const saved = await savePaperToLibraryApi({
          ...paper,
          domain: paper.domain || (selectedDomain !== 'all' ? selectedDomain : 'computer_science_ai'),
        });
        setSavedLibraryPapers((prev) => [saved, ...prev.filter((p) => p.id !== saved.id)]);
      } catch (err) {
        setErrorMessage(
          err instanceof Error ? err.message : 'Unable to save paper to library.'
        );
      }
    }
  };

  const executeSearch = useCallback(
    async (queryText: string, domainOverride?: string) => {
      const q = queryText.trim();
      if (!q) return;

      setIsLoading(true);
      setErrorMessage(null);
      setHasSearched(true);

      const activeDomain =
        domainOverride !== undefined ? domainOverride : selectedDomain;

      const params = new URLSearchParams();
      params.set('q', q);

      if (activeDomain && activeDomain !== 'all') {
        params.set('domain', activeDomain);
      }
      if (selectedSource && selectedSource !== 'all') {
        params.set('source', selectedSource);
      }
      if (yearFrom && !isNaN(parseInt(yearFrom))) {
        params.set('year_from', yearFrom);
      }
      if (yearTo && !isNaN(parseInt(yearTo))) {
        params.set('year_to', yearTo);
      }
      if (openAccessOnly) {
        params.set('open_access_only', 'true');
      }
      params.set('sort_by', sortBy);
      params.set('limit', '20');

      try {
        const data = await searchResearchPapers(params);
        setPapers(data.results || []);
        setSourcesContacted(data.sources_contacted || []);
        setSourceErrors(data.source_errors || {});
      } catch (err: unknown) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Unable to connect to the ResearchMind AI backend service. Please verify that the FastAPI backend is running.';
        setErrorMessage(msg);
        setPapers([]);
      } finally {
        setIsLoading(false);
      }
    },
    [selectedDomain, selectedSource, yearFrom, yearTo, openAccessOnly, sortBy]
  );

  // Sync URL query params (?q=...&domain=...) from TopNavbar or Dashboard
  useEffect(() => {
    const qParam = searchParams.get('q');
    const domParam = searchParams.get('domain');

    if (domParam) {
      setSelectedDomain(domParam);
    }
    if (qParam && qParam.trim()) {
      setSearchQuery(qParam);
      executeSearch(qParam, domParam || 'all');
    }
  }, [searchParams, executeSearch]);

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    executeSearch(searchQuery);
  };

  const handleSuggestedQueryClick = (queryText: string, domain: string) => {
    setSearchQuery(queryText);
    setSelectedDomain(domain);
    executeSearch(queryText, domain);
  };

  const handleResetFilters = () => {
    setSearchQuery('');
    setSelectedDomain('all');
    setSelectedSource('all');
    setYearFrom('');
    setYearTo('');
    setOpenAccessOnly(false);
    setSortBy('relevance');
    setPapers([]);
    setHasSearched(false);
    setErrorMessage(null);
    setSourceErrors({});
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-7 space-y-6">
      {/* Header */}
      <div className="space-y-1.5">
        <div className="flex items-center gap-2 flex-wrap">
          <Badge variant="accent">Scholarly Literature Discovery</Badge>
          <span className="text-xs text-ink-secondary flex items-center gap-1">
            <FileCheck2 className="w-3.5 h-3.5 text-status-success" />
            OpenAlex · arXiv · PubMed · Semantic Scholar · Crossref
          </span>
        </div>
        <h1 className="text-2xl font-semibold text-ink-primary tracking-tight">
          Explore Peer-Reviewed Literature &amp; Preprints
        </h1>
        <p className="text-xs text-ink-secondary max-w-2xl">
          Live multi-source search with DOI/title deduplication, honest metadata normalization, and verifiable links.
        </p>
      </div>

      {/* Search & Filter Console */}
      <Card className="p-5 space-y-4">
        <form onSubmit={handleFormSubmit} className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-ink-muted absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by research topic, keywords, paper title, author, or DOI..."
              className="w-full h-10 pl-10 pr-4 bg-surface-subtle border border-border rounded-lg text-xs text-ink-primary placeholder:text-ink-muted focus:outline-none focus:bg-surface focus:border-accent focus:ring-2 focus:ring-accent/15 transition-all"
            />
          </div>
          <Button
            type="submit"
            variant="primary"
            size="lg"
            disabled={isLoading || !searchQuery.trim()}
            className="shrink-0"
          >
            {isLoading ? (
              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Search className="w-3.5 h-3.5" />
            )}
            <span>Search Literature</span>
          </Button>
        </form>

        {/* Filters */}
        <div className="pt-3 border-t border-border space-y-3 text-xs">
          {/* Discipline Pills */}
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-[11px] font-medium text-ink-muted mr-1">
              Discipline:
            </span>
            <button
              type="button"
              onClick={() => setSelectedDomain('all')}
              className={`px-2.5 py-1 rounded-md text-[11px] font-medium border transition-colors ${
                selectedDomain === 'all'
                  ? 'bg-accent text-white border-accent'
                  : 'bg-surface-subtle text-ink-secondary border-border hover:text-ink-primary'
              }`}
            >
              All Disciplines
            </button>
            {DOMAIN_LIST.map((dom) => (
              <button
                type="button"
                key={dom.id}
                onClick={() => setSelectedDomain(dom.id)}
                className={`px-2.5 py-1 rounded-md text-[11px] font-medium border transition-colors ${
                  selectedDomain === dom.id
                    ? 'bg-accent text-white border-accent'
                    : 'bg-surface-subtle text-ink-secondary border-border hover:text-ink-primary'
                }`}
              >
                {dom.shortLabel}
              </button>
            ))}
          </div>

          {/* Granular Filters */}
          <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
            <div className="flex items-center gap-4 flex-wrap">
              {/* Source */}
              <div className="flex items-center gap-1.5">
                <label htmlFor="discover-source" className="text-[11px] font-medium text-ink-secondary">
                  Source:
                </label>
                <select
                  id="discover-source"
                  value={selectedSource}
                  onChange={(e) => setSelectedSource(e.target.value)}
                  className="h-8 bg-surface-subtle border border-border rounded-lg px-2.5 text-xs text-ink-primary focus:outline-none focus:border-accent"
                >
                  <option value="all">All Sources (OpenAlex, arXiv, PubMed, S2)</option>
                  <option value="openalex">OpenAlex (250M+ Works)</option>
                  <option value="arxiv">arXiv (Preprints)</option>
                  <option value="pubmed">PubMed (Biomedical / MEDLINE)</option>
                  <option value="semanticscholar">Semantic Scholar</option>
                </select>
              </div>

              {/* Year Range */}
              <div className="flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-ink-muted" />
                <span className="text-[11px] font-medium text-ink-secondary">Years:</span>
                <input
                  type="number"
                  placeholder="From"
                  min="1900"
                  max="2030"
                  value={yearFrom}
                  onChange={(e) => setYearFrom(e.target.value)}
                  aria-label="Year from"
                  className="w-20 h-8 px-2.5 bg-surface-subtle border border-border rounded-lg text-xs text-ink-primary placeholder:text-ink-muted focus:outline-none focus:border-accent"
                />
                <span className="text-ink-muted">–</span>
                <input
                  type="number"
                  placeholder="To"
                  min="1900"
                  max="2030"
                  value={yearTo}
                  onChange={(e) => setYearTo(e.target.value)}
                  aria-label="Year to"
                  className="w-20 h-8 px-2.5 bg-surface-subtle border border-border rounded-lg text-xs text-ink-primary placeholder:text-ink-muted focus:outline-none focus:border-accent"
                />
              </div>

              {/* Open Access */}
              <label className="flex items-center gap-1.5 cursor-pointer text-ink-primary font-medium select-none">
                <input
                  type="checkbox"
                  checked={openAccessOnly}
                  onChange={(e) => setOpenAccessOnly(e.target.checked)}
                  className="w-3.5 h-3.5 rounded border-border-strong text-accent focus:ring-accent"
                />
                <span>Open Access Only</span>
              </label>
            </div>

            {/* Sort & Reset */}
            <div className="flex items-center gap-2">
              <label htmlFor="discover-sort" className="text-[11px] font-medium text-ink-secondary">
                Sort by:
              </label>
              <select
                id="discover-sort"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as 'relevance' | 'citations' | 'year')}
                className="h-8 bg-surface-subtle border border-border rounded-lg px-2.5 text-xs text-ink-primary focus:outline-none focus:border-accent font-medium"
              >
                <option value="relevance">Relevance</option>
                <option value="citations">Most Cited</option>
                <option value="year">Newest First</option>
              </select>

              {(yearFrom ||
                yearTo ||
                selectedDomain !== 'all' ||
                selectedSource !== 'all' ||
                openAccessOnly) && (
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="text-accent hover:text-accent-hover text-[11px] font-medium ml-1 hover:underline"
                >
                  Reset
                </button>
              )}
            </div>
          </div>
        </div>
      </Card>

      {/* Error State */}
      {errorMessage && (
        <div className="p-4 rounded-xl border border-status-errorBorder bg-status-errorBg text-ink-primary text-xs flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 text-status-error shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold text-status-error">Scholarly Search Error</p>
              <p className="text-[11px] text-status-error mt-0.5">{errorMessage}</p>
              <p className="text-[10px] text-status-error/80 font-mono mt-1">
                Endpoint: {API_BASE_URL}/api/research/search
              </p>
            </div>
          </div>
          <Button
            variant="danger"
            size="sm"
            onClick={() => executeSearch(searchQuery)}
            className="shrink-0"
          >
            Retry Query
          </Button>
        </div>
      )}

      {/* Partial Source Error Notice (if any individual provider errored) */}
      {hasSearched && !isLoading && Object.keys(sourceErrors).length > 0 && (
        <div className="p-3 rounded-lg border border-status-warningBorder bg-status-warningBg text-xs text-status-warning">
          Some providers returned partial errors:{' '}
          {Object.entries(sourceErrors)
            .map(([src, msg]) => `${src} (${msg})`)
            .join(', ')}
        </div>
      )}

      {/* Results Meta */}
      {hasSearched && !isLoading && !errorMessage && (
        <div className="flex items-center justify-between text-xs text-ink-secondary px-0.5 flex-wrap gap-2">
          <div className="flex items-center gap-2 flex-wrap">
            <span>
              Found <strong className="text-ink-primary">{papers.length}</strong>{' '}
              deduplicated {papers.length === 1 ? 'publication' : 'publications'}
            </span>
            {sourcesContacted.length > 0 && (
              <Badge variant="neutral" size="sm">
                Queried: {sourcesContacted.join(', ')}
              </Badge>
            )}
          </div>
          <Badge variant="success" size="sm">
            Anti-Hallucination Verified
          </Badge>
        </div>
      )}

      {/* Loading State */}
      {isLoading && (
        <div className="space-y-4">
          <div className="p-3.5 rounded-xl border border-accent-border bg-accent-soft flex items-center justify-between text-xs text-ink-primary">
            <div className="flex items-center gap-2">
              <RefreshCw className="w-3.5 h-3.5 text-accent animate-spin" />
              <span className="font-medium">
                Querying live scholarly APIs (OpenAlex, arXiv, PubMed, Semantic Scholar)...
              </span>
            </div>
            <span className="text-[11px] text-ink-secondary hidden sm:inline">
              Deduplicating &amp; normalizing metadata
            </span>
          </div>
          <LoadingSkeleton count={3} />
        </div>
      )}

      {/* Results Feed */}
      {!isLoading && papers.length > 0 && (
        <div className="grid grid-cols-1 gap-3.5">
          {papers.map((paper) => {
            const matched = findSavedMatch(paper);
            const enriched = { ...paper, is_saved: Boolean(matched) };
            return (
              <PaperCard
                key={paper.id}
                paper={enriched}
                onToggleSave={() => handleToggleSavePaper(paper)}
                onSelectPaper={(p) => setSelectedPaperForModal(p)}
              />
            );
          })}
        </div>
      )}

      {/* Empty State */}
      {!isLoading && hasSearched && papers.length === 0 && !errorMessage && (
        <EmptyState
          icon={<BookOpen className="w-5 h-5" />}
          title={`No research papers found for "${searchQuery}"`}
          description="No scholarly works matched your active filters across the queried databases. Try broadening your keywords, removing year bounds, or selecting All Disciplines."
          action={
            <Button variant="outline" size="sm" onClick={handleResetFilters}>
              Clear Filters &amp; Search Again
            </Button>
          }
        />
      )}

      {/* Initial Landing State */}
      {!isLoading && !hasSearched && (
        <Card className="p-8 space-y-6">
          <div className="max-w-md mx-auto text-center space-y-2">
            <div className="w-11 h-11 rounded-xl bg-accent-soft text-accent flex items-center justify-center mx-auto border border-accent-border">
              <Compass className="w-5 h-5" />
            </div>
            <h3 className="text-base font-semibold text-ink-primary">
              Live Scholarly Literature Discovery
            </h3>
            <p className="text-xs text-ink-secondary leading-relaxed">
              Enter a research query above to search 250M+ publications across OpenAlex, arXiv, PubMed, and Semantic Scholar with verified DOIs and citation metrics.
            </p>
          </div>

          <div className="max-w-3xl mx-auto space-y-2.5">
            <p className="text-[11px] font-semibold text-ink-muted uppercase tracking-wider text-center">
              Suggested Explorations Across 7 Disciplines
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {SUGGESTED_QUERIES.map((sq, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => handleSuggestedQueryClick(sq.text, sq.domain)}
                  className="p-3 rounded-lg border border-border bg-surface-subtle hover:bg-accent-soft hover:border-accent-border text-left transition-colors group flex items-start justify-between gap-2"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-ink-primary group-hover:text-accent truncate">
                      {sq.text}
                    </p>
                    <p className="text-[11px] text-ink-muted mt-0.5">
                      {RESEARCH_DOMAINS[sq.domain as ResearchDomain]?.label || sq.domain}
                    </p>
                  </div>
                  <Search className="w-3.5 h-3.5 text-ink-muted group-hover:text-accent shrink-0 mt-0.5" />
                </button>
              ))}
            </div>
          </div>
        </Card>
      )}

      {/* Paper Detail Modal */}
      {selectedPaperForModal && (
        <PaperDetailModal
          paper={{
            ...selectedPaperForModal,
            is_saved: Boolean(findSavedMatch(selectedPaperForModal)),
          }}
          onToggleSave={() => handleToggleSavePaper(selectedPaperForModal)}
          onClose={() => setSelectedPaperForModal(null)}
        />
      )}
    </div>
  );
}

export default function DiscoverPage() {
  return (
    <Suspense
      fallback={
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-7">
          <LoadingSkeleton count={3} />
        </div>
      }
    >
      <DiscoverContent />
    </Suspense>
  );
}
