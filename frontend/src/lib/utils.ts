import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { Paper } from './types';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function sanitizeExternalUrl(
  rawUrl: string | null | undefined,
  options: { allowRelative?: boolean } = {}
): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  if (options.allowRelative && trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return trimmed;
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    return null;
  }
  return null;
}

export function formatNumber(num: number | null | undefined): string {
  if (num === null || num === undefined) return 'Not reported';
  if (num >= 1_000_000) return (num / 1_000_000).toFixed(1) + 'M';
  if (num >= 1_000) return (num / 1_000).toFixed(1) + 'k';
  return num.toString();
}

export function generateBibTeX(paper: Paper): string {
  const firstAuthor = paper.authors[0]?.name.split(' ').pop()?.toLowerCase() || 'researcher';
  const year = paper.publication_year || 'nodate';
  const citeKey = `${firstAuthor}${year}${paper.title.slice(0, 4).toLowerCase().replace(/[^a-z]/g, '')}`;
  const authorsStr = paper.authors.length > 0 ? paper.authors.map(a => a.name).join(' and ') : 'Anonymous';

  return `@article{${citeKey},
  title = {${paper.title}},
  author = {${authorsStr}},
  year = {${year}},
  journal = {${paper.journal_or_conference || 'Scholarly Repository'}},
  doi = {${paper.doi || 'N/A'}}
}`;
}
