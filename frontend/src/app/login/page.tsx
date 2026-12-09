'use client';

import React, { Suspense, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Lock, Mail, AlertCircle, LogIn, Sparkles, ArrowRight } from 'lucide-react';
import { createClient, getSupabasePublicConfig } from '@/lib/supabase/client';
import { getLoginErrorMessage } from '@/lib/auth-errors';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function LoginFormContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const redirectTo = searchParams.get('redirectTo') || '/dashboard';

  const { isConfigured } = getSupabasePublicConfig();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    const cleanEmail = email.trim();
    if (!EMAIL_RE.test(cleanEmail)) {
      setErrorMessage('Please enter a valid academic or personal email address.');
      return;
    }
    if (password.length < 6) {
      setErrorMessage('Password must be at least 6 characters.');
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
      const { error } = await supabase.auth.signInWithPassword({
        email: cleanEmail,
        password,
      });

      if (error) {
        setErrorMessage(getLoginErrorMessage(error));
        return;
      }

      const safeTarget = redirectTo.startsWith('/') && !redirectTo.startsWith('//')
        ? redirectTo
        : '/dashboard';
      router.replace(safeTarget);
      router.refresh();
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : 'Unable to reach authentication service. Please try again.'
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
            <Badge variant="accent">Secure Researcher Access</Badge>
          </div>
          <h1 className="text-2xl font-semibold text-ink-primary tracking-tight">
            Sign in to ResearchMind AI
          </h1>
          <p className="text-xs text-ink-secondary">
            Access your private research workspaces, PDF library, and grounded AI assistant.
          </p>
        </div>

        <Card className="p-6 space-y-4">
          {!isConfigured && (
            <div className="p-3 rounded-lg border border-status-warningBorder bg-status-warningBg text-[11px] text-status-warning space-y-1">
              <p className="font-semibold">Supabase Configuration Required</p>
              <p>
                Add <code>NEXT_PUBLIC_SUPABASE_URL</code> and{' '}
                <code>NEXT_PUBLIC_SUPABASE_ANON_KEY</code> to <code>frontend/.env.local</code> to enable login.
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

          <form onSubmit={handleLogin} className="space-y-4 text-xs" noValidate>
            <div className="space-y-1.5">
              <label htmlFor="login-email" className="font-medium text-ink-primary block">
                Email Address
              </label>
              <div className="relative">
                <Mail className="w-3.5 h-3.5 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="login-email"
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

            <div className="space-y-1.5">
              <label htmlFor="login-password" className="font-medium text-ink-primary block">
                Password
              </label>
              <div className="relative">
                <Lock className="w-3.5 h-3.5 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="login-password"
                  type="password"
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  className="w-full h-9 pl-9 pr-3 bg-surface-subtle border border-border rounded-lg text-xs text-ink-primary placeholder:text-ink-muted focus:outline-none focus:bg-surface focus:border-accent"
                />
              </div>
            </div>

            <Button
              type="submit"
              variant="primary"
              size="lg"
              disabled={isSubmitting}
              className="w-full justify-center"
            >
              <LogIn className="w-3.5 h-3.5" />
              <span>{isSubmitting ? 'Signing in...' : 'Sign In'}</span>
            </Button>
          </form>

          <div className="pt-3 border-t border-border text-center text-xs text-ink-secondary">
            New to ResearchMind AI?{' '}
            <Link
              href="/register"
              className="font-semibold text-accent hover:text-accent-hover inline-flex items-center gap-0.5"
            >
              <span>Create an account</span>
              <ArrowRight className="w-3 h-3" />
            </Link>
          </div>
        </Card>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-[calc(100vh-3.5rem)] flex items-center justify-center text-xs text-ink-secondary">
          Loading sign-in...
        </div>
      }
    >
      <LoginFormContent />
    </Suspense>
  );
}
