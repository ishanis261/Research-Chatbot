import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import nextConfig from './next.config.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// 1. Verify next.config.mjs external images restriction (no wildcard '**')
const remotePatterns = nextConfig.images?.remotePatterns ?? [];
assert.equal(Array.isArray(remotePatterns), true);
for (const pat of remotePatterns) {
  assert.notEqual(pat.hostname, '**', 'Wildcard image hostname ** must be removed');
  assert.notEqual(pat.hostname, '*', 'Wildcard image hostname * must be removed');
}
assert.equal(nextConfig.poweredByHeader, false, 'X-Powered-By header should be disabled');

// 2. Verify required security headers in next.config.mjs
assert.equal(typeof nextConfig.headers, 'function', 'nextConfig.headers() must exist');
const headerRules = await nextConfig.headers();
const rootRule = headerRules.find((r) => r.source === '/:path*');
assert.ok(rootRule, 'Expected /:path* global security header rule');
const headerMap = Object.fromEntries(
  rootRule.headers.map((h) => [h.key.toLowerCase(), h.value])
);
assert.equal(headerMap['x-content-type-options'], 'nosniff');
assert.equal(headerMap['x-frame-options'], 'DENY');
assert.ok(headerMap['referrer-policy'], 'Expected Referrer-Policy header');
assert.ok(headerMap['permissions-policy'], 'Expected Permissions-Policy header');
assert.ok(
  headerMap['content-security-policy']?.includes("object-src 'none'"),
  'Expected Content-Security-Policy with object-src none'
);
assert.ok(
  headerMap['content-security-policy']?.includes("frame-ancestors 'none'"),
  'Expected Content-Security-Policy with frame-ancestors none'
);

// 3. Load and verify url-safety.ts runtime behavior
const urlSafetySrc = fs.readFileSync(
  path.join(__dirname, 'src', 'lib', 'url-safety.ts'),
  'utf8'
);
const ts = await import('./node_modules/typescript/lib/typescript.js');
const transpiled = ts.default.transpileModule(urlSafetySrc, {
  compilerOptions: { module: ts.default.ModuleKind.ESNext, target: ts.default.ScriptTarget.ES2022 },
}).outputText;
const modUrl = `data:text/javascript;base64,${Buffer.from(transpiled).toString('base64')}`;
const urlMod = await import(modUrl);

// Safe URLs accepted
assert.equal(
  urlMod.sanitizeExternalUrl('https://arxiv.org/pdf/1706.03762.pdf'),
  'https://arxiv.org/pdf/1706.03762.pdf'
);
assert.equal(
  urlMod.sanitizeExternalUrl('http://example.org/paper.pdf', { allowHttp: true }),
  'http://example.org/paper.pdf'
);
assert.equal(urlMod.buildSafeDoiUrl('10.1038/nature14539'), 'https://doi.org/10.1038/nature14539');
assert.equal(
  urlMod.buildSafeDoiUrl('http://doi.org/10.1038/nature14539'),
  'https://doi.org/10.1038/nature14539'
);
assert.equal(urlMod.buildSafeArxivUrl('1706.03762v5'), 'https://arxiv.org/abs/1706.03762v5');
assert.equal(urlMod.buildSafePubmedUrl('33378609'), 'https://pubmed.ncbi.nlm.nih.gov/33378609/');

// Unsafe schemes and traversal rejected
for (const bad of [
  'javascript:alert(1)',
  'JAVASCRIPT:alert(document.cookie)',
  'data:text/html,<script>alert(1)</script>',
  'vbscript:msgbox(1)',
  'file:///etc/passwd',
  '//evil.example.com/payload',
]) {
  assert.equal(urlMod.sanitizeExternalUrl(bad, { allowRelative: true }), null, `Should reject ${bad}`);
  assert.equal(urlMod.buildSafeDoiUrl(bad), null, `DOI check should reject ${bad}`);
}
assert.equal(urlMod.buildSafeArxivUrl('../../etc/passwd'), null);
assert.equal(urlMod.buildSafePubmedUrl('1234/../../evil'), null);

console.log('ALL PHASE 1 FRONTEND SECURITY CHECKS PASSED!');
