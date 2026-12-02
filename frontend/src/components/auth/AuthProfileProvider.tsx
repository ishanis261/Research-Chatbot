'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import type { Session, User } from '@supabase/supabase-js';
import {
  fetchUserProfileApi,
  updateUserProfileApi,
  uploadProfileAvatarApi,
} from '@/lib/api';
import { createClient, getSupabasePublicConfig } from '@/lib/supabase/client';
import {
  cacheUserProfile,
  clearCachedUserProfile,
} from '@/lib/user-profile';
import { ResearchDomain, UserPreferences, UserProfile } from '@/lib/types';

interface ProfileUpdate {
  full_name?: string;
  username?: string;
  institution?: string;
  primary_domain?: ResearchDomain;
  avatar_url?: string | null;
  research_interests?: string[];
  biography?: string;
  academic_role?: string;
  role?: string;
  preferences?: UserPreferences;
}

interface AuthProfileContextValue {
  user: User | null;
  session: Session | null;
  profile: UserProfile | null;
  preferences: UserPreferences;
  loading: boolean;
  isConfigured: boolean;
  refreshProfile: () => Promise<void>;
  updateProfile: (updates: ProfileUpdate) => Promise<UserProfile>;
  updatePreferences: (updates: UserPreferences) => Promise<void>;
  uploadAvatar: (file: File) => Promise<UserProfile>;
  signOut: () => Promise<void>;
}

const AuthProfileContext = createContext<AuthProfileContextValue | null>(null);

function fallbackProfile(user: User | null): UserProfile | null {
  if (!user) return null;
  const metadata = user.user_metadata || {};
  return {
    id: user.id,
    full_name: typeof metadata.full_name === 'string' ? metadata.full_name : 'Researcher',
    username: typeof metadata.username === 'string' ? metadata.username : '',
    email: user.email || '',
    institution: typeof metadata.institution === 'string' ? metadata.institution : '',
    primary_domain:
      typeof metadata.primary_domain === 'string'
        ? (metadata.primary_domain as ResearchDomain)
        : 'computer_science_ai',
    role: typeof metadata.academic_role === 'string' ? metadata.academic_role : 'Researcher',
    academic_role:
      typeof metadata.academic_role === 'string' ? metadata.academic_role : 'Researcher',
    avatar_url: typeof metadata.avatar_url === 'string' ? metadata.avatar_url : null,
    research_interests: [],
    biography: '',
    preferences: { privateByDefault: true, enforceDoiChecks: true },
  };
}

export function AuthProfileProvider({ children }: { children: React.ReactNode }) {
  const { isConfigured } = getSupabasePublicConfig();
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshProfile = useCallback(async () => {
    const supabase = createClient();
    if (!supabase) {
      setUser(null);
      setSession(null);
      setProfile(null);
      return;
    }

    const { data } = await supabase.auth.getSession();
    const activeSession = data.session ?? null;
    const currentUser = activeSession?.user ?? null;
    setSession(activeSession);
    setUser(currentUser);

    if (!currentUser) {
      setProfile(null);
      clearCachedUserProfile();
      return;
    }

    try {
      const remoteProfile = await fetchUserProfileApi();
      const cached = cacheUserProfile(remoteProfile);
      setProfile(cached);
    } catch {
      const fallback = fallbackProfile(currentUser);
      if (fallback) {
        cacheUserProfile(fallback);
      }
      setProfile(fallback);
    }
  }, []);

  useEffect(() => {
    const supabase = createClient();
    if (!supabase) {
      setLoading(false);
      return;
    }

    let active = true;
    refreshProfile().finally(() => {
      if (active) setLoading(false);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (!active) return;
      setSession(nextSession ?? null);
      setUser(nextSession?.user ?? null);

      if (event === 'SIGNED_OUT' || !nextSession?.user) {
        clearCachedUserProfile();
        setProfile(null);
        setLoading(false);
      } else {
        refreshProfile().finally(() => {
          if (active) setLoading(false);
        });
      }
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [refreshProfile]);

  const updateProfile = useCallback(
    async (updates: ProfileUpdate): Promise<UserProfile> => {
      const supabase = createClient();
      if (!supabase || !user) {
        throw new Error('You must be signed in to update your profile.');
      }

      const payload: Partial<UserProfile> = {
        full_name: updates.full_name !== undefined ? updates.full_name.trim() : undefined,
        username:
          updates.username !== undefined
            ? updates.username.trim().toLowerCase()
            : undefined,
        institution:
          updates.institution !== undefined ? updates.institution.trim() : undefined,
        primary_domain: updates.primary_domain,
        avatar_url: updates.avatar_url,
        research_interests: updates.research_interests,
        biography: updates.biography !== undefined ? updates.biography.trim() : undefined,
        academic_role: updates.academic_role ?? updates.role,
        preferences: updates.preferences,
      };

      const saved = await updateUserProfileApi(payload);
      const cached = cacheUserProfile(saved);
      setProfile(cached);
      return cached;
    },
    [user]
  );

  const updatePreferences = useCallback(
    async (updates: UserPreferences) => {
      if (!user) {
        throw new Error('You must be signed in to update your preferences.');
      }
      const saved = await updateUserProfileApi({ preferences: updates });
      const cached = cacheUserProfile(saved);
      setProfile(cached);
    },
    [user]
  );

  const uploadAvatar = useCallback(
    async (file: File): Promise<UserProfile> => {
      if (!user) {
        throw new Error('You must be signed in to upload a profile picture.');
      }
      const saved = await uploadProfileAvatarApi(file);
      const cached = cacheUserProfile(saved);
      setProfile(cached);
      return cached;
    },
    [user]
  );

  const signOut = useCallback(async () => {
    const supabase = createClient();
    clearCachedUserProfile();
    if (supabase) {
      await supabase.auth.signOut();
    }
    setUser(null);
    setSession(null);
    setProfile(null);
  }, []);

  const preferences: UserPreferences = useMemo(
    () => ({
      privateByDefault:
        profile?.preferences?.privateByDefault ?? profile?.private_by_default ?? true,
      enforceDoiChecks:
        profile?.preferences?.enforceDoiChecks ?? profile?.enforce_doi_checks ?? true,
    }),
    [profile]
  );

  const value = useMemo(
    () => ({
      user,
      session,
      profile,
      preferences,
      loading,
      isConfigured,
      refreshProfile,
      updateProfile,
      updatePreferences,
      uploadAvatar,
      signOut,
    }),
    [
      user,
      session,
      profile,
      preferences,
      loading,
      isConfigured,
      refreshProfile,
      updateProfile,
      updatePreferences,
      uploadAvatar,
      signOut,
    ]
  );

  return (
    <AuthProfileContext.Provider value={value}>
      {children}
    </AuthProfileContext.Provider>
  );
}

export function useAuthProfile(): AuthProfileContextValue {
  const context = useContext(AuthProfileContext);
  if (!context) {
    throw new Error('useAuthProfile must be used inside AuthProfileProvider');
  }
  return context;
}
