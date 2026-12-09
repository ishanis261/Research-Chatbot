'use client';

import React, { useState, useEffect, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  FolderKanban,
  Plus,
  Lock,
  Globe,
  BookOpen,
  ShieldCheck,
  X,
  FileText,
  Sparkles,
  MessageSquare,
  Compass,
  UploadCloud,
  Share2,
  Check,
  ChevronRight,
  ArrowLeft,
  Trash2,
  AlertCircle,
} from 'lucide-react';
import { ProjectWorkspace, ResearchDomain, UploadedDoc, Paper } from '@/lib/types';
import { DOMAIN_LIST } from '@/lib/domains';
import {
  createProjectApi,
  deleteProjectApi,
  listDocuments,
  listLibraryPapersApi,
  listProjectsApi,
  updateProjectApi,
} from '@/lib/api';
import { DomainBadge } from '@/components/academic/DomainBadge';
import { DocumentSummaryModal } from '@/components/academic/DocumentSummaryModal';
import { PaperDetailModal } from '@/components/academic/PaperDetailModal';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';

function ProjectsContent() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const [projects, setProjects] = useState<ProjectWorkspace[]>([]);
  const [documents, setDocuments] = useState<UploadedDoc[]>([]);
  const [papers, setPapers] = useState<Paper[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [selectedFilter, setSelectedFilter] = useState<string>('all');
  const [activeWorkspaceId, setActiveWorkspaceId] = useState<string | null>(null);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isSavingProject, setIsSavingProject] = useState(false);
  const [selectedDocForSummary, setSelectedDocForSummary] = useState<UploadedDoc | null>(null);
  const [isSummaryOpen, setIsSummaryOpen] = useState(false);
  const [selectedPaperForModal, setSelectedPaperForModal] = useState<Paper | null>(null);
  const [copiedLink, setCopiedLink] = useState<string | null>(null);

  const [newTitle, setNewTitle] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newDomain, setNewDomain] = useState<ResearchDomain>('computer_science_ai');
  const [isPrivate, setIsPrivate] = useState(true);

  useEffect(() => {
    if (searchParams.get('new') === '1') {
      setIsModalOpen(true);
    }
  }, [searchParams]);

  useEffect(() => {
    let cancelled = false;
    async function fetchData() {
      setIsLoading(true);
      setErrorMsg(null);
      try {
        const [projList, docsList, libList] = await Promise.all([
          listProjectsApi(),
          listDocuments(),
          listLibraryPapersApi(),
        ]);
        if (cancelled) return;
        setProjects(projList);
        setDocuments(docsList);
        setPapers(libList);
      } catch (err) {
        if (!cancelled) {
          setErrorMsg(
            err instanceof Error ? err.message : 'Unable to load research workspaces.'
          );
        }
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    }
    fetchData();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() || isSavingProject) return;
    setIsSavingProject(true);
    setErrorMsg(null);
    try {
      const created = await createProjectApi({
        title: newTitle.trim(),
        description: newDesc.trim() || 'Active multidisciplinary research project workspace.',
        domain: newDomain,
        is_private: isPrivate,
      });
      setProjects((prev) => [created, ...prev]);
      setNewTitle('');
      setNewDesc('');
      setIsModalOpen(false);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to create workspace.'
      );
    } finally {
      setIsSavingProject(false);
    }
  };

  const handleTogglePrivacy = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const target = projects.find((p) => p.id === id);
    if (!target) return;
    const nextPrivacy = !target.is_private;
    try {
      const updated = await updateProjectApi(id, { is_private: nextPrivacy });
      setProjects((prev) =>
        prev.map((p) => (p.id === id ? { ...p, is_private: updated.is_private } : p))
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to update workspace privacy.'
      );
    }
  };

  const handleDeleteProject = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await deleteProjectApi(id);
      setProjects((prev) => prev.filter((p) => p.id !== id));
      if (activeWorkspaceId === id) {
        setActiveWorkspaceId(null);
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to delete workspace.'
      );
    }
  };

  const handleCopyShareLink = (project: ProjectWorkspace, e: React.MouseEvent) => {
    e.stopPropagation();
    const url = `${window.location.origin}/projects?shared=${project.id}`;
    navigator.clipboard.writeText(url);
    setCopiedLink(project.id);
    setTimeout(() => setCopiedLink(null), 2000);
  };

  const filteredProjects = projects.filter(
    (p) => selectedFilter === 'all' || p.domain === selectedFilter
  );

  const activeWorkspace = projects.find((p) => p.id === activeWorkspaceId);

  const getWorkspaceDocs = (ws: ProjectWorkspace): UploadedDoc[] => {
    const directMatch = documents.filter((d) => d.workspace_id === ws.id);
    if (directMatch.length > 0) return directMatch;
    return documents.filter((d) => d.domain === ws.domain);
  };

  const getWorkspacePapers = (ws: ProjectWorkspace): Paper[] => {
    return papers.filter((p) => p.domain === ws.domain || p.is_saved);
  };

  const handleOpenDocSummary = (doc: UploadedDoc, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setSelectedDocForSummary(doc);
    setIsSummaryOpen(true);
  };

  const handleOpenInChat = (doc: UploadedDoc) => {
    router.push(`/chat?doc=${encodeURIComponent(doc.id)}`);
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-7 space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 flex-wrap">
            <Badge variant="accent">Workspaces &amp; Projects</Badge>
            <span className="text-xs text-ink-secondary flex items-center gap-1">
              <ShieldCheck className="w-3.5 h-3.5 text-status-success" />
              Row-Level Security Isolated
            </span>
          </div>
          <h1 className="text-2xl font-semibold text-ink-primary tracking-tight">
            Research Workspaces
          </h1>
          <p className="text-xs text-ink-secondary max-w-xl leading-relaxed">
            Organize uploaded manuscripts, discovered literature, and privacy settings inside domain-scoped research environments.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {activeWorkspace && (
            <Button
              variant="outline"
              size="md"
              onClick={() => setActiveWorkspaceId(null)}
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              All Workspaces
            </Button>
          )}
          <Button
            variant="primary"
            size="md"
            onClick={() => setIsModalOpen(true)}
          >
            <Plus className="w-3.5 h-3.5" />
            Create Workspace
          </Button>
        </div>
      </div>

      {/* Error Notice */}
      {errorMsg && (
        <div className="p-3.5 rounded-xl border border-status-errorBorder bg-status-errorBg text-xs text-status-error flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* WORKSPACE DETAIL VIEW */}
      {isLoading ? (
        <Card className="p-8 text-center text-xs text-ink-secondary">
          Loading your persisted research workspaces...
        </Card>
      ) : activeWorkspace ? (
        <div className="space-y-6">
          <Card className="p-6">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="space-y-2">
                <div className="flex items-center gap-2 flex-wrap">
                  <DomainBadge domain={activeWorkspace.domain} size="sm" />
                  <button
                    type="button"
                    onClick={(e) => handleTogglePrivacy(activeWorkspace.id, e)}
                    className={`inline-flex items-center gap-1.5 text-[11px] font-medium px-2.5 py-0.5 rounded-md border transition-colors ${
                      activeWorkspace.is_private
                        ? 'bg-surface-muted text-ink-secondary border-border hover:text-ink-primary'
                        : 'bg-status-successBg text-status-success border-status-successBorder'
                    }`}
                    title="Toggle Private vs Public status"
                  >
                    {activeWorkspace.is_private ? (
                      <>
                        <Lock className="w-3 h-3" /> Private (Encrypted)
                      </>
                    ) : (
                      <>
                        <Globe className="w-3 h-3" /> Public (Shared)
                      </>
                    )}
                  </button>

                  {!activeWorkspace.is_private && (
                    <button
                      type="button"
                      onClick={(e) => handleCopyShareLink(activeWorkspace, e)}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-accent bg-accent-soft hover:bg-accent-border/50 border border-accent-border px-2.5 py-0.5 rounded-md transition-colors"
                    >
                      {copiedLink === activeWorkspace.id ? (
                        <>
                          <Check className="w-3 h-3 text-status-success" />
                          Link Copied
                        </>
                      ) : (
                        <>
                          <Share2 className="w-3 h-3" />
                          Copy Public Link
                        </>
                      )}
                    </button>
                  )}
                </div>

                <h2 className="text-xl font-semibold text-ink-primary">
                  {activeWorkspace.title}
                </h2>
                <p className="text-xs text-ink-secondary max-w-2xl leading-relaxed">
                  {activeWorkspace.description}
                </p>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <Button
                  variant="primary"
                  size="md"
                  onClick={() => router.push('/upload')}
                >
                  <UploadCloud className="w-3.5 h-3.5" />
                  Upload PDF
                </Button>
                <Button
                  variant="outline"
                  size="md"
                  onClick={() =>
                    router.push(
                      `/discover?domain=${encodeURIComponent(activeWorkspace.domain)}`
                    )
                  }
                >
                  <Compass className="w-3.5 h-3.5" />
                  Discover Papers
                </Button>
              </div>
            </div>
          </Card>

          {/* Uploaded Documents */}
          <div className="space-y-3">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <h3 className="text-sm font-semibold text-ink-primary flex items-center gap-2">
                <FileText className="w-4 h-4 text-accent" />
                Uploaded Documents ({getWorkspaceDocs(activeWorkspace).length})
              </h3>
              <span className="text-[11px] text-ink-secondary">
                Inspect structured summaries or ask grounded questions per PDF.
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {getWorkspaceDocs(activeWorkspace).map((doc) => {
                const title = doc.inferred_title || doc.title || doc.filename;
                const pages = doc.pages ?? doc.total_pages ?? 0;
                const chunks = doc.chunk_count ?? doc.chunks_count ?? 0;

                return (
                  <Card
                    key={doc.id}
                    interactive
                    className="p-5 flex flex-col justify-between space-y-3"
                  >
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <DomainBadge domain={doc.domain} size="sm" />
                        <Badge variant="success" size="sm">
                          Indexed
                        </Badge>
                      </div>

                      <div>
                        <h4 className="text-xs font-semibold text-ink-primary leading-snug">
                          {title}
                        </h4>
                        <p className="text-[11px] text-ink-muted font-mono mt-0.5">
                          {doc.filename} · {pages} pages · {chunks} chunks
                        </p>
                      </div>

                      {doc.executive_summary && (
                        <p className="text-xs text-ink-secondary line-clamp-2 leading-relaxed bg-surface-subtle p-2.5 rounded-lg border border-border">
                          {doc.executive_summary}
                        </p>
                      )}
                    </div>

                    <div className="pt-2.5 border-t border-border flex items-center justify-between gap-2">
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={(e) => handleOpenDocSummary(doc, e)}
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        View Summary &amp; Ask AI
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => handleOpenInChat(doc)}
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        Chat with PDF
                      </Button>
                    </div>
                  </Card>
                );
              })}
            </div>
          </div>

          {/* Researched Literature */}
          <div className="space-y-3 pt-2">
            <h3 className="text-sm font-semibold text-ink-primary flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-accent" />
              Researched Literature &amp; Saved Papers (
              {getWorkspacePapers(activeWorkspace).length})
            </h3>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {getWorkspacePapers(activeWorkspace).map((paper) => (
                <Card
                  key={paper.id}
                  interactive
                  className="p-5 flex flex-col justify-between space-y-3"
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <Badge variant="neutral" size="sm">
                        {paper.source || 'Peer-Reviewed'}
                      </Badge>
                      {paper.publication_year && (
                        <span className="text-[11px] font-mono text-ink-secondary">
                          {paper.publication_year}
                        </span>
                      )}
                    </div>

                    <div>
                      <h4 className="text-xs font-semibold text-ink-primary leading-snug">
                        {paper.title}
                      </h4>
                      <p className="text-[11px] text-ink-secondary mt-0.5 truncate">
                        {paper.authors.map((a) => a.name).join(', ')}
                      </p>
                    </div>

                    {paper.abstract && (
                      <p className="text-xs text-ink-secondary line-clamp-2 leading-relaxed">
                        {paper.abstract}
                      </p>
                    )}
                  </div>

                  <div className="pt-2.5 border-t border-border flex items-center justify-between text-xs">
                    <span className="text-[11px] text-ink-muted">
                      {paper.citation_count
                        ? `${paper.citation_count.toLocaleString()} citations`
                        : 'Verified DOI'}
                    </span>
                    <button
                      type="button"
                      onClick={() => setSelectedPaperForModal(paper)}
                      className="text-xs text-accent hover:text-accent-hover hover:underline font-medium"
                    >
                      View Details →
                    </button>
                  </div>
                </Card>
              ))}
            </div>
          </div>
        </div>
      ) : (
        /* WORKSPACES GRID */
        <div className="space-y-5">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 text-xs">
            <button
              type="button"
              onClick={() => setSelectedFilter('all')}
              className={`px-3 py-1.5 rounded-lg font-medium whitespace-nowrap border transition-colors ${
                selectedFilter === 'all'
                  ? 'bg-accent text-white border-accent'
                  : 'bg-surface border-border text-ink-secondary hover:text-ink-primary'
              }`}
            >
              All Domains ({projects.length})
            </button>
            {DOMAIN_LIST.map((dom) => {
              const count = projects.filter((p) => p.domain === dom.id).length;
              return (
                <button
                  type="button"
                  key={dom.id}
                  onClick={() => setSelectedFilter(dom.id)}
                  className={`px-3 py-1.5 rounded-lg font-medium whitespace-nowrap border transition-colors flex items-center gap-1.5 ${
                    selectedFilter === dom.id
                      ? 'bg-accent text-white border-accent'
                      : 'bg-surface border-border text-ink-secondary hover:text-ink-primary'
                  }`}
                >
                  <span>{dom.shortLabel}</span>
                  <span className="text-[10px] opacity-80">({count})</span>
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredProjects.map((project) => {
              const wsDocs = getWorkspaceDocs(project);
              const wsPapers = getWorkspacePapers(project);

              return (
                <Card
                  key={project.id}
                  interactive
                  onClick={() => setActiveWorkspaceId(project.id)}
                  className="p-5 cursor-pointer flex flex-col justify-between space-y-4"
                >
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <DomainBadge domain={project.domain} size="sm" />
                      <button
                        type="button"
                        onClick={(e) => handleTogglePrivacy(project.id, e)}
                        className={`inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-md border transition-colors ${
                          project.is_private
                            ? 'bg-surface-muted text-ink-secondary border-border hover:text-ink-primary'
                            : 'bg-status-successBg text-status-success border-status-successBorder'
                        }`}
                        title="Toggle Private vs Public"
                      >
                        {project.is_private ? (
                          <>
                            <Lock className="w-3 h-3" /> Private
                          </>
                        ) : (
                          <>
                            <Globe className="w-3 h-3" /> Public
                          </>
                        )}
                      </button>
                    </div>

                    <div>
                      <h3 className="text-sm font-semibold text-ink-primary">
                        {project.title}
                      </h3>
                      <p className="text-xs text-ink-secondary mt-1 leading-relaxed line-clamp-2">
                        {project.description}
                      </p>
                    </div>

                    {wsDocs.length > 0 && (
                      <div className="space-y-1 bg-surface-subtle p-3 rounded-lg border border-border">
                        <span className="text-[10px] font-semibold text-ink-secondary uppercase tracking-wider flex items-center gap-1">
                          <FileText className="w-3 h-3 text-accent" />
                          Uploaded PDFs ({wsDocs.length})
                        </span>
                        {wsDocs.slice(0, 2).map((d) => {
                          const title = d.inferred_title || d.title || d.filename;
                          const pages = d.pages ?? d.total_pages ?? 0;
                          return (
                            <div
                              key={d.id}
                              className="flex items-center justify-between text-[11px] pt-0.5 gap-2"
                            >
                              <span className="truncate font-medium text-ink-primary">
                                {title}
                              </span>
                              <span className="text-[10px] text-ink-muted font-mono shrink-0">
                                {pages}p
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    <div className="flex items-center gap-1.5 flex-wrap">
                      {project.tags.map((t, i) => (
                        <span
                          key={i}
                          className="text-[10px] bg-surface-subtle text-ink-secondary border border-border px-2 py-0.5 rounded-md"
                        >
                          #{t}
                        </span>
                      ))}
                    </div>
                  </div>

                  <div className="pt-3 border-t border-border flex items-center justify-between text-xs">
                    <span className="text-[11px] font-medium text-ink-secondary">
                      {wsDocs.length} PDFs · {wsPapers.length} papers
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={(e) => handleDeleteProject(project.id, e)}
                        className="p-1 rounded text-ink-muted hover:text-status-error hover:bg-status-errorBg transition-colors"
                        title="Delete workspace"
                        aria-label={`Delete workspace ${project.title}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                      <span className="text-xs font-medium text-accent flex items-center gap-0.5">
                        Open Workspace <ChevronRight className="w-3.5 h-3.5" />
                      </span>
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>
        </div>
      )}

      {/* Create Workspace Modal */}
      <Modal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        maxWidthClass="max-w-lg"
      >
        <div className="p-6 space-y-4">
          <div className="flex items-center justify-between border-b border-border pb-3">
            <h2 className="text-sm font-semibold text-ink-primary flex items-center gap-2">
              <FolderKanban className="w-4 h-4 text-accent" />
              Create Research Project Workspace
            </h2>
            <button
              type="button"
              onClick={() => setIsModalOpen(false)}
              className="text-ink-muted hover:text-ink-primary p-1 rounded-md"
              aria-label="Close modal"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <form onSubmit={handleCreateProject} className="space-y-4 text-xs">
            <div className="space-y-1.5">
              <label className="font-medium text-ink-primary block">Workspace Title</label>
              <input
                type="text"
                required
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="e.g. Clinical Pharmacokinetics & Drug Bioequivalence"
                className="w-full h-9 px-3 bg-surface-subtle border border-border rounded-lg text-xs text-ink-primary placeholder:text-ink-muted focus:outline-none focus:bg-surface focus:border-accent"
              />
            </div>

            <div className="space-y-1.5">
              <label className="font-medium text-ink-primary block">
                Academic Discipline
              </label>
              <select
                value={newDomain}
                onChange={(e) => setNewDomain(e.target.value as ResearchDomain)}
                className="w-full h-9 px-3 bg-surface-subtle border border-border rounded-lg text-xs text-ink-primary focus:outline-none focus:bg-surface focus:border-accent"
              >
                {DOMAIN_LIST.map((dom) => (
                  <option key={dom.id} value={dom.id}>
                    {dom.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="font-medium text-ink-primary block">
                Description &amp; Research Aims
              </label>
              <textarea
                rows={3}
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                placeholder="Describe hypotheses, target venues, and methodology..."
                className="w-full p-3 bg-surface-subtle border border-border rounded-lg text-xs text-ink-primary placeholder:text-ink-muted focus:outline-none focus:bg-surface focus:border-accent"
              />
            </div>

            <div className="p-3 bg-surface-subtle rounded-lg border border-border flex items-center justify-between gap-3">
              <div>
                <p className="font-medium text-ink-primary">Private by Default</p>
                <p className="text-[11px] text-ink-secondary">
                  Row-Level Security (RLS) restricts access to your authenticated identity.
                </p>
              </div>
              <input
                type="checkbox"
                checked={isPrivate}
                onChange={(e) => setIsPrivate(e.target.checked)}
                className="w-4 h-4 rounded border-border-strong text-accent focus:ring-accent"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-border">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setIsModalOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" variant="primary" size="sm">
                Create Workspace
              </Button>
            </div>
          </form>
        </div>
      </Modal>

      <DocumentSummaryModal
        document={selectedDocForSummary}
        isOpen={isSummaryOpen}
        onClose={() => setIsSummaryOpen(false)}
        onOpenInChat={handleOpenInChat}
      />

      {selectedPaperForModal && (
        <PaperDetailModal
          paper={selectedPaperForModal}
          onClose={() => setSelectedPaperForModal(null)}
        />
      )}
    </div>
  );
}

export default function ProjectsPage() {
  return (
    <Suspense
      fallback={
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-7 text-xs text-ink-secondary">
          Loading workspaces...
        </div>
      }
    >
      <ProjectsContent />
    </Suspense>
  );
}
