'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  fetchUserProfileApi,
  updateUserProfileApi,
  uploadProfileAvatarApi,
} from './api';
import { createClient } from './supabase/client';
import { ResearchDomain, UserPreferences, UserProfile } from './types';

export const USER_PROFILE_STORAGE_KEY = 'researchmind.user.profile.v1';
export const USER_PREFS_STORAGE_KEY = 'researchmind.user.preferences.v1';
export const PROFILE_SYNC_EVENT = 'researchmind:profile-updated';

export const DEFAULT_USER_PROFILE: UserProfile = {
  id: '',
  full_name: '',
  username: '',
  email: '',
  institution: '',
  primary_domain: 'computer_science_ai',
  role: 'Researcher',
  academic_role: 'Researcher',
  avatar_url: null,
  research_interests: [],
  biography: '',
  preferences: {
    privateByDefault: true,
    enforceDoiChecks: true,
  },
};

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

function normalizeProfile(raw: Partial<UserProfile>): UserProfile {
  return {
    id: typeof raw.id === 'string' ? raw.id : '',
    full_name: typeof raw.full_name === 'string' ? raw.full_name.trim() : '',
    username: typeof raw.username === 'string' ? raw.username.trim() : '',
    email: typeof raw.email === 'string' ? raw.email.trim() : '',
    institution: typeof raw.institution === 'string' ? raw.institution.trim() : '',
    primary_domain: isValidDomain(raw.primary_domain)
      ? raw.primary_domain
      : 'computer_science_ai',
    role: typeof raw.academic_role === 'string' && raw.academic_role
      ? raw.academic_role
      : typeof raw.role === 'string' && raw.role
      ? raw.role
      : 'Researcher',
    academic_role: typeof raw.academic_role === 'string' && raw.academic_role
      ? raw.academic_role
      : typeof raw.role === 'string' && raw.role
      ? raw.role
      : 'Researcher',
    avatar_url: raw.avatar_url || null,
    research_interests: Array.isArray(raw.research_interests)
      ? raw.research_interests.map((x) => String(x).trim()).filter(Boolean)
      : [],
    biography: typeof raw.biography === 'string' ? raw.biography.trim() : '',
    preferences: {
      privateByDefault: Boolean(raw.preferences?.privateByDefault ?? true),
      enforceDoiChecks: Boolean(raw.preferences?.enforceDoiChecks ?? true),
    },
  };
}

export function loadCachedUserProfile(): UserProfile {
  if (typeof window === 'undefined') {
    return { ...DEFAULT_USER_PROFILE };
  }
  try {
    const raw = window.localStorage.getItem(USER_PROFILE_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_USER_PROFILE };
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return { ...DEFAULT_USER_PROFILE };
    return normalizeProfile(parsed);
  } catch {
    return { ...DEFAULT_USER_PROFILE };
  }
}

export function cacheUserProfile(profile: UserProfile): UserProfile {
  const normalized = normalizeProfile(profile);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(
        USER_PROFILE_STORAGE_KEY,
        JSON.stringify(normalized)
      );
      if (normalized.preferences) {
        window.localStorage.setItem(
          USER_PREFS_STORAGE_KEY,
          JSON.stringify(normalized.preferences)
        );
      }
    } catch {
      // Ignore storage quota issues safely
    }
    window.dispatchEvent(new Event(PROFILE_SYNC_EVENT));
  }
  return normalized;
}

export function clearCachedUserProfile(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(USER_PROFILE_STORAGE_KEY);
    window.localStorage.removeItem(USER_PREFS_STORAGE_KEY);
  } catch {
    // Ignore
  }
  window.dispatchEvent(new Event(PROFILE_SYNC_EVENT));
}

export function loadUserProfile(): UserProfile {
  return loadCachedUserProfile();
}

export function loadUserPreferences(): UserPreferences {
  const cached = loadCachedUserProfile();
  return (
    cached.preferences || {
      privateByDefault: true,
      enforceDoiChecks: true,
    }
  );
}

/**
 * Saves profile updates to Supabase via FastAPI and broadcasts immediate updates
 * to all mounted consumers (Dashboard, TopNavbar, Settings) without a manual refresh.
 */
export async function saveUserProfile(
  updates: Partial<UserProfile>
): Promise<UserProfile> {
  const updated = await updateUserProfileApi(updates);
  return cacheUserProfile(updated);
}

export async function uploadUserAvatar(file: File): Promise<UserProfile> {
  const updated = await uploadProfileAvatarApi(file);
  return cacheUserProfile(updated);
}

export async function syncProfileFromBackend(): Promise<UserProfile | null> {
  if (typeof window === 'undefined') return null;
  const supabase = createClient();
  if (!supabase) return null;
  const { data } = await supabase.auth.getSession();
  if (!data.session?.access_token) {
    return null;
  }

  try {
    const remote = await fetchUserProfileApi();
    return cacheUserProfile(remote);
  } catch {
    // Fallback to authenticated Supabase user metadata if backend is offline
    const u = data.session.user;
    const meta = (u.user_metadata || {}) as Record<string, unknown>;
    return cacheUserProfile(
      normalizeProfile({
        id: u.id,
        email: u.email || '',
        full_name: typeof meta.full_name === 'string' ? meta.full_name : '',
        username: typeof meta.username === 'string' ? meta.username : '',
        primary_domain: isValidDomain(meta.primary_domain)
          ? meta.primary_domain
          : 'computer_science_ai',
        avatar_url: typeof meta.avatar_url === 'string' ? meta.avatar_url : null,
      })
    );
  }
}

export function formatWelcomeGreeting(fullName: string | null | undefined): string {
  const clean = (fullName || '').trim();
  if (!clean) {
    return 'Welcome back, Researcher';
  }
  return `Welcome back, ${clean}`;
}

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

export function useUserProfile(): {
  profile: UserProfile;
  hydrated: boolean;
  refreshProfile: () => Promise<void>;
} {
  const [profile, setProfile] = useState<UserProfile>(DEFAULT_USER_PROFILE);
  const [hydrated, setHydrated] = useState(false);

  const refreshProfile = useCallback(async () => {
    const cached = loadCachedUserProfile();
    setProfile(cached);
    setHydrated(true);
    const remote = await syncProfileFromBackend();
    if (remote) {
      setProfile(remote);
    }
  }, []);

  useEffect(() => {
    const onLocalUpdate = () => {
      setProfile(loadCachedUserProfile());
      setHydrated(true);
    };

    const onStorage = (e: StorageEvent) => {
      if (e.key === USER_PROFILE_STORAGE_KEY || e.key === null) {
        onLocalUpdate();
      }
    };

    refreshProfile();

    window.addEventListener(PROFILE_SYNC_EVENT, onLocalUpdate);
    window.addEventListener('storage', onStorage);

    const supabase = createClient();
    const authSub = supabase?.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED') {
        refreshProfile();
      } else if (event === 'SIGNED_OUT') {
        clearCachedUserProfile();
      }
    });

    return () => {
      window.removeEventListener(PROFILE_SYNC_EVENT, onLocalUpdate);
      window.removeEventListener('storage', onStorage);
      authSub?.data.subscription.unsubscribe();
    };
  }, [refreshProfile]);

  return { profile, hydrated, refreshProfile };
}
