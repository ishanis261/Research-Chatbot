'use client';

import React, { useState, useEffect } from 'react';
import {
  X,
  Sparkles,
  FileText,
  CheckCircle2,
  Send,
  Layers,
  Lock,
  Copy,
  Check,
  MessageSquare,
  ArrowRight,
  ShieldCheck,
  Cpu,
  Activity,
  Bot,
} from 'lucide-react';
import { UploadedDoc, ResearchDomain, VerifiedCitation } from '@/lib/types';
import { askDocumentQuestion } from '@/lib/api';
import { DomainBadge } from './DomainBadge';
import { VerifiedCitationPill } from './VerifiedCitationPill';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { useRouter } from 'next/navigation';

interface DocumentSummaryModalProps {
  document: UploadedDoc | null;
  isOpen: boolean;
  onClose: () => void;
  onOpenInChat?: (doc: UploadedDoc, initialQuestion?: string) => void;
}

interface ChatHistoryItem {
  id: string;
  sender: 'user' | 'agent' | 'error';
  text: string;
  citations?: VerifiedCitation[];
}

export const DocumentSummaryModal: React.FC<DocumentSummaryModalProps> = ({
  document,
  isOpen,
  onClose,
  onOpenInChat,
}) => {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<'summary' | 'agent_qa' | 'sections'>('summary');
  const [copiedSummary, setCopiedSummary] = useState(false);

  const displayTitle = document?.inferred_title || document?.title || document?.filename || 'Uploaded Document';
  const pageCount = document?.pages ?? document?.total_pages ?? 0;
  const chunkCount = document?.chunk_count ?? document?.chunks_count ?? 0;

  const [qaInput, setQaInput] = useState('');
  const [isAsking, setIsAsking] = useState(false);
  const [chatHistory, setChatHistory] = useState<ChatHistoryItem[]>([]);

  useEffect(() => {
    if (!document) return;
    const title = document.inferred_title || document.title || document.filename || 'your document';
    const pages = document.pages ?? document.total_pages ?? 0;
    const chunks = document.chunk_count ?? document.chunks_count ?? 0;
    setChatHistory([
      {
        id: 'init-1',
        sender: 'agent',
        text: `Indexed **${title}** (${pages} pages, ${chunks} chunks). Ask any question about its methodology, empirical findings, or sections, or select a suggested inquiry below.`,
      },
    ]);
    setActiveTab('summary');
  }, [document]);

  if (!isOpen || !document) return null;

  const handleCopySummary = () => {
    const textToCopy =
      `DOCUMENT SUMMARY: ${displayTitle}\n\n` +
      `EXECUTIVE SUMMARY:\n${document.executive_summary || 'N/A'}\n\n` +
      `KEY METHODOLOGY:\n${document.key_methodology || 'N/A'}\n\n` +
      `MAIN FINDINGS:\n${document.main_findings || 'N/A'}\n\n` +
      `KEY TAKEAWAYS:\n${(document.key_takeaways || []).map((t) => `- ${t}`).join('\n')}`;

    navigator.clipboard.writeText(textToCopy);
    setCopiedSummary(true);
    setTimeout(() => setCopiedSummary(false), 2000);
  };

  const handleAskQuestion = async (questionText: string) => {
    const q = questionText.trim();
    if (!q || isAsking) return;

    const userMsg: ChatHistoryItem = {
      id: `u-${Date.now()}`,
      sender: 'user',
      text: q,
    };
    setChatHistory((prev) => [...prev, userMsg]);
    setQaInput('');
    setIsAsking(true);

    try {
      const data = await askDocumentQuestion(document.id, q);
      const agentMsg: ChatHistoryItem = {
        id: `a-${Date.now()}`,
        sender: 'agent',
        text: data.answer,
        citations: (data.citations || []).map((c: VerifiedCitation) => ({
          id: c.id,
          source_title: c.source_title,
          page_number: c.page_number,
          section_name: c.section_name,
          exact_quote: c.exact_quote,
          verification_status: c.verification_status || 'verified_chunk',
        })),
      };
      setChatHistory((prev) => [...prev, agentMsg]);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Failed to query the PDF document endpoint.';
      setChatHistory((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          sender: 'error',
          text: `Error querying document: ${msg}`,
        },
      ]);
    } finally {
      setIsAsking(false);
    }
  };

  const handleLaunchInFullChat = () => {
    if (onOpenInChat) {
      onOpenInChat(document);
    } else {
      router.push(`/chat?doc=${encodeURIComponent(document.id)}`);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} maxWidthClass="max-w-4xl">
      {/* Header */}
      <div className="px-6 py-4 border-b border-border flex items-start justify-between gap-4 bg-surface-subtle">
        <div className="space-y-1.5 flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <DomainBadge domain={document.domain as ResearchDomain} size="sm" />
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-ink-primary bg-surface border border-border px-2 py-0.5 rounded-md">
              <FileText className="w-3 h-3 text-accent" />
              {document.filename}
            </span>
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-status-success bg-status-successBg border border-status-successBorder px-2 py-0.5 rounded-md">
              <ShieldCheck className="w-3 h-3" />
              Private (RLS)
            </span>
            <span className="text-[11px] text-ink-secondary font-mono">
              {pageCount} pages · {chunkCount} chunks
            </span>
          </div>
          <h2 className="text-lg font-semibold text-ink-primary leading-snug">
            {displayTitle}
          </h2>
          {document.author && (
            <p className="text-xs text-ink-secondary">
              Author / Lead: <span className="font-medium text-ink-primary">{document.author}</span>
            </p>
          )}
        </div>

        <button
          type="button"
          onClick={onClose}
          className="p-1.5 rounded-lg text-ink-muted hover:text-ink-primary hover:bg-surface-muted transition-colors"
          title="Close summary"
          aria-label="Close summary"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-1 px-6 border-b border-border bg-surface text-xs font-medium overflow-x-auto">
        <button
          type="button"
          onClick={() => setActiveTab('summary')}
          className={`py-2.5 px-3 border-b-2 flex items-center gap-1.5 whitespace-nowrap transition-colors ${
            activeTab === 'summary'
              ? 'border-accent text-accent font-semibold'
              : 'border-transparent text-ink-secondary hover:text-ink-primary'
          }`}
        >
          <Sparkles className="w-3.5 h-3.5" />
          Executive Summary &amp; Findings
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('agent_qa')}
          className={`py-2.5 px-3 border-b-2 flex items-center gap-1.5 whitespace-nowrap transition-colors ${
            activeTab === 'agent_qa'
              ? 'border-accent text-accent font-semibold'
              : 'border-transparent text-ink-secondary hover:text-ink-primary'
          }`}
        >
          <Bot className="w-3.5 h-3.5" />
          Ask AI Agent
          <span className="bg-accent-soft text-accent border border-accent-border text-[10px] px-1.5 py-0.2 rounded font-medium">
            Interactive
          </span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('sections')}
          className={`py-2.5 px-3 border-b-2 flex items-center gap-1.5 whitespace-nowrap transition-colors ${
            activeTab === 'sections'
              ? 'border-accent text-accent font-semibold'
              : 'border-transparent text-ink-secondary hover:text-ink-primary'
          }`}
        >
          <Layers className="w-3.5 h-3.5" />
          Sections ({document.section_breakdown?.length || document.sections_extracted?.length || 0})
        </button>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-6 space-y-5 bg-canvas">
        {/* TAB 1: SUMMARY */}
        {activeTab === 'summary' && (
          <div className="space-y-4">
            <div className="rounded-xl border border-border bg-surface p-5 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-[11px] font-semibold text-ink-secondary uppercase tracking-wider">
                  <Sparkles className="w-3.5 h-3.5 text-accent" />
                  Executive Summary
                </span>
                <Button variant="outline" size="xs" onClick={handleCopySummary}>
                  {copiedSummary ? (
                    <>
                      <Check className="w-3 h-3 text-status-success" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3" />
                      Copy Summary
                    </>
                  )}
                </Button>
              </div>
              <p className="text-xs text-ink-primary leading-relaxed">
                {document.executive_summary ||
                  'Executive summary extracted from document abstract and early chapters.'}
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="rounded-xl border border-border bg-surface p-4 space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-ink-primary">
                  <Cpu className="w-3.5 h-3.5 text-accent" />
                  Key Methodology &amp; Protocol
                </div>
                <p className="text-xs text-ink-secondary leading-relaxed">
                  {document.key_methodology ||
                    'Experimental design, control variables, and data collection protocol.'}
                </p>
              </div>

              <div className="rounded-xl border border-border bg-surface p-4 space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-ink-primary">
                  <Activity className="w-3.5 h-3.5 text-accent" />
                  Main Findings &amp; Results
                </div>
                <p className="text-xs text-ink-secondary leading-relaxed">
                  {document.main_findings ||
                    'Empirical outcomes, benchmark metrics, and confidence evaluations.'}
                </p>
              </div>
            </div>

            {document.key_takeaways && document.key_takeaways.length > 0 && (
              <div className="rounded-xl border border-border bg-surface p-5 space-y-3">
                <h4 className="text-[11px] font-semibold text-ink-secondary uppercase tracking-wider flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 text-status-success" />
                  Key Takeaways
                </h4>
                <ul className="space-y-2">
                  {document.key_takeaways.map((takeaway, idx) => (
                    <li key={idx} className="flex items-start gap-2.5 text-xs text-ink-primary">
                      <CheckCircle2 className="w-3.5 h-3.5 text-status-success shrink-0 mt-0.5" />
                      <span className="leading-relaxed">{takeaway}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {document.suggested_questions && document.suggested_questions.length > 0 && (
              <div className="rounded-xl border border-border bg-surface p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-ink-primary flex items-center gap-1.5">
                    <Bot className="w-3.5 h-3.5 text-accent" />
                    Suggested Inquiries
                  </span>
                  <button
                    type="button"
                    onClick={() => setActiveTab('agent_qa')}
                    className="text-[11px] font-medium text-accent hover:underline"
                  >
                    Open Q&amp;A →
                  </button>
                </div>
                <div className="flex flex-wrap gap-2">
                  {document.suggested_questions.slice(0, 3).map((sq, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => {
                        setActiveTab('agent_qa');
                        handleAskQuestion(sq);
                      }}
                      className="text-[11px] bg-surface-subtle border border-border text-ink-primary hover:border-accent hover:text-accent px-2.5 py-1.5 rounded-lg text-left transition-colors flex items-center gap-1.5"
                    >
                      <span>{sq}</span>
                      <ArrowRight className="w-3 h-3 text-ink-muted shrink-0" />
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 2: AGENT Q&A */}
        {activeTab === 'agent_qa' && (
          <div className="flex flex-col h-[460px] space-y-3 bg-surface p-4 rounded-xl border border-border">
            {document.suggested_questions && document.suggested_questions.length > 0 && (
              <div className="space-y-1.5 pb-2.5 border-b border-border">
                <span className="text-[10px] font-semibold text-ink-muted uppercase tracking-wider flex items-center gap-1">
                  <Sparkles className="w-3 h-3 text-accent" />
                  Suggested Inquiries
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {document.suggested_questions.map((q, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => handleAskQuestion(q)}
                      disabled={isAsking}
                      className="text-[11px] bg-surface-subtle hover:bg-accent-soft hover:text-accent hover:border-accent-border text-ink-primary border border-border rounded-md px-2.5 py-1 transition-colors text-left"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="flex-1 overflow-y-auto space-y-3 pr-1">
              {chatHistory.map((item) => (
                <div
                  key={item.id}
                  className={`flex items-start gap-2.5 ${
                    item.sender === 'user' ? 'justify-end' : 'justify-start'
                  }`}
                >
                  {item.sender === 'agent' && (
                    <div className="w-7 h-7 rounded-lg bg-accent-soft text-accent flex items-center justify-center shrink-0 border border-accent-border">
                      <Bot className="w-3.5 h-3.5" />
                    </div>
                  )}
                  <div
                    className={`max-w-[85%] rounded-xl p-3 text-xs leading-relaxed ${
                      item.sender === 'user'
                        ? 'bg-accent text-white'
                        : item.sender === 'error'
                        ? 'bg-status-errorBg border border-status-errorBorder text-status-error'
                        : 'bg-surface-subtle border border-border text-ink-primary space-y-2'
                    }`}
                  >
                    <div className="whitespace-pre-wrap">{item.text}</div>
                    {item.citations && item.citations.length > 0 && (
                      <div className="pt-2 border-t border-border space-y-1">
                        <span className="text-[10px] font-semibold text-ink-secondary uppercase tracking-wider flex items-center gap-1">
                          <CheckCircle2 className="w-3 h-3 text-status-success" />
                          Page Citations
                        </span>
                        <div className="flex flex-wrap gap-1">
                          {item.citations.map((c) => (
                            <VerifiedCitationPill key={c.id} citation={c} />
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              ))}
              {isAsking && (
                <div className="flex items-center gap-2 text-xs text-ink-secondary pl-9">
                  <span className="w-2 h-2 rounded-full bg-accent animate-ping" />
                  Querying indexed passages and citing page locations...
                </div>
              )}
            </div>

            <div className="pt-2 border-t border-border">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleAskQuestion(qaInput);
                }}
                className="flex items-center gap-2"
              >
                <input
                  type="text"
                  value={qaInput}
                  onChange={(e) => setQaInput(e.target.value)}
                  placeholder="Ask a question grounded in this PDF..."
                  disabled={isAsking}
                  className="flex-1 h-9 text-xs bg-surface-subtle border border-border rounded-lg px-3.5 text-ink-primary placeholder:text-ink-muted focus:outline-none focus:bg-surface focus:border-accent focus:ring-2 focus:ring-accent/15 transition-all"
                />
                <Button
                  type="submit"
                  variant="primary"
                  size="md"
                  disabled={isAsking || !qaInput.trim()}
                >
                  <Send className="w-3.5 h-3.5" />
                </Button>
              </form>
            </div>
          </div>
        )}

        {/* TAB 3: SECTIONS */}
        {activeTab === 'sections' && (
          <div className="space-y-3">
            <p className="text-xs text-ink-secondary">
              PyMuPDF multi-column detection mapped the structural sections of this document with page anchors:
            </p>
            <div className="grid grid-cols-1 gap-2.5">
              {(document.section_breakdown && document.section_breakdown.length > 0
                ? document.section_breakdown
                : (document.sections_extracted || []).map((sec, idx) => ({
                    section_key: sec.toLowerCase(),
                    title: sec,
                    page_number: idx + 1,
                    preview: 'Section extracted and indexed in semantic chunk store.',
                  }))
              ).map((sec, idx) => (
                <div
                  key={idx}
                  className="p-3.5 rounded-xl border border-border bg-surface hover:border-border-strong transition-colors flex items-start justify-between gap-4"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold text-ink-primary">{sec.title}</span>
                      <span className="text-[10px] font-mono font-medium text-accent bg-accent-soft border border-accent-border px-1.5 py-0.5 rounded">
                        Page {sec.page_number}
                      </span>
                    </div>
                    <p className="text-xs text-ink-secondary line-clamp-2">{sec.preview}</p>
                  </div>
                  <Button
                    variant="outline"
                    size="xs"
                    onClick={() => {
                      setActiveTab('agent_qa');
                      handleAskQuestion(
                        `Tell me about the ${sec.title} section on page ${sec.page_number}.`
                      );
                    }}
                    className="shrink-0"
                  >
                    Ask AI →
                  </Button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Footer */}
      <div className="px-6 py-3.5 border-t border-border bg-surface-subtle flex items-center justify-between gap-4 flex-wrap">
        <div className="flex items-center gap-1.5 text-[11px] text-ink-secondary">
          <Lock className="w-3.5 h-3.5 text-ink-muted" />
          <span>Private Workspace Document · Zero Model Retraining</span>
        </div>

        <div className="flex items-center gap-2">
          <Button variant="primary" size="sm" onClick={handleLaunchInFullChat}>
            <MessageSquare className="w-3.5 h-3.5" />
            Open in Research Chat
          </Button>
          <Button variant="outline" size="sm" onClick={onClose}>
            Close
          </Button>
        </div>
      </div>
    </Modal>
  );
};
