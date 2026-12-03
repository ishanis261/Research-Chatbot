'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  User,
  AtSign,
  Mail,
  Lock,
  AlertCircle,
  CheckCircle2,
  UserPlus,
  Sparkles,
  ArrowRight,
} from 'lucide-react';
import { createClient, getSupabasePublicConfig } from '@/lib/supabase/client';
import { DOMAIN_LIST } from '@/lib/domains';
import { getRegistrationErrorMessage } from '@/lib/auth-errors';
import { ResearchDomain } from '@/lib/types';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';

const USERNAME_RE = /^[a-zA-Z0-9_]{3,30}$/;

export default function RegisterPage() {
  const router = useRouter();
  const { isConfigured } = getSupabasePublicConfig();

  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [primaryDomain, setPrimaryDomain] =
    useState<ResearchDomain>('computer_science_ai');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [confirmationMessage, setConfirmationMessage] = useState<string | null>(null);

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setConfirmationMessage(null);

    const cleanName = fullName.trim();
    const cleanUsername = username.trim().toLowerCase();
    const cleanEmail = email.trim();

    if (cleanName.length < 2) {
      setErrorMessage('Please enter your full name (at least 2 characters).');
      return;
    }
    if (cleanUsername && !USERNAME_RE.test(cleanUsername)) {
      setErrorMessage(
        'Username must be 3–30 characters using letters, numbers, or underscores.'
      );
      return;
    }
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setErrorMessage('Please enter a valid email address.');
      return;
    }
    if (password.length < 6) {
      setErrorMessage('Password must be at least 6 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setErrorMessage('Passwords do not match.');
      return;
    }

    const supabase = createClient();
    if (!supabase) {
      setErrorMessage(
        'Supabase authentication is not configured. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY in frontend/.env.local.'
      );
      return;
    }

    setIsSubmitting(true);
    try {
      const { data, error } = await supabase.auth.signUp({
        email: cleanEmail,
        password,
        options: {
          data: {
            full_name: cleanName,
            username: cleanUsername || undefined,
            primary_domain: primaryDomain,
          },
        },
      });

      if (error) {
        setErrorMessage(getRegistrationErrorMessage(error));
        return;
      }

      if (data.user?.identities?.length === 0) {
        setErrorMessage('An account with this email already exists. Please sign in instead.');
        return;
      }

      if (data.session) {
        router.push('/dashboard');
        router.refresh();
        return;
      }

      if (!data.user) {
        setErrorMessage('Supabase did not return a user after registration. Please try again.');
        return;
      }

      if (data.user.email_confirmed_at) {
        setErrorMessage(
          'Your email is already confirmed, but Supabase did not start a session. Please sign in.'
        );
        return;
      }

      setConfirmationMessage(
        'Account created! Please check your email inbox (and spam folder) for the confirmation link. You can sign in after confirming your email.'
      );
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : 'Unable to register account right now. Please try again.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-[calc(100vh-3.5rem)] flex items-center justify-center px-4 py-10">
      <div className="w-full max-w-md space-y-5">
        <div className="text-center space-y-2">
          <div className="inline-flex items-center justify-center w-11 h-11 rounded-xl bg-accent text-white shadow-subtle mx-auto">
            <Sparkles className="w-5 h-5" />
          </div>
          <div>
            <Badge variant="accent">Researcher Onboarding</Badge>
          </div>
          <h1 className="text-2xl font-semibold text-ink-primary tracking-tight">
            Create your ResearchMind AI account
          </h1>
          <p className="text-xs text-ink-secondary">
            Isolate your workspaces, PDFs, saved citations, and chat history with Row-Level Security.
          </p>
        </div>

        <Card className="p-6 space-y-4">
          {!isConfigured && (
            <div className="p-3 rounded-lg border border-amber-300 bg-amber-50 text-[11px] text-amber-900 space-y-1">
              <p className="font-semibold">Supabase Configuration Required</p>
              <p>
                Add <code>NEXT_PUBLIC_SUPABASE_URL</code> and{' '}
                <code>NEXT_PUBLIC_SUPABASE_ANON_KEY</code> to <code>frontend/.env.local</code> to enable registration.
              </p>
            </div>
          )}

          {errorMessage && (
            <div
              role="alert"
              className="p-3 rounded-lg border border-status-errorBorder bg-status-errorBg text-xs text-status-error flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMessage}</span>
            </div>
          )}

          {confirmationMessage && (
            <div className="p-3 rounded-lg border border-status-successBorder bg-status-successBg text-xs text-status-success flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p>{confirmationMessage}</p>
                <Link href="/login" className="underline font-semibold">
                  Go to Sign In
                </Link>
              </div>
            </div>
          )}

          <form onSubmit={handleRegister} className="space-y-3.5 text-xs" noValidate>
            <div className="space-y-1.5">
              <label htmlFor="reg-fullname" className="font-medium text-ink-primary block">
                Full Name
              </label>
              <div className="relative">
                <User className="w-3.5 h-3.5 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="reg-fullname"
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Dr. Maya Lin"
                  className="w-full h-9 pl-9 pr-3 bg-surface-subtle border border-border rounded-lg text-xs text-ink-primary placeholder:text-ink-muted focus:outline-none focus:bg-surface focus:border-accent"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label htmlFor="reg-username" className="font-medium text-ink-primary block">
                  Username
                </label>
                <div className="relative">
                  <AtSign className="w-3.5 h-3.5 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="reg-username"
                    type="text"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="maya_lin"
                    className="w-full h-9 pl-9 pr-3 bg-surface-subtle border border-border rounded-lg text-xs text-ink-primary placeholder:text-ink-muted focus:outline-none focus:bg-surface focus:border-accent"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="reg-domain" className="font-medium text-ink-primary block">
                  Primary Domain
                </label>
                <select
                  id="reg-domain"
                  value={primaryDomain}
                  onChange={(e) => setPrimaryDomain(e.target.value as ResearchDomain)}
                  className="w-full h-9 px-2.5 bg-surface-subtle border border-border rounded-lg text-xs text-ink-primary focus:outline-none focus:bg-surface focus:border-accent"
                >
                  {DOMAIN_LIST.map((dom) => (
                    <option key={dom.id} value={dom.id}>
                      {dom.shortLabel}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="reg-email" className="font-medium text-ink-primary block">
                Email Address
              </label>
              <div className="relative">
                <Mail className="w-3.5 h-3.5 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="reg-email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="researcher@university.edu"
                  className="w-full h-9 pl-9 pr-3 bg-surface-subtle border border-border rounded-lg text-xs text-ink-primary placeholder:text-ink-muted focus:outline-none focus:bg-surface focus:border-accent"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label htmlFor="reg-password" className="font-medium text-ink-primary block">
                  Password
                </label>
                <div className="relative">
                  <Lock className="w-3.5 h-3.5 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="reg-password"
                    type="password"
                    autoComplete="new-password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Min. 6 characters"
                    className="w-full h-9 pl-9 pr-3 bg-surface-subtle border border-border rounded-lg text-xs text-ink-primary placeholder:text-ink-muted focus:outline-none focus:bg-surface focus:border-accent"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="reg-confirm" className="font-medium text-ink-primary block">
                  Confirm Password
                </label>
                <div className="relative">
                  <Lock className="w-3.5 h-3.5 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="reg-confirm"
                    type="password"
                    autoComplete="new-password"
                    required
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Repeat password"
                    className="w-full h-9 pl-9 pr-3 bg-surface-subtle border border-border rounded-lg text-xs text-ink-primary placeholder:text-ink-muted focus:outline-none focus:bg-surface focus:border-accent"
                  />
                </div>
              </div>
            </div>

            <Button
              type="submit"
              variant="primary"
              size="lg"
              disabled={isSubmitting}
              className="w-full justify-center"
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>{isSubmitting ? 'Creating account...' : 'Create Account'}</span>
            </Button>
          </form>

          <div className="pt-3 border-t border-border text-center text-xs text-ink-secondary">
            Already have an account?{' '}
            <Link
              href="/login"
              className="font-semibold text-accent hover:text-accent-hover inline-flex items-center gap-0.5"
            >
              <span>Sign in</span>
              <ArrowRight className="w-3 h-3" />
            </Link>
          </div>
        </Card>
      </div>
    </div>
  );
}
