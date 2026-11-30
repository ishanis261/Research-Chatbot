export interface SafeUrlOptions {
  allowRelative?: boolean;
  allowHttp?: boolean;
}

const CONTROL_CHARS_RE = /[\u0000-\u001F\u007F]/g;
const DOI_FORMAT_RE = /^10\.\d{4,9}\/[^\s<>"'`]+$/i;
const ARXIV_ID_RE = /^(?:\d{4}\.\d{4,5}|[a-z-]+(?:\.[A-Z]{2})?\/\d{7})(?:v\d+)?$/;
const PUBMED_ID_RE = /^\d{1,12}$/;

/**
 * Validates and normalizes an external (or explicitly allowed relative) URL.
 * Rejects javascript:, data:, vbscript:, file:, protocol-relative //, and malformed URLs.
 */
export function sanitizeExternalUrl(
  rawUrl: string | null | undefined,
  options: SafeUrlOptions = {}
): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;

  const { allowRelative = false, allowHttp = true } = options;
  const cleaned = rawUrl.replace(CONTROL_CHARS_RE, '').trim();
  if (!cleaned) return null;

  if (cleaned.startsWith('/')) {
    if (!allowRelative || cleaned.startsWith('//') || cleaned.startsWith('/\\')) {
      return null;
    }
    return cleaned;
  }

  try {
    const parsed = new URL(cleaned);
    const protocol = parsed.protocol.toLowerCase();
    if (protocol === 'https:') {
      return parsed.toString();
    }
    if (protocol === 'http:' && allowHttp) {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Normalizes and validates a DOI string or doi.org URL into a canonical HTTPS link.
 */
export function buildSafeDoiUrl(rawDoi: string | null | undefined): string | null {
  if (!rawDoi || typeof rawDoi !== 'string') return null;
  let cleaned = rawDoi.replace(CONTROL_CHARS_RE, '').trim();
  if (!cleaned) return null;

  cleaned = cleaned
    .replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '')
    .replace(/^doi:\s*/i, '')
    .trim();

  if (!DOI_FORMAT_RE.test(cleaned)) {
    return null;
  }

  return sanitizeExternalUrl(`https://doi.org/${cleaned}`, { allowHttp: false });
}

/**
 * Validates an arXiv identifier and constructs a canonical HTTPS abstract link.
 */
export function buildSafeArxivUrl(rawArxivId: string | null | undefined): string | null {
  if (!rawArxivId || typeof rawArxivId !== 'string') return null;
  const cleaned = rawArxivId
    .replace(CONTROL_CHARS_RE, '')
    .trim()
    .replace(/^arxiv:\s*/i, '');

  if (!ARXIV_ID_RE.test(cleaned)) {
    return null;
  }

  return sanitizeExternalUrl(`https://arxiv.org/abs/${cleaned}`, { allowHttp: false });
}

/**
 * Validates a numeric PubMed ID (PMID) and constructs a canonical HTTPS PubMed link.
 */
export function buildSafePubmedUrl(rawPmid: string | null | undefined): string | null {
  if (!rawPmid || typeof rawPmid !== 'string') return null;
  const cleaned = rawPmid.replace(CONTROL_CHARS_RE, '').trim();
  if (!PUBMED_ID_RE.test(cleaned)) {
    return null;
  }
  return sanitizeExternalUrl(`https://pubmed.ncbi.nlm.nih.gov/${cleaned}/`, { allowHttp: false });
}
