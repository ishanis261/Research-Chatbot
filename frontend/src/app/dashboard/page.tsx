'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Search,
  BookOpen,
  FileText,
  MessageSquare,
  UploadCloud,
  Compass,
  FolderKanban,
  Sparkles,
  CheckCircle2,
  ArrowRight,
  Plus,
  Lock,
  Globe,
  ShieldCheck,
} from 'lucide-react';
import { formatWelcomeGreeting } from '@/lib/user-profile';
import { useAuthProfile } from '@/components/auth/AuthProfileProvider';
import { PaperCard } from '@/components/academic/PaperCard';
import { PaperDetailModal } from '@/components/academic/PaperDetailModal';
import { DocumentSummaryModal } from '@/components/academic/DocumentSummaryModal';
import { DomainBadge } from '@/components/academic/DomainBadge';
import { ClinicalDisclaimerBanner } from '@/components/academic/ClinicalDisclaimerBanner';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { DOMAIN_LIST, RESEARCH_DOMAINS } from '@/lib/domains';
import {
  listDocuments,
  listLibraryPapersApi,
  listProjectsApi,
} from '@/lib/api';
import { Paper, ProjectWorkspace, ResearchDomain, UploadedDoc } from '@/lib/types';

const RESEARCH_SUGGESTIONS: {
  title: string;
  query: string;
  domain: ResearchDomain;
  tag: string;
}[] = [
    {
      title: 'Explore sparse attention mechanisms',
      query: 'sparse flash attention linear transformers',
      domain: 'computer_science_ai',
      tag: 'CS & AI',
    },
    {
      title: 'Review Phase 3 mRNA lipid nanoparticle trials',
      query: 'mRNA vaccine lipid nanoparticle clinical trial',
      domain: 'medical_healthcare',
      tag: 'Medicine',
    },
    {
      title: 'Investigate CRISPR base editing in drought-resilient crops',
      query: 'CRISPR Cas9 base editing drought resilience',
      domain: 'agriculture',
      tag: 'AgriTech',
    },
  ];

export default function DashboardPage() {
  const router = useRouter();
  const { profile: authProfile, loading: profileLoading } = useAuthProfile();
  const profile = authProfile || {
    id: '', full_name: 'Researcher', email: '', institution: '',
    primary_domain: 'computer_science_ai' as ResearchDomain, role: 'researcher'
  };
  const hydrated = !profileLoading;
  const [activeDomain, setActiveDomain] = useState<ResearchDomain>(
    profile.primary_domain
  );
  const [hasManualDomainSelection, setHasManualDomainSelection] = useState(false);
  const [heroQuery, setHeroQuery] = useState('');
  const [projects, setProjects] = useState<ProjectWorkspace[]>([]);
  const [savedPapers, setSavedPapers] = useState<Paper[]>([]);
  const [documents, setDocuments] = useState<UploadedDoc[]>([]);
  const [selectedPaper, setSelectedPaper] = useState<Paper | null>(null);
  const [selectedDoc, setSelectedDoc] = useState<UploadedDoc | null>(null);
  const [isSummaryOpen, setIsSummaryOpen] = useState(false);

  useEffect(() => {
    if (hydrated && !hasManualDomainSelection) {
      setActiveDomain(profile.primary_domain);
    }
  }, [hydrated, hasManualDomainSelection, profile.primary_domain]);

  const activeMeta = RESEARCH_DOMAINS[activeDomain];

  // Fetch authenticated user's persisted projects, saved papers, and PDFs from backend
  useEffect(() => {
    if (!hydrated || !profile.id) return;
    let cancelled = false;

    async function loadUserWorkspaceData() {
      const [projRes, libRes, docsRes] = await Promise.allSettled([
        listProjectsApi(),
        listLibraryPapersApi(),
        listDocuments(),
      ]);
      if (cancelled) return;
      if (projRes.status === 'fulfilled') setProjects(projRes.value);
      if (libRes.status === 'fulfilled') setSavedPapers(libRes.value);
      if (docsRes.status === 'fulfilled') setDocuments(docsRes.value);
    }

    loadUserWorkspaceData();
    return () => {
      cancelled = true;
    };
  }, [hydrated, profile.id]);

  const savedPapersCount = savedPapers.length;
  const filteredSaved = savedPapers.filter((p) => p.domain === activeDomain);
  const displayPapers =
    filteredSaved.length > 0
      ? filteredSaved
      : savedPapers.length > 0
      ? savedPapers.slice(0, 4)
      : [];

  const handleHeroSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const q = heroQuery.trim();
    if (!q) {
      router.push(`/discover?domain=${encodeURIComponent(activeDomain)}`);
      return;
    }
    router.push(
      `/discover?q=${encodeURIComponent(q)}&domain=${encodeURIComponent(activeDomain)}`
    );
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-7 space-y-6">
      {/* Hero: Personalized Greeting + Research Search + Quick Actions */}
      <Card className="p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 flex-wrap">
              <DomainBadge domain={activeDomain} size="sm" />
              {profile.institution && (
                <span className="text-[11px] text-ink-secondary">
                  {profile.institution}
                </span>
              )}
            </div>
            <h1 className="text-xl sm:text-2xl font-semibold text-ink-primary tracking-tight">
              {formatWelcomeGreeting(profile.full_name)}
            </h1>
            <p className="text-xs text-ink-secondary max-w-2xl">
              Search verified literature across OpenAlex, arXiv, PubMed, and Semantic Scholar, inspect uploaded PDFs, or synthesize citations in your workspaces.
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap shrink-0">
            <Link href="/discover">
              <Button variant="primary" size="md">
                <Compass className="w-3.5 h-3.5" />
                Discover Papers
              </Button>
            </Link>
            <Link href="/upload">
              <Button variant="outline" size="md">
                <UploadCloud className="w-3.5 h-3.5 text-ink-secondary" />
                Analyze PDF
              </Button>
            </Link>
            <Link href="/projects?new=1">
              <Button variant="outline" size="md">
                <Plus className="w-3.5 h-3.5 text-ink-secondary" />
                Start Research Project
              </Button>
            </Link>
          </div>
        </div>

        {/* Prominent Research Search Bar */}
        <form onSubmit={handleHeroSearch} className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-ink-muted absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={heroQuery}
              onChange={(e) => setHeroQuery(e.target.value)}
              placeholder={`Search peer-reviewed papers, DOIs, or topics in ${activeMeta.label}...`}
              className="w-full h-10 pl-10 pr-4 bg-surface-subtle border border-border rounded-lg text-xs text-ink-primary placeholder:text-ink-muted focus:outline-none focus:bg-surface focus:border-accent focus:ring-2 focus:ring-accent/15 transition-all"
            />
          </div>
          <Button type="submit" variant="primary" size="lg" className="shrink-0">
            <span>Search Literature</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Button>
        </form>

        {/* Domain Filter Strip */}
        <div className="flex items-center gap-1.5 flex-wrap pt-1 border-t border-border">
          <span className="text-[11px] font-medium text-ink-muted mr-1">
            Focus discipline:
          </span>
          {DOMAIN_LIST.map((dom) => {
            const active = activeDomain === dom.id;
            return (
              <button
                key={dom.id}
                type="button"
                onClick={() => {
                  setHasManualDomainSelection(true);
                  setActiveDomain(dom.id);
                }}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-medium border transition-colors ${active
                  ? 'bg-accent-soft text-accent border-accent-border font-semibold'
                  : 'bg-surface text-ink-secondary border-border hover:text-ink-primary hover:bg-surface-subtle'
                  }`}
              >
                <span
                  className="w-1.5 h-1.5 rounded-full shrink-0"
                  style={{ backgroundColor: dom.accentColor }}
                />
                {dom.shortLabel}
              </button>
            );
          })}
        </div>
      </Card>

      {/* Clinical Notice */}
      {activeMeta.isClinical && <ClinicalDisclaimerBanner />}

      {/* Research Statistics (derived directly from user workspace & library data) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="p-4 space-y-1.5">
          <div className="flex items-center justify-between text-ink-secondary">
            <span className="text-xs font-medium">Saved Papers</span>
            <BookOpen className="w-4 h-4 text-accent" />
          </div>
          <div className="text-2xl font-semibold text-ink-primary">
            {savedPapersCount}
          </div>
          <p className="text-[11px] text-ink-secondary">
            Persisted in your personal library
          </p>
        </Card>

        <Card className="p-4 space-y-1.5">
          <div className="flex items-center justify-between text-ink-secondary">
            <span className="text-xs font-medium">Active Projects</span>
            <FolderKanban className="w-4 h-4 text-accent" />
          </div>
          <div className="text-2xl font-semibold text-ink-primary">
            {projects.length}
          </div>
          <p className="text-[11px] text-ink-secondary">
            {projects.filter((p) => p.is_private).length} private ·{' '}
            {projects.filter((p) => !p.is_private).length} shared
          </p>
        </Card>

        <Card className="p-4 space-y-1.5">
          <div className="flex items-center justify-between text-ink-secondary">
            <span className="text-xs font-medium">Indexed PDFs</span>
            <FileText className="w-4 h-4 text-accent" />
          </div>
          <div className="text-2xl font-semibold text-ink-primary">
            {documents.length}
          </div>
          <p className="text-[11px] text-ink-secondary">
            Parsed via PyMuPDF chunk store
          </p>
        </Card>

        <Card className="p-4 space-y-1.5">
          <div className="flex items-center justify-between text-ink-secondary">
            <span className="text-xs font-medium">Citation Verification</span>
            <ShieldCheck className="w-4 h-4 text-status-success" />
          </div>
          <div className="text-2xl font-semibold text-ink-primary">Crossref</div>
          <p className="text-[11px] text-status-success flex items-center gap-1">
            <CheckCircle2 className="w-3 h-3" />
            DOI authenticity checks active
          </p>
        </Card>
      </div>

      {/* Main Content Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left Column: Active Projects + Uploaded Docs + Suggestions */}
        <div className="space-y-6">
          {/* Active Projects */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-ink-primary">
                Active Projects
              </h2>
              <Link
                href="/projects"
                className="text-xs font-medium text-accent hover:text-accent-hover inline-flex items-center gap-1"
              >
                All workspaces <ArrowRight className="w-3 h-3" />
              </Link>
            </div>
            <div className="space-y-2.5">
              {projects.length > 0 ? (
                projects.slice(0, 3).map((project) => (
                  <Link key={project.id} href="/projects" className="block">
                    <Card interactive className="p-4 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <DomainBadge domain={project.domain} size="sm" />
                        <span className="inline-flex items-center gap-1 text-[11px] text-ink-muted">
                          {project.is_private ? (
                            <>
                              <Lock className="w-3 h-3" /> Private
                            </>
                          ) : (
                            <>
                              <Globe className="w-3 h-3 text-status-success" /> Shared
                            </>
                          )}
                        </span>
                      </div>
                      <h3 className="text-xs font-semibold text-ink-primary line-clamp-1">
                        {project.title}
                      </h3>
                      <p className="text-[11px] text-ink-secondary line-clamp-2 leading-relaxed">
                        {project.description}
                      </p>
                      <div className="flex items-center justify-between pt-2 border-t border-border text-[11px] text-ink-muted">
                        <span>{project.paper_count} papers</span>
                        <span>{project.citation_count} citations</span>
                      </div>
                    </Card>
                  </Link>
                ))
              ) : (
                <Card className="p-4 text-xs text-ink-secondary space-y-2">
                  <p>No research workspaces created yet.</p>
                  <Link href="/projects?new=1" className="text-accent font-medium hover:underline inline-flex items-center gap-1">
                    Create your first workspace <ArrowRight className="w-3 h-3" />
                  </Link>
                </Card>
              )}
            </div>
          </section>

          {/* Recently Uploaded Documents */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-ink-primary">
                Recently Uploaded PDFs
              </h2>
              <Link
                href="/upload"
                className="text-xs font-medium text-accent hover:text-accent-hover inline-flex items-center gap-1"
              >
                Manage <ArrowRight className="w-3 h-3" />
              </Link>
            </div>
            <div className="space-y-2.5">
              {documents.length > 0 ? (
                documents.slice(0, 3).map((doc) => {
                  const title = doc.inferred_title || doc.title || doc.filename;
                  const pages = doc.pages ?? doc.total_pages ?? 0;
                  const chunks = doc.chunk_count ?? doc.chunks_count ?? 0;
                  return (
                    <Card key={doc.id} interactive className="p-3.5 space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h3 className="text-xs font-semibold text-ink-primary truncate">
                            {title}
                          </h3>
                          <p className="text-[11px] text-ink-muted font-mono truncate mt-0.5">
                            {doc.filename} · {pages}p · {chunks} chunks
                          </p>
                        </div>
                        <Badge variant="success" size="sm">
                          Indexed
                        </Badge>
                      </div>
                      <div className="flex items-center gap-2 pt-1">
                        <Button
                          variant="outline"
                          size="xs"
                          onClick={() => {
                            setSelectedDoc(doc);
                            setIsSummaryOpen(true);
                          }}
                        >
                          <Sparkles className="w-3 h-3 text-accent" />
                          Summary &amp; Q&amp;A
                        </Button>
                        <Button
                          variant="ghost"
                          size="xs"
                          onClick={() =>
                            router.push(`/chat?doc=${encodeURIComponent(doc.id)}`)
                          }
                        >
                          <MessageSquare className="w-3 h-3" />
                          Chat
                        </Button>
                      </div>
                    </Card>
                  );
                })
              ) : (
                <Card className="p-4 text-xs text-ink-secondary space-y-2">
                  <p>No private PDFs uploaded yet.</p>
                  <Link href="/upload" className="text-accent font-medium hover:underline inline-flex items-center gap-1">
                    Upload a research PDF <ArrowRight className="w-3 h-3" />
                  </Link>
                </Card>
              )}
            </div>
          </section>

          {/* Useful Research Suggestions */}
          <section className="space-y-3">
            <h2 className="text-sm font-semibold text-ink-primary flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-accent-secondary" />
              Research Suggestions
            </h2>
            <Card className="p-3.5 space-y-2">
              {RESEARCH_SUGGESTIONS.map((item, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() =>
                    router.push(
                      `/discover?q=${encodeURIComponent(item.query)}&domain=${encodeURIComponent(item.domain)}`
                    )
                  }
                  className="w-full text-left p-2.5 rounded-lg border border-border bg-surface-subtle hover:bg-accent-soft hover:border-accent-border transition-colors flex items-center justify-between gap-2 group"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-ink-primary group-hover:text-accent truncate">
                      {item.title}
                    </p>
                    <p className="text-[10px] text-ink-muted mt-0.5">{item.tag}</p>
                  </div>
                  <ArrowRight className="w-3.5 h-3.5 text-ink-muted group-hover:text-accent shrink-0" />
                </button>
              ))}
            </Card>
          </section>
        </div>

        {/* Right Column (2 cols): Recently Explored Papers */}
        <div className="lg:col-span-2 space-y-3">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div>
              <h2 className="text-sm font-semibold text-ink-primary">
                Your Saved Literature
              </h2>
              <p className="text-xs text-ink-secondary">
                {savedPapers.length > 0
                  ? `Showing your saved papers in ${activeMeta.label}`
                  : 'Papers you save from Discover will appear here.'}
              </p>
            </div>
            <Link
              href="/discover"
              className="text-xs font-medium text-accent hover:text-accent-hover inline-flex items-center gap-1"
            >
              Explore 250M+ Works <ArrowRight className="w-3 h-3" />
            </Link>
          </div>

          <div className="space-y-3">
            {displayPapers.length > 0 ? (
              displayPapers.map((paper) => (
                <PaperCard
                  key={paper.id}
                  paper={paper}
                  onSelectPaper={(p) => setSelectedPaper(p)}
                />
              ))
            ) : (
              <Card className="p-5 text-sm text-ink-secondary">
                <p>Your library is empty.</p>
                <Link
                  href="/discover"
                  className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline"
                >
                  Discover papers <ArrowRight className="w-3 h-3" />
                </Link>
              </Card>
            )}
          </div>
        </div>
      </div>

      {/* Modals */}
      {selectedPaper && (
        <PaperDetailModal
          paper={selectedPaper}
          onClose={() => setSelectedPaper(null)}
        />
      )}

      <DocumentSummaryModal
        document={selectedDoc}
        isOpen={isSummaryOpen}
        onClose={() => setIsSummaryOpen(false)}
        onOpenInChat={(doc) => router.push(`/chat?doc=${encodeURIComponent(doc.id)}`)}
      />
    </div>
  );
}
