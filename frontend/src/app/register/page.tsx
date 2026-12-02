'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { BookOpen, UserPlus, AlertCircle, LoaderCircle, CheckCircle2 } from 'lucide-react';
import { supabase } from '@/lib/supabase-browser';
import { DOMAIN_LIST } from '@/lib/domains';
import { ResearchDomain } from '@/lib/types';
import { Button } from '@/components/ui/Button';

export default function RegisterPage() {
  const router = useRouter();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [domain, setDomain] = useState<ResearchDomain>('computer_science_ai');
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const validatePassword = (value: string) => {
    if (value.length < 8) return 'Password must be at least 8 characters.';
    if (!/[A-Z]/.test(value)) return 'Password must include an uppercase letter.';
    if (!/[a-z]/.test(value)) return 'Password must include a lowercase letter.';
    if (!/[0-9]/.test(value)) return 'Password must include a number.';
    return null;
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setSuccess(null);

    if (!fullName.trim()) return setError('Full name is required.');
    const passwordError = validatePassword(password);
    if (passwordError) return setError(passwordError);
    if (password !== confirmPassword) return setError('Passwords do not match.');
    if (!supabase) return setError('Supabase is not configured. Add the public Supabase environment variables.');

    setLoading(true);
    const { data, error: signUpError } = await supabase.auth.signUp({
      email: email.trim(),
      password,
      options: { data: { full_name: fullName.trim(), primary_domain: domain, academic_role: 'researcher' } },
    });
    setLoading(false);

    if (signUpError) {
      setError(signUpError.message);
      return;
    }

    if (data.session) {
      router.replace('/dashboard');
      return;
    }

    setSuccess('Account created. Check your email to confirm your address before signing in.');
  };

  return (
    <main className="min-h-screen flex items-center justify-center px-4 py-10 bg-canvas">
      <div className="w-full max-w-lg bg-surface border border-border rounded-2xl p-6 shadow-popover">
        <div className="flex items-center gap-3 mb-6"><div className="w-10 h-10 rounded-xl bg-accent text-white flex items-center justify-center"><BookOpen className="w-5 h-5" /></div><div><h1 className="text-lg font-semibold">Create your ResearchMind account</h1><p className="text-xs text-ink-secondary">Join a private, multi-domain research workspace</p></div></div>
        {error && <div role="alert" className="mb-4 flex gap-2 rounded-lg border border-status-dangerBorder bg-status-dangerBg p-3 text-xs text-status-danger"><AlertCircle className="w-4 h-4 shrink-0" />{error}</div>}
        {success && <div role="status" className="mb-4 flex gap-2 rounded-lg border border-status-successBorder bg-status-successBg p-3 text-xs text-status-success"><CheckCircle2 className="w-4 h-4 shrink-0" />{success}</div>}
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5"><label htmlFor="register-name" className="text-xs font-medium">Full name</label><input id="register-name" autoComplete="name" required value={fullName} onChange={(e) => setFullName(e.target.value)} className="w-full h-10 px-3 bg-surface-subtle border border-border rounded-lg text-sm" /></div>
            <div className="space-y-1.5"><label htmlFor="register-email" className="text-xs font-medium">Email</label><input id="register-email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} className="w-full h-10 px-3 bg-surface-subtle border border-border rounded-lg text-sm" /></div>
          </div>
          <div className="space-y-1.5"><label htmlFor="register-domain" className="text-xs font-medium">Primary research domain</label><select id="register-domain" value={domain} onChange={(e) => setDomain(e.target.value as ResearchDomain)} className="w-full h-10 px-3 bg-surface-subtle border border-border rounded-lg text-sm">{DOMAIN_LIST.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select></div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5"><label htmlFor="register-password" className="text-xs font-medium">Password</label><input id="register-password" type="password" autoComplete="new-password" required value={password} onChange={(e) => setPassword(e.target.value)} className="w-full h-10 px-3 bg-surface-subtle border border-border rounded-lg text-sm" /></div>
            <div className="space-y-1.5"><label htmlFor="register-confirm" className="text-xs font-medium">Confirm password</label><input id="register-confirm" type="password" autoComplete="new-password" required value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} className="w-full h-10 px-3 bg-surface-subtle border border-border rounded-lg text-sm" /></div>
          </div>
          <p className="text-[11px] text-ink-muted">Use at least 8 characters with uppercase, lowercase, and a number.</p>
          <Button type="submit" variant="primary" size="lg" disabled={loading} className="w-full">{loading ? <LoaderCircle className="w-4 h-4 animate-spin" /> : <UserPlus className="w-4 h-4" />}Create account</Button>
        </form>
        <p className="mt-5 text-center text-xs text-ink-secondary">Already have an account? <Link href="/login" className="text-accent font-medium">Sign in</Link></p>
      </div>
    </main>
  );
}
