'use client';

import React, { useEffect, useState } from 'react';
import {
  User,
  ShieldCheck,
  CheckCircle2,
  Save,
  Lock,
  SlidersHorizontal,
} from 'lucide-react';
import { useAuthProfile } from '@/components/auth/AuthProfileProvider';
import { DOMAIN_LIST } from '@/lib/domains';
import { ResearchDomain } from '@/lib/types';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';

export default function SettingsPage() {
  const {
    profile,
    updateProfile,
    updatePreferences,
    preferences,
  } = useAuthProfile();
  const [fullName, setFullName] = useState(profile?.full_name || '');
  const [email, setEmail] = useState(profile?.email || '');
  const [institution, setInstitution] = useState(profile?.institution || '');
  const [primaryDomain, setPrimaryDomain] = useState<ResearchDomain>(
    profile?.primary_domain || 'computer_science_ai'
  );
  const [privateByDefault, setPrivateByDefault] = useState<boolean>(
    preferences?.privateByDefault ?? true
  );
  const [enforceDoiChecks, setEnforceDoiChecks] = useState<boolean>(
    preferences?.enforceDoiChecks ?? true
  );
  const [savedSuccess, setSavedSuccess] = useState(false);
  const [username, setUsername] = useState(profile?.username || '');
  const [avatarUrl, setAvatarUrl] = useState(profile?.avatar_url || '');
  const [researchInterests, setResearchInterests] = useState(
    (profile?.research_interests || []).join(', ')
  );
  const [biography, setBiography] = useState(profile?.biography || '');
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    if (profile) {
      setFullName(profile.full_name);
      setEmail(profile.email);
      setInstitution(profile.institution);
      setPrimaryDomain(profile.primary_domain);
      setUsername(profile.username || '');
      setAvatarUrl(profile.avatar_url || '');
      setResearchInterests((profile.research_interests || []).join(', '));
      setBiography(profile.biography || '');
    }
    if (preferences) {
      setPrivateByDefault(preferences.privateByDefault);
      setEnforceDoiChecks(preferences.enforceDoiChecks);
    }
  }, [profile, preferences]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaveError(null);
    const cleanUsername = username.trim().toLowerCase();
    if (cleanUsername && !/^[a-z0-9][a-z0-9._-]{2,31}$/.test(cleanUsername)) {
      setSaveError('Username must be 3–32 characters and use only lowercase letters, numbers, dots, underscores, or hyphens.');
      return;
    }

    try {
      const updatedProfile = await updateProfile({
        full_name: fullName.trim(),
        username: cleanUsername || undefined,
        institution: institution.trim(),
        primary_domain: primaryDomain,
        avatar_url: avatarUrl.trim() || undefined,
        research_interests: researchInterests.split(',').map((item) => item.trim()).filter(Boolean),
        biography: biography.trim(),
      });
      await updatePreferences({ privateByDefault, enforceDoiChecks });
      setFullName(updatedProfile.full_name);
      setInstitution(updatedProfile.institution);
      setPrimaryDomain(updatedProfile.primary_domain);
      setSavedSuccess(true);
      setTimeout(() => setSavedSuccess(false), 2500);
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : 'Unable to save profile changes.');
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-7 space-y-6">
      {/* Header */}
      <div className="space-y-1.5">
        <Badge variant="accent">System Preferences &amp; Identity</Badge>
        <h1 className="text-2xl font-semibold text-ink-primary tracking-tight">
          Platform Settings
        </h1>
        <p className="text-xs text-ink-secondary max-w-xl">
          Manage your researcher profile, default academic discipline, privacy settings, and scholarly integrity contracts.
        </p>
      </div>

      <form onSubmit={handleSave} className="space-y-5">
        {/* Profile */}
        <Card className="p-6 space-y-4">
          <h2 className="text-sm font-semibold text-ink-primary flex items-center gap-2 border-b border-border pb-3">
            <User className="w-4 h-4 text-accent" />
            Researcher Profile
          </h2>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div className="space-y-1.5">
              <label htmlFor="settings-name" className="font-medium text-ink-primary block">
                Full Name
              </label>
              <input
                id="settings-name"
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full h-9 px-3 bg-surface-subtle border border-border rounded-lg text-xs text-ink-primary focus:outline-none focus:bg-surface focus:border-accent"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="settings-email" className="font-medium text-ink-primary block">
                Academic Email
              </label>
              <input
                id="settings-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full h-9 px-3 bg-surface-subtle border border-border rounded-lg text-xs text-ink-primary focus:outline-none focus:bg-surface focus:border-accent"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="settings-inst" className="font-medium text-ink-primary block">
                Institution / Research Center
              </label>
              <input
                id="settings-inst"
                type="text"
                value={institution}
                onChange={(e) => setInstitution(e.target.value)}
                className="w-full h-9 px-3 bg-surface-subtle border border-border rounded-lg text-xs text-ink-primary focus:outline-none focus:bg-surface focus:border-accent"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="settings-domain" className="font-medium text-ink-primary block">
                Primary Research Domain
              </label>
              <select
                id="settings-domain"
                value={primaryDomain}
                onChange={(e) => setPrimaryDomain(e.target.value as ResearchDomain)}
                className="w-full h-9 px-3 bg-surface-subtle border border-border rounded-lg text-xs text-ink-primary focus:outline-none focus:bg-surface focus:border-accent"
              >
                {DOMAIN_LIST.map((dom) => (
                  <option key={dom.id} value={dom.id}>
                    {dom.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="settings-username" className="font-medium text-ink-primary block">
                Username
              </label>
              <input
                id="settings-username"
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="w-full h-9 px-3 bg-surface-subtle border border-border rounded-lg text-xs text-ink-primary focus:outline-none focus:bg-surface focus:border-accent"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="settings-avatar" className="font-medium text-ink-primary block">
                Profile Picture URL
              </label>
              <input
                id="settings-avatar"
                type="url"
                value={avatarUrl}
                onChange={(e) => setAvatarUrl(e.target.value)}
                className="w-full h-9 px-3 bg-surface-subtle border border-border rounded-lg text-xs text-ink-primary focus:outline-none focus:bg-surface focus:border-accent"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="settings-research-interests" className="font-medium text-ink-primary block">
                Research Interests
              </label>
              <input
                id="settings-research-interests"
                type="text"
                value={researchInterests}
                onChange={(e) => setResearchInterests(e.target.value)}
                className="w-full h-9 px-3 bg-surface-subtle border border-border rounded-lg text-xs text-ink-primary focus:outline-none focus:bg-surface focus:border-accent"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="settings-biography" className="font-medium text-ink-primary block">
                Biography
              </label>
              <textarea
                id="settings-biography"
                value={biography}
                onChange={(e) => setBiography(e.target.value)}
                className="w-full h-20 px-3 bg-surface-subtle border border-border rounded-lg text-xs text-ink-primary focus:outline-none focus:bg-surface focus:border-accent resize-none"
              />
            </div>
          </div>
        </Card>

        {/* Research Preferences & Privacy */}
        <Card className="p-6 space-y-4">
          <h2 className="text-sm font-semibold text-ink-primary flex items-center gap-2 border-b border-border pb-3">
            <SlidersHorizontal className="w-4 h-4 text-accent" />
            Research Preferences &amp; Privacy
          </h2>

          <div className="space-y-3 text-xs">
            <label className="flex items-center justify-between gap-4 p-3 rounded-lg border border-border bg-surface-subtle cursor-pointer">
              <div>
                <p className="font-medium text-ink-primary flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-ink-secondary" />
                  Private Workspaces by Default
                </p>
                <p className="text-[11px] text-ink-secondary mt-0.5">
                  New research projects and uploaded PDFs default to private RLS-isolated visibility.
                </p>
              </div>
              <input
                type="checkbox"
                checked={privateByDefault}
                onChange={(e) => setPrivateByDefault(e.target.checked)}
                className="w-4 h-4 rounded border-border-strong text-accent focus:ring-accent"
              />
            </label>

            <label className="flex items-center justify-between gap-4 p-3 rounded-lg border border-border bg-surface-subtle cursor-pointer">
              <div>
                <p className="font-medium text-ink-primary flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-status-success" />
                  Strict DOI &amp; Metadata Honesty Mode
                </p>
                <p className="text-[11px] text-ink-secondary mt-0.5">
                  Display missing citation counts and abstracts honestly without extrapolation, and label preprints distinctly.
                </p>
              </div>
              <input
                type="checkbox"
                checked={enforceDoiChecks}
                onChange={(e) => setEnforceDoiChecks(e.target.checked)}
                className="w-4 h-4 rounded border-border-strong text-accent focus:ring-accent"
              />
            </label>
          </div>
        </Card>

        {/* Governance & Integrity Contracts */}
        <Card className="p-6 space-y-4">
          <h2 className="text-sm font-semibold text-ink-primary flex items-center gap-2 border-b border-border pb-3">
            <ShieldCheck className="w-4 h-4 text-status-success" />
            Academic Safety &amp; Integrity Contracts
          </h2>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            <div className="p-3.5 rounded-lg bg-status-successBg border border-status-successBorder space-y-1">
              <p className="font-semibold text-ink-primary flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-status-success" />
                No Fake Research Papers or Citations
              </p>
              <p className="text-[11px] text-ink-secondary">
                Citations are grounded in Crossref, OpenAlex, arXiv, PubMed, and Semantic Scholar metadata.
              </p>
            </div>

            <div className="p-3.5 rounded-lg bg-status-successBg border border-status-successBorder space-y-1">
              <p className="font-semibold text-ink-primary flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-status-success" />
                Traceable Sources &amp; Exact Offsets
              </p>
              <p className="text-[11px] text-ink-secondary">
                Document answers reference the source file, page number, section, and verbatim quote excerpt.
              </p>
            </div>

            <div className="p-3.5 rounded-lg bg-accent-soft border border-accent-border space-y-1">
              <p className="font-semibold text-ink-primary flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-accent" />
                AI Hypotheses Tagged as [SUGGESTION]
              </p>
              <p className="text-[11px] text-ink-secondary">
                Speculative hypotheses are explicitly labeled so inference is never confused with empirical fact.
              </p>
            </div>

            <div className="p-3.5 rounded-lg bg-status-warningBg border border-status-warningBorder space-y-1">
              <p className="font-semibold text-ink-primary flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-status-warning" />
                Clinical Non-Diagnostic Scope
              </p>
              <p className="text-[11px] text-ink-secondary">
                Medical and biotechnology outputs are constrained to scientific literature synthesis only.
              </p>
            </div>

            <div className="p-3.5 rounded-lg bg-surface-subtle border border-border space-y-1">
              <p className="font-semibold text-ink-primary flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-ink-secondary" />
                Private by Default (Zero Model Retraining)
              </p>
              <p className="text-[11px] text-ink-secondary">
                Uploaded manuscripts remain isolated to your workspace and are never used for model training.
              </p>
            </div>

            <div className="p-3.5 rounded-lg bg-surface-subtle border border-border space-y-1">
              <p className="font-semibold text-ink-primary flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-ink-secondary" />
                Zero API Key Exposure in Frontend
              </p>
              <p className="text-[11px] text-ink-secondary">
                API keys and service credentials remain strictly in server environment handlers.
              </p>
            </div>
          </div>
        </Card>

        {/* Save Bar */}
        <div className="flex items-center justify-between pt-1">
          {savedSuccess ? (
            <span className="text-xs font-medium text-status-success flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4" />
              Preferences saved and applied across your workspace.
            </span>
          ) : (
            <span className="text-[11px] text-ink-muted">
              Profile changes are saved to Supabase and sync immediately across pages.
            </span>
          )}
          <Button type="submit" variant="primary" size="md">
            <Save className="w-3.5 h-3.5" />
            Save Preferences
          </Button>
        </div>

        {saveError && (
          <div className="mt-4 text-sm text-status-error">
            {saveError}
          </div>
        )}
      </form>
    </div>
  );
}
