import { Paper } from './types';

export type CitationFormat = 'bibtex' | 'ris' | 'apa' | 'ieee';

function paperAuthors(paper: Paper): string[] {
  return (paper.authors || [])
    .map((author) => author.name.trim())
    .filter(Boolean);
}

function venue(paper: Paper): string | undefined {
  return paper.journal_or_conference?.trim() || paper.publisher?.trim() || undefined;
}

function normalizedDoi(doi?: string | null): string | undefined {
  if (!doi?.trim()) return undefined;
  return doi.trim().replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '');
}

function doiUrl(doi?: string | null): string | undefined {
  const normalized = normalizedDoi(doi);
  return normalized ? `https://doi.org/${normalized}` : undefined;
}

function escapeBibTeX(value: string): string {
  const replacements: Record<string, string> = {
    '\\': '\\textbackslash{}',
    '&': '\\&',
    '%': '\\%',
    '$': '\\$',
    '#': '\\#',
    '_': '\\_',
    '{': '\\{',
    '}': '\\}',
  };
  return value.replace(/[\\&%$#_{}]/g, (character) => replacements[character]);
}

function authorParts(name: string): { family: string; given: string } {
  const commaIndex = name.indexOf(',');
  if (commaIndex >= 0) {
    return {
      family: name.slice(0, commaIndex).trim(),
      given: name.slice(commaIndex + 1).trim(),
    };
  }
  const parts = name.trim().split(/\s+/);
  return {
    family: parts.pop() || name,
    given: parts.join(' '),
  };
}

function initials(given: string): string {
  return given
    .split(/[\s-]+/)
    .filter(Boolean)
    .map((part) => `${part[0].toUpperCase()}.`)
    .join(' ');
}

function formatApaAuthors(authors: string[]): string {
  if (authors.length === 0) return 'Anonymous';
  const formatted = authors.map((name) => {
    const parts = authorParts(name);
    const givenInitials = initials(parts.given);
    return givenInitials ? `${parts.family}, ${givenInitials}` : parts.family;
  });
  if (formatted.length === 1) return formatted[0];
  return `${formatted.slice(0, -1).join(', ')}, & ${formatted[formatted.length - 1]}`;
}

function formatIeeeAuthors(authors: string[]): string {
  if (authors.length === 0) return 'Anonymous';
  const formatted = authors.map((name) => {
    const parts = authorParts(name);
    const givenInitials = initials(parts.given);
    return `${givenInitials ? `${givenInitials} ` : ''}${parts.family}`;
  });
  if (formatted.length === 1) return formatted[0];
  return `${formatted.slice(0, -1).join(', ')}, and ${formatted[formatted.length - 1]}`;
}

export function formatBibTeX(paper: Paper): string {
  const authors = paperAuthors(paper);
  const year = paper.publication_year;
  const firstAuthor = authorParts(authors[0] || 'researcher').family
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '') || 'researcher';
  const titleToken = paper.title.toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 12);
  const citeKey = `${firstAuthor}${year || 'nodate'}${titleToken || 'paper'}`;
  const fields: Array<[string, string | undefined]> = [
    ['title', paper.title],
    ['author', authors.length ? authors.join(' and ') : 'Anonymous'],
    ['year', year ? String(year) : undefined],
    ['journal', venue(paper)],
    ['doi', normalizedDoi(paper.doi)],
    ['url', paper.url?.trim() || doiUrl(paper.doi)],
  ];
  const entries = fields
    .filter((entry): entry is [string, string] => Boolean(entry[1]))
    .map(([key, value]) => `  ${key} = {${escapeBibTeX(value)}}`);
  return `@article{${citeKey},\n${entries.join(',\n')}\n}`;
}

export function formatRis(paper: Paper): string {
  const authors = paperAuthors(paper);
  const fields = [
    'TY  - JOUR',
    `TI  - ${paper.title}`,
    ...(authors.length ? authors.map((author) => `AU  - ${author}`) : ['AU  - Anonymous']),
    ...(paper.publication_year ? [`PY  - ${paper.publication_year}`] : []),
    ...(venue(paper) ? [`JO  - ${venue(paper)}`] : []),
    ...(normalizedDoi(paper.doi) ? [`DO  - ${normalizedDoi(paper.doi)}`] : []),
    ...(paper.url?.trim() || doiUrl(paper.doi)
      ? [`UR  - ${paper.url?.trim() || doiUrl(paper.doi)}`]
      : []),
    'ER  -',
  ];
  return fields.join('\n');
}

export function formatApa(paper: Paper): string {
  const year = paper.publication_year ? String(paper.publication_year) : 'n.d.';
  const publication = venue(paper);
  const url = doiUrl(paper.doi) || paper.url?.trim();
  return [
    `${formatApaAuthors(paperAuthors(paper))} (${year}). ${paper.title}.`,
    publication ? `${publication}.` : '',
    url || '',
  ]
    .filter(Boolean)
    .join(' ');
}

export function formatIeee(paper: Paper): string {
  const year = paper.publication_year ? `, ${paper.publication_year}` : '';
  const publication = venue(paper);
  const doi = normalizedDoi(paper.doi);
  const url = paper.url?.trim();
  const publicationLine = publication
    ? `${publication}${year}.`
    : year
      ? `${year.slice(2)}.`
      : '';
  return [
    `${formatIeeeAuthors(paperAuthors(paper))}, "${paper.title},"`,
    publicationLine,
    doi ? `doi: ${doi}.` : '',
    !doi && url ? url : '',
  ]
    .filter(Boolean)
    .join(' ');
}

export function formatCitation(paper: Paper, format: CitationFormat): string {
  switch (format) {
    case 'bibtex':
      return formatBibTeX(paper);
    case 'ris':
      return formatRis(paper);
    case 'apa':
      return formatApa(paper);
    case 'ieee':
      return formatIeee(paper);
  }
}
