'use client';

import React, { useState, useRef, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import {
  UploadCloud,
  FileText,
  CheckCircle2,
  ShieldCheck,
  Trash2,
  Sparkles,
  Lock,
  MessageSquare,
  AlertCircle,
  X,
  RefreshCw,
  Download,
} from 'lucide-react';
import { UploadedDoc, ResearchDomain, ProjectWorkspace } from '@/lib/types';
import { DOMAIN_LIST } from '@/lib/domains';
import {
  listDocuments,
  listProjectsApi,
  getDocumentDownloadUrlApi,
  uploadPdfDocument,
  deleteDocument,
} from '@/lib/api';
import { sanitizeExternalUrl } from '@/lib/url-safety';
import { DomainBadge } from '@/components/academic/DomainBadge';
import { DocumentSummaryModal } from '@/components/academic/DocumentSummaryModal';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { EmptyState } from '@/components/ui/EmptyState';

export default function UploadPage() {
  const router = useRouter();
  const [documents, setDocuments] = useState<UploadedDoc[]>([]);
  const [projects, setProjects] = useState<ProjectWorkspace[]>([]);
  const [isLoadingDocs, setIsLoadingDocs] = useState(true);
  const [isDragging, setIsDragging] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [selectedWorkspace, setSelectedWorkspace] = useState('');
  const [selectedDomain, setSelectedDomain] = useState<ResearchDomain>('medical_healthcare');
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const [selectedDocForSummary, setSelectedDocForSummary] = useState<UploadedDoc | null>(null);
  const [isSummaryOpen, setIsSummaryOpen] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const loadBackendDocs = async () => {
    setIsLoadingDocs(true);
    try {
      const backendDocs = await listDocuments();
      setDocuments(backendDocs);
      setErrorMessage(null);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Unable to load indexed documents from backend.';
      setErrorMessage(msg);
    } finally {
      setIsLoadingDocs(false);
    }
  };

  useEffect(() => {
    loadBackendDocs();
    listProjectsApi()
      .then((items) => setProjects(items))
      .catch(() => {
        // Non-blocking: user may have no projects or offline backend
      });
  }, []);

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = () => {
    setIsDragging(false);
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const files = e.dataTransfer.files;
    if (files.length > 0) {
      await processFileUpload(files[0]);
    }
  };

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      await processFileUpload(e.target.files[0]);
      e.target.value = '';
    }
  };

  const MAX_CLIENT_UPLOAD_BYTES = 20 * 1024 * 1024;

  const processFileUpload = async (file: File) => {
    if (!file.name.toLowerCase().endsWith('.pdf')) {
      setErrorMessage('Only PDF files (.pdf) are supported for scientific analysis.');
      setSuccessMessage(null);
      return;
    }

    if (file.size === 0) {
      setErrorMessage('The selected PDF file is empty.');
      setSuccessMessage(null);
      return;
    }

    if (file.size > MAX_CLIENT_UPLOAD_BYTES) {
      setErrorMessage('PDF file exceeds the maximum allowed upload size of 20 MB.');
      setSuccessMessage(null);
      return;
    }

    setErrorMessage(null);
    setSuccessMessage(null);
    setIsUploading(true);
    setUploadProgress(30);
    setUploadStatus(`Uploading "${file.name}" to PyMuPDF parser...`);

    try {
      setUploadProgress(65);
      setUploadStatus('Extracting multi-column sections, page anchors, and chunks...');
      const savedDoc = await uploadPdfDocument(
        file,
        selectedWorkspace || undefined,
        selectedDomain
      );

      setUploadProgress(100);
      setDocuments((prev) => [savedDoc, ...prev.filter((d) => d.id !== savedDoc.id)]);
      setSuccessMessage(
        `Indexed "${savedDoc.inferred_title || savedDoc.filename}" (${savedDoc.pages} pages, ${savedDoc.chunk_count} chunks).`
      );
      setSelectedDocForSummary(savedDoc);
      setIsSummaryOpen(true);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Failed to upload and parse PDF document.';
      setErrorMessage(`PDF upload failed: ${msg}`);
    } finally {
      setIsUploading(false);
      setUploadProgress(0);
      setUploadStatus(null);
    }
  };

  const handleDelete = async (doc: UploadedDoc) => {
    if (deletingId) return;
    setErrorMessage(null);
    setSuccessMessage(null);
    setDeletingId(doc.id);

    try {
      await deleteDocument(doc.id);
      setDocuments((prev) => prev.filter((d) => d.id !== doc.id));
      setSuccessMessage(`Deleted "${doc.inferred_title || doc.filename}" from backend storage.`);
      if (selectedDocForSummary?.id === doc.id) {
        setIsSummaryOpen(false);
        setSelectedDocForSummary(null);
      }
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Failed to delete document from backend.';
      setErrorMessage(`Could not delete "${doc.filename}": ${msg}`);
    } finally {
      setDeletingId(null);
    }
  };

  const handleOpenInChat = (doc: UploadedDoc) => {
    router.push(`/chat?doc=${encodeURIComponent(doc.id)}`);
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-7 space-y-6">
      {/* Header */}
      <div className="space-y-1.5">
        <div className="flex items-center gap-2 flex-wrap">
          <Badge variant="accent">PDF Ingestion &amp; Structural Parser</Badge>
          <span className="text-xs text-ink-secondary flex items-center gap-1">
            <Lock className="w-3.5 h-3.5 text-ink-muted" />
            Private by Default (Zero Model Training on User Data)
          </span>
        </div>
        <h1 className="text-2xl font-semibold text-ink-primary tracking-tight">
          Upload Research Papers &amp; Manuscripts
        </h1>
        <p className="text-xs text-ink-secondary max-w-2xl leading-relaxed">
          Upload preprints, journal articles, or clinical modules. PyMuPDF extracts sections, tables, and page-anchored chunks for grounded Q&amp;A and structured summaries.
        </p>
      </div>

      {/* Workspace & Domain Selection */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Card className="p-4 space-y-2">
          <label htmlFor="upload-workspace" className="text-xs font-semibold text-ink-primary block">
            Target Workspace
          </label>
          <select
            id="upload-workspace"
            value={selectedWorkspace}
            onChange={(e) => setSelectedWorkspace(e.target.value)}
            className="w-full h-9 text-xs bg-surface-subtle border border-border rounded-lg px-3 text-ink-primary focus:outline-none focus:bg-surface focus:border-accent"
          >
            <option value="">No Workspace (General Library)</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title} ({p.domain})
              </option>
            ))}
          </select>
        </Card>

        <Card className="p-4 space-y-2">
          <label htmlFor="upload-domain" className="text-xs font-semibold text-ink-primary block">
            Discipline Domain
          </label>
          <select
            id="upload-domain"
            value={selectedDomain}
            onChange={(e) => setSelectedDomain(e.target.value as ResearchDomain)}
            className="w-full h-9 text-xs bg-surface-subtle border border-border rounded-lg px-3 text-ink-primary focus:outline-none focus:bg-surface focus:border-accent"
          >
            {DOMAIN_LIST.map((d) => (
              <option key={d.id} value={d.id}>
                {d.label}
              </option>
            ))}
          </select>
        </Card>
      </div>

      {/* Drag & Drop Dropzone */}
      <div
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        onClick={() => !isUploading && fileInputRef.current?.click()}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if ((e.key === 'Enter' || e.key === ' ') && !isUploading) {
            e.preventDefault();
            fileInputRef.current?.click();
          }
        }}
        className={`rounded-xl border-2 border-dashed p-10 text-center transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 ${
          isDragging
            ? 'border-accent bg-accent-soft/50'
            : 'border-border-strong bg-surface hover:border-accent/60 hover:bg-surface-subtle'
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept=".pdf"
          onChange={handleFileSelect}
          className="hidden"
        />

        <div className="max-w-md mx-auto space-y-3 pointer-events-none">
          <div className="w-12 h-12 rounded-xl bg-accent-soft text-accent flex items-center justify-center mx-auto border border-accent-border">
            <UploadCloud className="w-6 h-6" />
          </div>
          <div>
            <p className="text-sm font-semibold text-ink-primary">
              Drag and drop your academic PDF here
            </p>
            <p className="text-xs text-ink-secondary mt-1">
              or click to browse from your device (PDF files up to 20 MB)
            </p>
          </div>
          <div className="flex items-center justify-center gap-3 text-[11px] text-ink-secondary">
            <span className="flex items-center gap-1">
              <ShieldCheck className="w-3.5 h-3.5 text-status-success" />
              Private RLS Bucket
            </span>
            <span>·</span>
            <span>Multi-Column Layout Preservation</span>
          </div>
        </div>
      </div>

      {/* Upload Progress Banner */}
      {isUploading && (
        <Card className="p-4 border-accent-border bg-accent-soft/40 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <div className="flex items-center gap-2 font-medium text-ink-primary">
              <div className="w-3.5 h-3.5 rounded-full border-2 border-accent border-t-transparent animate-spin" />
              <span>{uploadStatus}</span>
            </div>
            <span className="font-mono text-[11px] text-accent font-medium">
              {uploadProgress}%
            </span>
          </div>
          <div className="h-1.5 w-full rounded-full bg-surface border border-border overflow-hidden">
            <div
              className="h-full bg-accent transition-all duration-300"
              style={{ width: `${uploadProgress}%` }}
            />
          </div>
        </Card>
      )}

      {/* Honest Error Feedback */}
      {errorMessage && (
        <div className="p-4 rounded-xl border border-status-errorBorder bg-status-errorBg text-xs flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 text-status-error shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold text-status-error">Document Action Failed</p>
              <p className="text-[11px] text-status-error mt-0.5">{errorMessage}</p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <Button variant="danger" size="xs" onClick={loadBackendDocs}>
              <RefreshCw className="w-3 h-3" />
              Refresh
            </Button>
            <button
              type="button"
              onClick={() => setErrorMessage(null)}
              className="p-1 rounded text-status-error hover:bg-status-errorBg"
              aria-label="Dismiss error"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Upload / Delete Success Feedback */}
      {successMessage && (
        <div className="p-3.5 rounded-xl border border-status-successBorder bg-status-successBg text-xs flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-green-900">
            <CheckCircle2 className="w-4 h-4 text-status-success shrink-0" />
            <span className="font-medium">{successMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setSuccessMessage(null)}
            className="p-1 rounded text-green-800 hover:bg-green-100"
            aria-label="Dismiss notice"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Documents List */}
      <div className="space-y-3">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <h2 className="text-sm font-semibold text-ink-primary">
            Parsed &amp; Indexed Documents ({documents.length})
          </h2>
          <span className="text-xs text-ink-secondary">
            Open &ldquo;View Summary &amp; Ask AI&rdquo; to inspect sections and query passages.
          </span>
        </div>

        {isLoadingDocs ? (
          <Card className="p-6 text-xs text-ink-secondary flex items-center gap-2">
            <RefreshCw className="w-3.5 h-3.5 animate-spin text-accent" />
            <span>Loading indexed documents from backend store...</span>
          </Card>
        ) : documents.length > 0 ? (
          <div className="space-y-3">
            {documents.map((doc) => {
              const displayTitle = doc.inferred_title || doc.title || doc.filename;
              const pageCount = doc.pages ?? doc.total_pages ?? 0;
              const chunkCount = doc.chunk_count ?? doc.chunks_count ?? 0;
              const isDeleting = deletingId === doc.id;

              return (
                <Card
                  key={doc.id}
                  interactive
                  className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    <div className="w-9 h-9 rounded-lg bg-accent-soft border border-accent-border flex items-center justify-center text-accent shrink-0 mt-0.5">
                      <FileText className="w-4 h-4" />
                    </div>
                    <div className="space-y-1.5 min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-xs font-semibold text-ink-primary truncate">
                          {displayTitle}
                        </h3>
                        <DomainBadge domain={doc.domain} size="sm" />
                        <Badge variant="success" size="sm">
                          <CheckCircle2 className="w-3 h-3" />
                          Indexed
                        </Badge>
                      </div>
                      <p className="text-[11px] text-ink-secondary font-mono">
                        {doc.filename} · {(doc.size_bytes / (1024 * 1024)).toFixed(2)} MB ·{' '}
                        {pageCount} pages · {chunkCount} chunks
                      </p>
                      {doc.sections_extracted && doc.sections_extracted.length > 0 && (
                        <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                          {doc.sections_extracted.map((sec, i) => (
                            <span
                              key={i}
                              className="text-[10px] bg-surface-subtle text-ink-secondary border border-border px-2 py-0.5 rounded-md font-medium"
                            >
                              {sec}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 self-end sm:self-center shrink-0 flex-wrap">
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => {
                        setSelectedDocForSummary(doc);
                        setIsSummaryOpen(true);
                      }}
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      View Summary &amp; Ask AI
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={downloadingId === doc.id}
                      onClick={async () => {
                        if (downloadingId) return;
                        setDownloadingId(doc.id);
                        try {
                          const { url } = await getDocumentDownloadUrlApi(doc.id);
                          const safeUrl = sanitizeExternalUrl(url, { allowHttp: true });
                          if (safeUrl) {
                            window.open(safeUrl, '_blank', 'noopener,noreferrer');
                          } else {
                            setErrorMessage('Invalid download URL returned for PDF.');
                          }
                        } catch (err) {
                          const msg =
                            err instanceof Error
                              ? err.message
                              : 'Unable to generate PDF download link.';
                          setErrorMessage(msg);
                        } finally {
                          setDownloadingId(null);
                        }
                      }}
                      title="Open private PDF via signed URL"
                    >
                      {downloadingId === doc.id ? (
                        <RefreshCw className="w-3.5 h-3.5 animate-spin text-ink-secondary" />
                      ) : (
                        <Download className="w-3.5 h-3.5 text-ink-secondary" />
                      )}
                      PDF
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => handleOpenInChat(doc)}
                      title="Open in full research chat"
                    >
                      <MessageSquare className="w-3.5 h-3.5 text-ink-secondary" />
                      Chat
                    </Button>
                    <button
                      type="button"
                      disabled={isDeleting}
                      onClick={() => handleDelete(doc)}
                      className="p-2 rounded-lg text-ink-muted hover:text-status-error hover:bg-status-errorBg disabled:opacity-50 transition-colors"
                      title="Delete from backend storage"
                      aria-label={`Delete ${doc.filename}`}
                    >
                      {isDeleting ? (
                        <RefreshCw className="w-4 h-4 animate-spin text-status-error" />
                      ) : (
                        <Trash2 className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </Card>
              );
            })}
          </div>
        ) : (
          <EmptyState
            icon={<FileText className="w-5 h-5" />}
            title="No PDFs indexed yet"
            description="Upload an academic paper or manuscript above to extract sections and ask grounded questions."
          />
        )}
      </div>

      <DocumentSummaryModal
        document={selectedDocForSummary}
        isOpen={isSummaryOpen}
        onClose={() => setIsSummaryOpen(false)}
        onOpenInChat={handleOpenInChat}
      />
    </div>
  );
}
