import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ts = await import('./node_modules/typescript/lib/typescript.js');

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

let serverProfile = {
  id: '11111111-1111-1111-1111-111111111111',
  full_name: 'Dr. Ishan Sharma',
  username: 'ishan_sharma',
  email: 'ishan@university.edu',
  institution: 'Stanford Bioengineering',
  primary_domain: 'computer_science_ai',
  role: 'Principal Investigator',
  academic_role: 'Principal Investigator',
  avatar_url: null,
  research_interests: ['LLMs', 'Genomics'],
  biography: '',
  preferences: { privateByDefault: true, enforceDoiChecks: true },
};

const apiMockJs = `
export async function fetchUserProfileApi() { return globalThis.__TEST_SERVER_PROFILE__; }
export async function updateUserProfileApi(updates) {
  globalThis.__TEST_SERVER_PROFILE__ = {
    ...globalThis.__TEST_SERVER_PROFILE__,
    ...updates,
    role: updates.academic_role || updates.role || globalThis.__TEST_SERVER_PROFILE__.role,
  };
  return globalThis.__TEST_SERVER_PROFILE__;
}
export async function uploadProfileAvatarApi() {
  globalThis.__TEST_SERVER_PROFILE__ = {
    ...globalThis.__TEST_SERVER_PROFILE__,
    avatar_url: 'https://example.supabase.co/storage/v1/object/public/profile-avatars/1/avatar.png',
  };
  return globalThis.__TEST_SERVER_PROFILE__;
}
`;
const supaMockJs = `
export function createClient() {
  return {
    auth: {
      getSession: async () => ({
        data: {
          session: {
            access_token: 'fake-token',
            user: { id: globalThis.__TEST_SERVER_PROFILE__.id, email: globalThis.__TEST_SERVER_PROFILE__.email, user_metadata: {} },
          },
        },
      }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
    },
  };
}
`;

globalThis.__TEST_SERVER_PROFILE__ = serverProfile;
const apiUrl = `data:text/javascript;base64,${Buffer.from(apiMockJs).toString('base64')}`;
const supaUrl = `data:text/javascript;base64,${Buffer.from(supaMockJs).toString('base64')}`;

const profileSrc = fs.readFileSync(path.join(__dirname, 'src', 'lib', 'user-profile.ts'), 'utf8');
const cleanProfileTs = profileSrc
  .replace("import { useCallback, useEffect, useState } from 'react';", 'const useCallback = (fn) => fn; const useEffect = () => {}; const useState = (v) => [v, () => {}];')
  .replace(/from '\.\/api';/, `from '${apiUrl}';`)
  .replace(/from '\.\/supabase\/client';/, `from '${supaUrl}';`)
  .replace("import { ResearchDomain, UserPreferences, UserProfile } from './types';", '');

const profileJs = ts.default.transpileModule(cleanProfileTs, {
  compilerOptions: { module: ts.default.ModuleKind.ESNext, target: ts.default.ScriptTarget.ES2022 },
}).outputText;
const mod = await import(`data:text/javascript;base64,${Buffer.from(profileJs).toString('base64')}`);

// 1. Syncs profile from backend & updates greeting
const synced = await mod.syncProfileFromBackend();
assert.equal(synced.full_name, 'Dr. Ishan Sharma');
assert.equal(mod.formatWelcomeGreeting(synced.full_name), 'Welcome back, Dr. Ishan Sharma');

// 2. Saving a custom profile persists via API, updates local cache & dispatches immediate sync event
const updated = await mod.saveUserProfile({
  full_name: '  Dr. Maya Lin  ',
  username: 'maya_lin',
  institution: 'MIT CSAIL',
  primary_domain: 'biotechnology',
  academic_role: 'Research Lead',
  research_interests: ['CRISPR', 'Protein Folding'],
});
assert.equal(updated.full_name, 'Dr. Maya Lin');
assert.equal(updated.username, 'maya_lin');
assert.ok(events.includes(mod.PROFILE_SYNC_EVENT), 'Should dispatch profile sync event on save');

// 3. Reloading cached profile after simulated navigation/refresh returns saved values
const reloaded = mod.loadUserProfile();
assert.equal(reloaded.full_name, 'Dr. Maya Lin');
assert.equal(reloaded.institution, 'MIT CSAIL');
assert.equal(reloaded.primary_domain, 'biotechnology');
assert.equal(mod.formatWelcomeGreeting(reloaded.full_name), 'Welcome back, Dr. Maya Lin');
assert.equal(mod.getUserInitials(reloaded.full_name), 'DM');

// 4. Empty name is handled gracefully with default greeting
await mod.saveUserProfile({ full_name: '   ' });
const emptySaved = mod.loadUserProfile();
assert.equal(emptySaved.full_name, '');
assert.equal(mod.formatWelcomeGreeting(emptySaved.full_name), 'Welcome back, Researcher');
assert.equal(mod.getUserInitials(emptySaved.full_name), 'R');

// 5. Sign out clears cached profile safely
mod.clearCachedUserProfile();
assert.equal(mod.loadUserProfile().full_name, '');

console.log('ALL PROFILE SYNC & GREETING TESTS PASSED!');
