'use client';

import { useEffect, useState } from 'react';
import { CURRENT_USER } from './mock-data';
import { ResearchDomain, UserProfile } from './types';

export const USER_PROFILE_STORAGE_KEY = 'researchmind.user.profile.v1';
export const USER_PREFS_STORAGE_KEY = 'researchmind.user.preferences.v1';
export const PROFILE_SYNC_EVENT = 'researchmind:profile-updated';

export interface UserPreferences {
  privateByDefault: boolean;
  enforceDoiChecks: boolean;
}

const VALID_DOMAINS: ResearchDomain[] = [
  'engineering',
  'medical_healthcare',
  'biotechnology',
  'computer_science_ai',
  'agriculture',
  'science_environment',
  'social_sciences_humanities',
];

function isValidDomain(value: unknown): value is ResearchDomain {
  return typeof value === 'string' && VALID_DOMAINS.includes(value as ResearchDomain);
}

/**
 * Loads the persisted researcher profile from localStorage, falling back cleanly
 * to CURRENT_USER defaults when nothing is saved yet. Preserves intentional empty
 * names (`""`) so components can apply graceful default greetings.
 */
export function loadUserProfile(): UserProfile {
  if (typeof window === 'undefined') {
    return { ...CURRENT_USER };
  }

  try {
    const raw = window.localStorage.getItem(USER_PROFILE_STORAGE_KEY);
    if (!raw) return { ...CURRENT_USER };
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return { ...CURRENT_USER };

    return {
      ...CURRENT_USER,
      id: typeof parsed.id === 'string' && parsed.id ? parsed.id : CURRENT_USER.id,
      full_name:
        typeof parsed.full_name === 'string' ? parsed.full_name.trim() : CURRENT_USER.full_name,
      email: typeof parsed.email === 'string' ? parsed.email.trim() : CURRENT_USER.email,
      institution:
        typeof parsed.institution === 'string'
          ? parsed.institution.trim()
          : CURRENT_USER.institution,
      primary_domain: isValidDomain(parsed.primary_domain)
        ? parsed.primary_domain
        : CURRENT_USER.primary_domain,
      role: typeof parsed.role === 'string' && parsed.role ? parsed.role : CURRENT_USER.role,
    };
  } catch {
    return { ...CURRENT_USER };
  }
}

/**
 * Persists user profile updates to localStorage and notifies all mounted
 * components (TopNavbar, Dashboard, Settings) immediately without a refresh.
 */
export function saveUserProfile(updates: Partial<UserProfile>): UserProfile {
  const current = loadUserProfile();
  const next: UserProfile = {
    ...current,
    ...updates,
    full_name:
      updates.full_name !== undefined ? updates.full_name.trim() : current.full_name,
    email: updates.email !== undefined ? updates.email.trim() : current.email,
    institution:
      updates.institution !== undefined ? updates.institution.trim() : current.institution,
    primary_domain: isValidDomain(updates.primary_domain)
      ? updates.primary_domain
      : current.primary_domain,
  };

  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(USER_PROFILE_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors safely
    }
    window.dispatchEvent(new Event(PROFILE_SYNC_EVENT));
  }

  return next;
}

export function loadUserPreferences(): UserPreferences {
  const defaults: UserPreferences = {
    privateByDefault: true,
    enforceDoiChecks: true,
  };
  if (typeof window === 'undefined') return defaults;

  try {
    const raw = window.localStorage.getItem(USER_PREFS_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return defaults;
    return {
      privateByDefault:
        typeof parsed.privateByDefault === 'boolean'
          ? parsed.privateByDefault
          : defaults.privateByDefault,
      enforceDoiChecks:
        typeof parsed.enforceDoiChecks === 'boolean'
          ? parsed.enforceDoiChecks
          : defaults.enforceDoiChecks,
    };
  } catch {
    return defaults;
  }
}

export function saveUserPreferences(prefs: UserPreferences): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(USER_PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota errors safely
  }
}

/**
 * Formats the dashboard welcome greeting and handles blank names gracefully.
 */
export function formatWelcomeGreeting(fullName: string | null | undefined): string {
  const clean = (fullName || '').trim();
  if (!clean) {
    return 'Welcome back, Researcher';
  }
  return `Welcome back, ${clean}`;
}

/**
 * Computes avatar initials from a user name, defaulting safely when empty.
 */
export function getUserInitials(fullName: string | null | undefined): string {
  const clean = (fullName || '').trim();
  if (!clean) return 'R';
  const initials = clean
    .split(/\s+/)
    .filter(Boolean)
    .map((n) => n[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();
  return initials || 'R';
}

/**
 * React hook keeping any consumer synchronized with persisted profile changes
 * across navigation, page reloads, same-tab saves, and other browser tabs.
 */
export function useUserProfile(): { profile: UserProfile; hydrated: boolean } {
  const [profile, setProfile] = useState<UserProfile>(CURRENT_USER);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    const refresh = () => {
      setProfile(loadUserProfile());
      setHydrated(true);
    };

    refresh();

    const onStorage = (e: StorageEvent) => {
      if (e.key === USER_PROFILE_STORAGE_KEY || e.key === null) {
        refresh();
      }
    };

    window.addEventListener(PROFILE_SYNC_EVENT, refresh);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(PROFILE_SYNC_EVENT, refresh);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  return { profile, hydrated };
}
