'use client';

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { supabase, isSupabaseConfigured } from '@/lib/supabase-browser';
import { ResearchDomain, UserProfile } from '@/lib/types';

interface ProfileUpdate {
  full_name?: string;
  username?: string;
  institution?: string;
  primary_domain?: ResearchDomain;
  avatar_url?: string;
  research_interests?: string[];
  biography?: string;
  role?: string;
  private_by_default?: boolean;
  enforce_doi_checks?: boolean;
}

interface ProfilePreferences {
  privateByDefault: boolean;
  enforceDoiChecks: boolean;
}

interface AuthProfileContextValue {
  user: User | null;
  session: Session | null;
  profile: UserProfile | null;
  preferences: ProfilePreferences;
  loading: boolean;
  isConfigured: boolean;
  refreshProfile: () => Promise<void>;
  updateProfile: (updates: ProfileUpdate) => Promise<UserProfile>;
  updatePreferences: (updates: ProfilePreferences) => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthProfileContext = createContext<AuthProfileContextValue | null>(null);

function fallbackProfile(user: User | null): UserProfile | null {
  if (!user) return null;
  const metadata = user.user_metadata || {};
  return {
    id: user.id,
    full_name: typeof metadata.full_name === 'string' ? metadata.full_name : 'Researcher',
    email: user.email || '',
    institution: typeof metadata.institution === 'string' ? metadata.institution : '',
    primary_domain: typeof metadata.primary_domain === 'string'
      ? metadata.primary_domain as ResearchDomain
      : 'computer_science_ai',
    role: typeof metadata.academic_role === 'string' ? metadata.academic_role : 'researcher',
    avatar_url: typeof metadata.avatar_url === 'string' ? metadata.avatar_url : undefined,
  };
}

export function AuthProfileProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [preferences, setPreferences] = useState<ProfilePreferences>({ privateByDefault: true, enforceDoiChecks: true });
  const [loading, setLoading] = useState(true);

  const refreshProfile = useCallback(async () => {
    if (!supabase) return;
    const { data: { user: currentUser } } = await supabase.auth.getUser();
    if (!currentUser) {
      setUser(null);
      setSession(null);
      setProfile(null);
      return;
    }

    setUser(currentUser);
    const { data: dbProfile } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', currentUser.id)
      .maybeSingle();

    setProfile(dbProfile ? {
      id: dbProfile.id,
      full_name: dbProfile.full_name || '',
      username: dbProfile.username || undefined,
      email: currentUser.email || '',
      institution: dbProfile.institution || '',
      primary_domain: (dbProfile.primary_domain || 'computer_science_ai') as ResearchDomain,
      role: dbProfile.academic_role || 'researcher',
      avatar_url: dbProfile.avatar_url || undefined,
      research_interests: dbProfile.research_interests || [],
      biography: dbProfile.biography || '',
      private_by_default: dbProfile.private_by_default ?? true,
      enforce_doi_checks: dbProfile.enforce_doi_checks ?? true,
    } : fallbackProfile(currentUser));
  }, []);

  useEffect(() => {
    if (!supabase) {
      setLoading(false);
      return;
    }

    let active = true;
    supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      setSession(data.session);
      setUser(data.session?.user || null);
      refreshProfile().finally(() => setLoading(false));
    });

    const { data: subscription } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      setUser(nextSession?.user || null);
      if (nextSession?.user) {
        refreshProfile();
      } else {
        setProfile(null);
        setLoading(false);
      }
    });

    return () => {
      active = false;
      subscription.subscription.unsubscribe();
    };
  }, [refreshProfile]);

  const updateProfile = useCallback(async (updates: ProfileUpdate): Promise<UserProfile> => {
    if (!supabase || !user) throw new Error('You must be signed in to update your profile.');

    const normalized = {
      ...updates,
      full_name: updates.full_name?.trim(),
      username: updates.username?.trim().toLowerCase() || null,
      institution: updates.institution?.trim() || null,
      updated_at: new Date().toISOString(),
    };

    const { data, error } = await supabase
      .from('profiles')
      .update(normalized)
      .eq('id', user.id)
      .select('*')
      .single();

    if (error) throw new Error(error.message);

    const next: UserProfile = {
      id: data.id,
      full_name: data.full_name || '',
      username: data.username || undefined,
      email: user.email || '',
      institution: data.institution || '',
      primary_domain: (data.primary_domain || 'computer_science_ai') as ResearchDomain,
      role: data.academic_role || 'researcher',
      avatar_url: data.avatar_url || undefined,
      research_interests: data.research_interests || [],
      biography: data.biography || '',
      private_by_default: data.private_by_default ?? true,
      enforce_doi_checks: data.enforce_doi_checks ?? true,
    };
    setProfile(next);
    return next;
  }, [user]);

  const updatePreferences = useCallback(async (updates: ProfilePreferences) => {
    if (!supabase || !user) throw new Error('You must be signed in to update your preferences.');

    const normalized = {
      private_by_default: updates.privateByDefault,
      enforce_doi_checks: updates.enforceDoiChecks,
      updated_at: new Date().toISOString(),
    };

    const { error } = await supabase
      .from('profiles')
      .update(normalized)
      .eq('id', user.id);

    if (error) throw new Error(error.message);

    setProfile(prev => prev ? {
      ...prev,
      private_by_default: updates.privateByDefault,
      enforce_doi_checks: updates.enforceDoiChecks,
    } : null);
  }, [user]);

  const signOut = useCallback(async () => {
    if (supabase) await supabase.auth.signOut();
    setUser(null);
    setSession(null);
    setProfile(null);
  }, []);

  const value = useMemo(() => ({
    user,
    session,
    profile,
    preferences: {
      privateByDefault: profile?.private_by_default ?? true,
      enforceDoiChecks: profile?.enforce_doi_checks ?? true,
    },
    loading,
    isConfigured: isSupabaseConfigured(),
    refreshProfile,
    updateProfile,
    updatePreferences,
    signOut,
  }), [user, session, profile, loading, refreshProfile, updateProfile, updatePreferences, signOut]);

  return <AuthProfileContext.Provider value={value}>{children}</AuthProfileContext.Provider>;
}

export function useAuthProfile(): AuthProfileContextValue {
  const context = useContext(AuthProfileContext);
  if (!context) throw new Error('useAuthProfile must be used inside AuthProfileProvider');
  return context;
}
