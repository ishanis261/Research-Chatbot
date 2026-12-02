import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ts = await import('./node_modules/typescript/lib/typescript.js');

function transpileTs(relPath) {
  const full = path.join(__dirname, relPath);
  const src = fs.readFileSync(full, 'utf8');
  return ts.default.transpileModule(src, {
    compilerOptions: {
      module: ts.default.ModuleKind.ESNext,
      target: ts.default.ScriptTarget.ES2022,
    },
  }).outputText;
}

// Provide minimal browser-like window + localStorage harness to test real logic
const store = new Map();
const events = [];
globalThis.window = {
  localStorage: {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  },
  dispatchEvent: (ev) => events.push(ev.type),
  addEventListener: () => {},
  removeEventListener: () => {},
};
globalThis.Event = class MockEvent {
  constructor(type) {
    this.type = type;
  }
};

// Inspect pure greeting / storage behavior using mock-data + user-profile logic
const profileSrc = fs.readFileSync(path.join(__dirname, 'src', 'lib', 'user-profile.ts'), 'utf8');
const mockSrc = fs.readFileSync(path.join(__dirname, 'src', 'lib', 'mock-data.ts'), 'utf8');

// Inline CURRENT_USER export from mock-data without importing React
const mockJs = ts.default.transpileModule(
  mockSrc.replace(/import\s+.*?;[\r\n]*/g, ''),
  { compilerOptions: { module: ts.default.ModuleKind.ESNext, target: ts.default.ScriptTarget.ES2022 } }
).outputText;
const mockUrl = `data:text/javascript;base64,${Buffer.from(mockJs).toString('base64')}`;

const cleanProfileTs = profileSrc
  .replace("import { useEffect, useState } from 'react';", 'const useEffect = () => {}; const useState = (v) => [v, () => {}];')
  .replace("import { CURRENT_USER } from './mock-data';", `import { CURRENT_USER } from '${mockUrl}';`)
  .replace("import { ResearchDomain, UserProfile } from './types';", '');

const profileJs = ts.default.transpileModule(cleanProfileTs, {
  compilerOptions: { module: ts.default.ModuleKind.ESNext, target: ts.default.ScriptTarget.ES2022 },
}).outputText;
const profileUrl = `data:text/javascript;base64,${Buffer.from(profileJs).toString('base64')}`;
const mod = await import(profileUrl);

// 1. Default profile loads CURRENT_USER fallback
const initial = mod.loadUserProfile();
assert.equal(initial.full_name, 'Dr. Ishan Sharma');
assert.equal(mod.formatWelcomeGreeting(initial.full_name), 'Welcome back, Dr. Ishan Sharma');

// 2. Saving a custom name updates storage and dispatches immediate sync event
const updated = mod.saveUserProfile({
  full_name: '  Dr. Maya Lin  ',
  institution: 'MIT CSAIL',
  primary_domain: 'biotechnology',
});
assert.equal(updated.full_name, 'Dr. Maya Lin');
assert.ok(events.includes(mod.PROFILE_SYNC_EVENT), 'Should dispatch profile sync event on save');

// 3. Reloading profile after simulated navigation/refresh returns saved values
const reloaded = mod.loadUserProfile();
assert.equal(reloaded.full_name, 'Dr. Maya Lin');
assert.equal(reloaded.institution, 'MIT CSAIL');
assert.equal(reloaded.primary_domain, 'biotechnology');
assert.equal(mod.formatWelcomeGreeting(reloaded.full_name), 'Welcome back, Dr. Maya Lin');
assert.equal(mod.getUserInitials(reloaded.full_name), 'DM');

// 4. Empty name is persisted and handled gracefully with default greeting
mod.saveUserProfile({ full_name: '   ' });
const emptySaved = mod.loadUserProfile();
assert.equal(emptySaved.full_name, '');
assert.equal(mod.formatWelcomeGreeting(emptySaved.full_name), 'Welcome back, Researcher');
assert.equal(mod.getUserInitials(emptySaved.full_name), 'R');

console.log('ALL PROFILE PERSISTENCE & GREETING TESTS PASSED!');
