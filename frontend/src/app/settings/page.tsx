'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  User,
  ShieldCheck,
  CheckCircle2,
  Save,
  Lock,
  SlidersHorizontal,
  Upload,
  AlertCircle,
} from 'lucide-react';
import { useAuthProfile } from '@/components/auth/AuthProfileProvider';
import { sanitizeExternalUrl } from '@/lib/url-safety';
import { getUserInitials } from '@/lib/user-profile';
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
    uploadAvatar,
    preferences,
  } = useAuthProfile();
  const avatarInputRef = useRef<HTMLInputElement>(null);

  const [fullName, setFullName] = useState(profile?.full_name || '');
  const [email, setEmail] = useState(profile?.email || '');
  const [institution, setInstitution] = useState(profile?.institution || '');
  const [academicRole, setAcademicRole] = useState(
    profile?.academic_role || profile?.role || 'Researcher'
  );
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
  const [isSaving, setIsSaving] = useState(false);
  const [isUploadingAvatar, setIsUploadingAvatar] = useState(false);
  const [username, setUsername] = useState(profile?.username || '');
  const [avatarUrl, setAvatarUrl] = useState(profile?.avatar_url || '');
  const [researchInterests, setResearchInterests] = useState(
    (profile?.research_interests || []).join(', ')
  );
  const [biography, setBiography] = useState(profile?.biography || '');
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    if (profile) {
      setFullName(profile.full_name || '');
      setEmail(profile.email || '');
      setInstitution(profile.institution || '');
      setAcademicRole(profile.academic_role || profile.role || 'Researcher');
      setPrimaryDomain(profile.primary_domain || 'computer_science_ai');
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

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setSaveError(null);
    if (!['image/png', 'image/jpeg', 'image/jpg', 'image/webp'].includes(file.type)) {
      setSaveError('Please select a PNG, JPEG, or WebP image for your profile picture.');
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setSaveError('Profile picture must be 2 MB or smaller.');
      return;
    }
    setIsUploadingAvatar(true);
    try {
      const updated = await uploadAvatar(file);
      setAvatarUrl(updated.avatar_url || '');
      setSavedSuccess(true);
      setTimeout(() => setSavedSuccess(false), 2500);
    } catch (err) {
      setSaveError(
        err instanceof Error ? err.message : 'Unable to upload profile picture.'
      );
    } finally {
      setIsUploadingAvatar(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaveError(null);
    const cleanUsername = username.trim().toLowerCase();
    if (cleanUsername && !/^[a-zA-Z0-9_]{3,30}$/.test(cleanUsername)) {
      setSaveError(
        'Username must be 3–30 characters and use only letters, numbers, or underscores.'
      );
      return;
    }

    const cleanAvatar = avatarUrl.trim();
    if (cleanAvatar && !cleanAvatar.toLowerCase().startsWith('https://')) {
      setSaveError('Profile picture URL must start with https://');
      return;
    }

    setIsSaving(true);
    try {
      const updatedProfile = await updateProfile({
        full_name: fullName.trim(),
        username: cleanUsername || '',
        institution: institution.trim(),
        academic_role: academicRole.trim() || 'Researcher',
        primary_domain: primaryDomain,
        avatar_url: cleanAvatar || null,
        research_interests: researchInterests
          .split(',')
          .map((item) => item.trim())
          .filter(Boolean),
        biography: biography.trim(),
      });
      await updatePreferences({ privateByDefault, enforceDoiChecks });
      setFullName(updatedProfile.full_name || '');
      setUsername(updatedProfile.username || '');
      setInstitution(updatedProfile.institution || '');
      setAcademicRole(updatedProfile.academic_role || updatedProfile.role || 'Researcher');
      setPrimaryDomain(updatedProfile.primary_domain);
      setAvatarUrl(updatedProfile.avatar_url || '');
      setSavedSuccess(true);
      setTimeout(() => setSavedSuccess(false), 2500);
    } catch (error) {
      setSaveError(
        error instanceof Error ? error.message : 'Unable to save profile changes.'
      );
    } finally {
      setIsSaving(false);
    }
  };

  const safePreviewAvatar = sanitizeExternalUrl(avatarUrl, { allowHttp: false });
  const parsedInterests = researchInterests
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);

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
                readOnly
                className="w-full h-9 px-3 bg-surface-muted border border-border rounded-lg text-xs text-ink-secondary cursor-not-allowed focus:outline-none"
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
                placeholder="University or Laboratory"
                className="w-full h-9 px-3 bg-surface-subtle border border-border rounded-lg text-xs text-ink-primary focus:outline-none focus:bg-surface focus:border-accent"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="settings-role" className="font-medium text-ink-primary block">
                Academic Role
              </label>
              <input
                id="settings-role"
                type="text"
                value={academicRole}
                onChange={(e) => setAcademicRole(e.target.value)}
                placeholder="e.g. PhD Candidate, Principal Investigator"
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
                placeholder="researcher_handle"
                className="w-full h-9 px-3 bg-surface-subtle border border-border rounded-lg text-xs text-ink-primary focus:outline-none focus:bg-surface focus:border-accent"
              />
            </div>

            <div className="space-y-1.5 md:col-span-2">
              <label htmlFor="settings-avatar" className="font-medium text-ink-primary block">
                Profile Picture
              </label>
              <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                {safePreviewAvatar ? (
                  <img
                    src={safePreviewAvatar}
                    alt={fullName || 'Profile'}
                    className="w-11 h-11 rounded-full object-cover border border-border shrink-0"
                  />
                ) : (
                  <div className="w-11 h-11 rounded-full bg-accent-soft border border-accent-border text-accent flex items-center justify-center text-xs font-semibold shrink-0">
                    {getUserInitials(fullName)}
                  </div>
                )}
                <input
                  id="settings-avatar"
                  type="url"
                  value={avatarUrl}
                  onChange={(e) => setAvatarUrl(e.target.value)}
                  placeholder="https://... or upload an image"
                  className="flex-1 h-9 px-3 bg-surface-subtle border border-border rounded-lg text-xs text-ink-primary focus:outline-none focus:bg-surface focus:border-accent"
                />
                <input
                  ref={avatarInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={handleAvatarUpload}
                  className="hidden"
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={isUploadingAvatar}
                  onClick={() => avatarInputRef.current?.click()}
                  className="shrink-0"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>{isUploadingAvatar ? 'Uploading...' : 'Upload Photo'}</span>
                </Button>
              </div>
            </div>

            <div className="space-y-1.5 md:col-span-2">
              <label htmlFor="settings-research-interests" className="font-medium text-ink-primary block">
                Research Interests (comma-separated)
              </label>
              <input
                id="settings-research-interests"
                type="text"
                value={researchInterests}
                onChange={(e) => setResearchInterests(e.target.value)}
                placeholder="e.g. Sparse Attention, Clinical NLP, Bioinformatics"
                className="w-full h-9 px-3 bg-surface-subtle border border-border rounded-lg text-xs text-ink-primary focus:outline-none focus:bg-surface focus:border-accent"
              />
              {parsedInterests.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {parsedInterests.map((tag, idx) => (
                    <span
                      key={idx}
                      className="text-[10px] font-medium px-2 py-0.5 rounded-md bg-accent-soft text-accent border border-accent-border"
                    >
                      {tag}
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div className="space-y-1.5 md:col-span-2">
              <label htmlFor="settings-biography" className="font-medium text-ink-primary block">
                Biography
              </label>
              <textarea
                id="settings-biography"
                value={biography}
                onChange={(e) => setBiography(e.target.value)}
                placeholder="Brief academic biography, methodology focus, or lab background..."
                className="w-full h-20 p-3 bg-surface-subtle border border-border rounded-lg text-xs text-ink-primary focus:outline-none focus:bg-surface focus:border-accent resize-none"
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
          <Button type="submit" variant="primary" size="md" disabled={isSaving}>
            <Save className="w-3.5 h-3.5" />
            {isSaving ? 'Saving...' : 'Save Preferences'}
          </Button>
        </div>

        {saveError && (
          <div
            role="alert"
            className="p-3 rounded-lg border border-status-errorBorder bg-status-errorBg text-xs text-status-error flex items-center gap-2"
          >
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{saveError}</span>
          </div>
        )}
      </form>
    </div>
  );
}
