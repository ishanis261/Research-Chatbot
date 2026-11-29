'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { Bookmark, Download, Copy, Check, Search } from 'lucide-react';
import { MOCK_PAPERS } from '@/lib/mock-data';
import { Paper } from '@/lib/types';
import { PaperCard } from '@/components/academic/PaperCard';
import { PaperDetailModal } from '@/components/academic/PaperDetailModal';
import { DOMAIN_LIST } from '@/lib/domains';
import { generateBibTeX } from '@/lib/utils';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { EmptyState } from '@/components/ui/EmptyState';

export default function LibraryPage() {
  const [papers, setPapers] = useState<Paper[]>(
    MOCK_PAPERS.filter((p) => p.is_saved)
  );
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedStatus, setSelectedStatus] = useState<string>('all');
  const [selectedDomain, setSelectedDomain] = useState<string>('all');
  const [copiedAll, setCopiedAll] = useState(false);
  const [selectedPaper, setSelectedPaper] = useState<Paper | null>(null);

  const handleToggleSave = (paperId: string) => {
    setPapers((prev) => prev.filter((p) => p.id !== paperId));
  };

  const filteredPapers = papers.filter((p) => {
    const matchesStatus =
      selectedStatus === 'all' || p.reading_status === selectedStatus;
    const matchesDomain =
      selectedDomain === 'all' || p.domain === selectedDomain;
    const q = searchTerm.trim().toLowerCase();
    const matchesSearch =
      !q ||
      p.title.toLowerCase().includes(q) ||
      p.authors.some((a) => a.name.toLowerCase().includes(q)) ||
      (p.tags || []).some((t) => t.toLowerCase().includes(q));
    return matchesStatus && matchesDomain && matchesSearch;
  });

  const handleExportBibTeX = () => {
    const fullBibTeX = filteredPapers.map((p) => generateBibTeX(p)).join('\n\n');
    const blob = new Blob([fullBibTeX], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `researchmind-library-${new Date().toISOString().slice(0, 10)}.bib`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleCopyAPA = () => {
    const apaList = filteredPapers
      .map((p) => {
        const authors = p.authors.map((a) => a.name).join(', ');
        return `${authors} (${p.publication_year}). ${p.title}. ${
          p.journal_or_conference || 'Academic Repository'
        }. https://doi.org/${p.doi || ''}`;
      })
      .join('\n\n');

    navigator.clipboard.writeText(apaList);
    setCopiedAll(true);
    setTimeout(() => setCopiedAll(false), 2000);
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-7 space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2">
            <Badge variant="accent">Personal Research Repository</Badge>
            <span className="text-xs text-ink-secondary font-medium">
              {papers.length} Saved Papers
            </span>
          </div>
          <h1 className="text-2xl font-semibold text-ink-primary tracking-tight">
            Saved Literature &amp; Citation Manager
          </h1>
          <p className="text-xs text-ink-secondary max-w-xl">
            Organize reading queues by status and discipline, and batch export clean BibTeX or APA references.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap shrink-0">
          <Button
            variant="outline"
            size="md"
            onClick={handleCopyAPA}
            disabled={filteredPapers.length === 0}
          >
            {copiedAll ? (
              <Check className="w-3.5 h-3.5 text-status-success" />
            ) : (
              <Copy className="w-3.5 h-3.5 text-ink-secondary" />
            )}
            <span>{copiedAll ? 'Copied APA Citations' : 'Copy APA Format'}</span>
          </Button>
          <Button
            variant="primary"
            size="md"
            onClick={handleExportBibTeX}
            disabled={filteredPapers.length === 0}
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export .bib File</span>
          </Button>
        </div>
      </div>

      {/* Search & Filter Toolbar */}
      <Card className="p-4 space-y-3 text-xs">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-3.5 h-3.5 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Filter saved papers by title, author, or tag..."
              className="w-full h-8 pl-8 pr-3 bg-surface-subtle border border-border rounded-lg text-xs text-ink-primary placeholder:text-ink-muted focus:outline-none focus:bg-surface focus:border-accent"
            />
          </div>

          <div className="flex items-center gap-2">
            <label htmlFor="library-domain" className="text-[11px] font-medium text-ink-secondary">
              Discipline:
            </label>
            <select
              id="library-domain"
              value={selectedDomain}
              onChange={(e) => setSelectedDomain(e.target.value)}
              className="h-8 bg-surface-subtle border border-border rounded-lg px-2.5 text-xs text-ink-primary focus:outline-none focus:border-accent"
            >
              <option value="all">All Domains</option>
              {DOMAIN_LIST.map((dom) => (
                <option key={dom.id} value={dom.id}>
                  {dom.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap pt-2 border-t border-border">
          <span className="text-[11px] font-medium text-ink-muted mr-1">
            Reading status:
          </span>
          {[
            { id: 'all', label: 'All Saved' },
            { id: 'reading', label: 'Currently Reading' },
            { id: 'to_read', label: 'To Read' },
            { id: 'completed', label: 'Completed' },
          ].map((st) => (
            <button
              key={st.id}
              type="button"
              onClick={() => setSelectedStatus(st.id)}
              className={`px-2.5 py-1 rounded-md text-[11px] font-medium border transition-colors ${
                selectedStatus === st.id
                  ? 'bg-accent text-white border-accent'
                  : 'bg-surface-subtle text-ink-secondary border-border hover:text-ink-primary'
              }`}
            >
              {st.label}
            </button>
          ))}
        </div>
      </Card>

      {/* Papers Feed */}
      {filteredPapers.length > 0 ? (
        <div className="grid grid-cols-1 gap-3.5">
          {filteredPapers.map((paper) => (
            <PaperCard
              key={paper.id}
              paper={paper}
              onToggleSave={handleToggleSave}
              onSelectPaper={(p) => setSelectedPaper(p)}
            />
          ))}
        </div>
      ) : (
        <EmptyState
          icon={<Bookmark className="w-5 h-5" />}
          title="No saved papers match this view"
          description="Try clearing your search or status filter, or discover new peer-reviewed papers to bookmark."
          action={
            <Link href="/discover">
              <Button variant="primary" size="sm">
                Discover Literature
              </Button>
            </Link>
          }
        />
      )}

      {selectedPaper && (
        <PaperDetailModal
          paper={selectedPaper}
          onClose={() => setSelectedPaper(null)}
          onToggleSave={handleToggleSave}
        />
      )}
    </div>
  );
}
