'use client';

import React, { useState } from 'react';
import { Check, Copy, ExternalLink } from 'lucide-react';
import { sanitizeExternalUrl } from '@/lib/url-safety';

interface MarkdownRendererProps {
  content: string;
  invert?: boolean;
}

function getSafeHref(url: string): string | null {
  return sanitizeExternalUrl(url, { allowRelative: true, allowHttp: true });
}

function renderInline(text: string, invert = false): React.ReactNode[] {
  // Match markdown links, bold, inline code, italic, or bare https URLs
  const pattern =
    /(\[[^\]]+\]\([^)]+\)|\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*|https?:\/\/[^\s)<>]+)/g;
  const parts = text.split(pattern);

  return parts.map((part, idx) => {
    if (!part) return null;

    const linkMatch = part.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
    if (linkMatch) {
      const [, label, href] = linkMatch;
      const safeHref = getSafeHref(href);
      if (safeHref) {
        return (
          <a
            key={idx}
            href={safeHref}
            target={safeHref.startsWith('/') ? undefined : '_blank'}
            rel={safeHref.startsWith('/') ? undefined : 'noopener noreferrer'}
            className={`inline-flex items-center gap-0.5 underline underline-offset-2 font-medium ${
              invert
                ? 'text-white hover:text-indigo-100'
                : 'text-accent hover:text-accent-hover'
            }`}
          >
            <span>{label}</span>
            {!safeHref.startsWith('/') && <ExternalLink className="w-2.5 h-2.5 inline" />}
          </a>
        );
      }
      return <React.Fragment key={idx}>{label}</React.Fragment>;
    }

    const safeBareHref = /^https?:\/\/[^\s)<>]+$/.test(part) ? getSafeHref(part) : null;
    if (safeBareHref) {
      return (
        <a
          key={idx}
          href={safeBareHref}
          target="_blank"
          rel="noopener noreferrer"
          className={`underline underline-offset-2 break-all ${
            invert
              ? 'text-white hover:text-indigo-100'
              : 'text-accent hover:text-accent-hover'
          }`}
        >
          {part}
        </a>
      );
    }

    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold">
          {part.slice(2, -2)}
        </strong>
      );
    }

    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code
          key={idx}
          className={`px-1 py-0.5 rounded font-mono text-[11px] ${
            invert
              ? 'bg-white/15 text-white'
              : 'bg-surface-muted border border-border text-ink-primary'
          }`}
        >
          {part.slice(1, -1)}
        </code>
      );
    }

    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      return (
        <em key={idx} className="italic">
          {part.slice(1, -1)}
        </em>
      );
    }

    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

function CodeBlock({ code, lang }: { code: string; lang: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    navigator.clipboard.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="my-2 rounded-lg border border-border bg-[#111827] text-gray-100 overflow-hidden">
      <div className="flex items-center justify-between px-3 py-1.5 bg-[#1F2937] border-b border-gray-700 text-[10px]">
        <span className="font-mono uppercase tracking-wider text-gray-300">
          {lang || 'code'}
        </span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1 text-gray-300 hover:text-white transition-colors"
        >
          {copied ? (
            <>
              <Check className="w-3 h-3 text-emerald-400" />
              <span>Copied</span>
            </>
          ) : (
            <>
              <Copy className="w-3 h-3" />
              <span>Copy</span>
            </>
          )}
        </button>
      </div>
      <pre className="p-3 overflow-x-auto text-[11px] font-mono leading-relaxed">
        <code>{code}</code>
      </pre>
    </div>
  );
}

function parseTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim());
}

function isTableDivider(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes('|')) return false;
  const cells = parseTableRow(trimmed);
  return cells.length > 0 && cells.every((c) => /^:?-{3,}:?$/.test(c));
}

export const MarkdownRenderer: React.FC<MarkdownRendererProps> = ({
  content,
  invert = false,
}) => {
  const lines = content.replace(/\r\n?/g, '\n').split('\n');
  const blocks: React.ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    // 1. Fenced Code Block
    if (trimmed.startsWith('```')) {
      const lang = trimmed.slice(3).trim();
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++; // skip closing ```
      blocks.push(<CodeBlock key={`code-${i}`} code={codeLines.join('\n')} lang={lang} />);
      continue;
    }

    // 2. Markdown Table
    if (
      trimmed.includes('|') &&
      i + 1 < lines.length &&
      isTableDivider(lines[i + 1])
    ) {
      const headers = parseTableRow(trimmed);
      i += 2; // skip header + divider
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().includes('|') && lines[i].trim() !== '') {
        rows.push(parseTableRow(lines[i]));
        i++;
      }
      blocks.push(
        <div
          key={`tbl-${i}`}
          className="my-2 overflow-x-auto rounded-lg border border-border bg-surface"
        >
          <table className="w-full text-left border-collapse text-[11px]">
            <thead>
              <tr className="bg-surface-subtle border-b border-border">
                {headers.map((h, hIdx) => (
                  <th
                    key={hIdx}
                    className="px-3 py-2 font-semibold text-ink-primary whitespace-nowrap"
                  >
                    {renderInline(h, false)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, rIdx) => (
                <tr
                  key={rIdx}
                  className="border-b border-border last:border-b-0 hover:bg-surface-subtle/60"
                >
                  {headers.map((_, cIdx) => (
                    <td key={cIdx} className="px-3 py-2 text-ink-secondary align-top">
                      {renderInline(row[cIdx] || '', false)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    // 3. Blank line
    if (!trimmed) {
      blocks.push(<div key={`sp-${i}`} className="h-1" />);
      i++;
      continue;
    }

    // 4. Headings (h1-h6)
    const headingMatch = trimmed.match(/^(#{1,6})\s+(.*)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const text = headingMatch[2];
      const sizeClass =
        level === 1
          ? 'text-sm font-bold pt-1.5'
          : level === 2
          ? 'text-[13px] font-semibold pt-1.5'
          : 'text-xs font-semibold pt-1';
      blocks.push(
        <div key={`h-${i}`} className={sizeClass}>
          {renderInline(text, invert)}
        </div>
      );
      i++;
      continue;
    }

    // 5. Horizontal Rule
    if (/^[-*_]{3,}$/.test(trimmed)) {
      blocks.push(<hr key={`hr-${i}`} className="border-border my-2" />);
      i++;
      continue;
    }

    // 6. Blockquote
    if (trimmed.startsWith('> ')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('> ')) {
        quoteLines.push(lines[i].trim().slice(2));
        i++;
      }
      blocks.push(
        <blockquote
          key={`bq-${i}`}
          className={`pl-3 border-l-2 py-1.5 px-2.5 rounded-r-md ${
            invert
              ? 'border-white/60 bg-white/10 text-white/90'
              : 'border-accent bg-surface-subtle text-ink-secondary'
          }`}
        >
          {quoteLines.map((ql, qIdx) => (
            <p key={qIdx}>{renderInline(ql, invert)}</p>
          ))}
        </blockquote>
      );
      continue;
    }

    // 7. Bullet List (preserves nested indentation)
    if (/^[-*+]\s+/.test(trimmed)) {
      const items: { indent: number; text: string }[] = [];
      while (i < lines.length && /^[-*+]\s+/.test(lines[i].trim())) {
        const leadingSpaces = lines[i].length - lines[i].trimStart().length;
        items.push({
          indent: Math.min(2, Math.floor(leadingSpaces / 2)),
          text: lines[i].trim().replace(/^[-*+]\s+/, ''),
        });
        i++;
      }
      blocks.push(
        <ul key={`ul-${i}`} className="space-y-1 pl-1">
          {items.map((item, idx) => (
            <li
              key={idx}
              style={item.indent > 0 ? { marginLeft: `${item.indent * 0.85}rem` } : undefined}
              className="flex items-start gap-2"
            >
              <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-current opacity-60 shrink-0" />
              <span className="flex-1 min-w-0">{renderInline(item.text, invert)}</span>
            </li>
          ))}
        </ul>
      );
      continue;
    }

    // 8. Numbered List (preserves nested indentation)
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: { indent: number; num: string; text: string }[] = [];
      while (i < lines.length) {
        const m = lines[i].trim().match(/^(\d+)\.\s+(.*)$/);
        if (!m) break;
        const leadingSpaces = lines[i].length - lines[i].trimStart().length;
        items.push({
          indent: Math.min(2, Math.floor(leadingSpaces / 2)),
          num: m[1],
          text: m[2],
        });
        i++;
      }
      blocks.push(
        <ol key={`ol-${i}`} className="space-y-1 pl-1">
          {items.map((item, idx) => (
            <li
              key={idx}
              style={item.indent > 0 ? { marginLeft: `${item.indent * 0.85}rem` } : undefined}
              className="flex items-start gap-2"
            >
              <span className="font-mono text-[11px] font-semibold opacity-75 shrink-0 min-w-[1.1rem]">
                {item.num}.
              </span>
              <span className="flex-1 min-w-0">{renderInline(item.text, invert)}</span>
            </li>
          ))}
        </ol>
      );
      continue;
    }

    // 9. Paragraph
    blocks.push(<p key={`p-${i}`}>{renderInline(line, invert)}</p>);
    i++;
  }

  return (
    <div
      className={`space-y-1.5 text-xs leading-relaxed break-words ${
        invert ? 'text-white' : 'text-ink-primary'
      }`}
    >
      {blocks}
    </div>
  );
};
