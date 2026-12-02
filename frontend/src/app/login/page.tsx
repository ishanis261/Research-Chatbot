'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { BookOpen, LogIn, AlertCircle, LoaderCircle } from 'lucide-react';
import { supabase } from '@/lib/supabase-browser';
import { Button } from '@/components/ui/Button';

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    if (!supabase) {
      setError('Supabase is not configured. Add the public Supabase environment variables.');
      return;
    }
    setLoading(true);
    const { error: signInError } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    setLoading(false);
    if (signInError) {
      setError(signInError.message);
      return;
    }
    router.replace('/dashboard');
  };

  return (
    <main className="min-h-screen flex items-center justify-center px-4 py-10 bg-canvas">
      <div className="w-full max-w-md bg-surface border border-border rounded-2xl p-6 shadow-popover">
        <div className="flex items-center gap-3 mb-6">
          <div className="w-10 h-10 rounded-xl bg-accent text-white flex items-center justify-center"><BookOpen className="w-5 h-5" /></div>
          <div><h1 className="text-lg font-semibold text-ink-primary">Sign in to ResearchMind</h1><p className="text-xs text-ink-secondary">Continue to your academic workspace</p></div>
        </div>
        {error && <div role="alert" className="mb-4 flex gap-2 rounded-lg border border-status-dangerBorder bg-status-dangerBg p-3 text-xs text-status-danger"><AlertCircle className="w-4 h-4 shrink-0" />{error}</div>}
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5"><label htmlFor="login-email" className="text-xs font-medium">Email</label><input id="login-email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} className="w-full h-10 px-3 bg-surface-subtle border border-border rounded-lg text-sm" /></div>
          <div className="space-y-1.5"><label htmlFor="login-password" className="text-xs font-medium">Password</label><input id="login-password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} className="w-full h-10 px-3 bg-surface-subtle border border-border rounded-lg text-sm" /></div>
          <Button type="submit" variant="primary" size="lg" disabled={loading} className="w-full">{loading ? <LoaderCircle className="w-4 h-4 animate-spin" /> : <LogIn className="w-4 h-4" />}Sign in</Button>
        </form>
        <p className="mt-5 text-center text-xs text-ink-secondary">New to ResearchMind? <Link href="/register" className="text-accent font-medium">Create an account</Link></p>
      </div>
    </main>
  );
}
