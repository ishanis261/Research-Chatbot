'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useState } from 'react';
import {
  BookOpen, Bookmark, ChevronRight, Compass, FileText, FolderKanban,
  Home, LogOut, Menu, MessageSquare, Plus, Search, Settings, Sparkles, X,
} from 'lucide-react';
import { useAuthProfile } from '@/components/auth/AuthProfileProvider';
import { getUserInitials } from '@/lib/user-profile';
import { cn } from '@/lib/utils';

const sections = [
  { label: 'OVERVIEW', items: [{ label: 'Home', href: '/dashboard', icon: Home }, { label: 'Discover', href: '/discover', icon: Compass }] },
  { label: 'YOUR RESEARCH', items: [{ label: 'Workspaces', href: '/projects', icon: FolderKanban }, { label: 'Library', href: '/library', icon: Bookmark }, { label: 'PDF analysis', href: '/upload', icon: FileText }, { label: 'Research chat', href: '/chat', icon: MessageSquare }] },
];

export const TopNavbar = () => {
  const pathname = usePathname();
  const router = useRouter();
  const { user, profile, signOut } = useAuthProfile();
  const [mobileOpen, setMobileOpen] = useState(false);
  const authPage = pathname === '/login' || pathname === '/register';
  const loggedIn = Boolean(user);
  const name = profile?.full_name?.trim() || user?.email?.split('@')[0] || 'Researcher';
  const initial = getUserInitials(name);

  const handleSignOut = async () => {
    await signOut();
    router.push('/login');
  };

  if (!loggedIn || authPage) {
    return (
      <header className="auth-header">
        <Link href="/login" className="brand-lockup"><span className="brand-mark"><BookOpen size={17} /></span><span>ResearchMind</span><span className="brand-ai">FIELDNOTES</span></Link>
        <div className="auth-links"><Link href="/login">Sign in</Link><Link className="auth-join" href="/register">Create account <ChevronRight size={14} /></Link></div>
      </header>
    );
  }

  return (
    <>
      <header className="mobile-topbar">
        <button type="button" className="mobile-menu-button" onClick={() => setMobileOpen(!mobileOpen)} aria-label={mobileOpen ? 'Close navigation' : 'Open navigation'}>{mobileOpen ? <X size={20} /> : <Menu size={20} />}</button>
        <Link href="/dashboard" className="brand-lockup"><span className="brand-mark"><BookOpen size={16} /></span><span>ResearchMind</span></Link>
        <Link href="/settings" className="mobile-avatar" aria-label="Profile settings">{initial}</Link>
      </header>
      {mobileOpen && <button aria-label="Close navigation" className="rail-scrim" onClick={() => setMobileOpen(false)} />}
      <aside className={cn('app-sidebar', mobileOpen && 'is-open')}>
        <Link href="/dashboard" className="brand-lockup sidebar-brand" onClick={() => setMobileOpen(false)}>
          <span className="brand-mark"><BookOpen size={17} /></span><span>ResearchMind</span>
          <span className="brand-ai">FIELDNOTES</span>
        </Link>
        <div className="sidebar-context"><span className="context-kicker">YOUR RESEARCH DESK</span><span className="context-line"><span className="context-dot" />Workspace is ready</span></div>
        <nav className="sidebar-nav" aria-label="Main navigation">
          {sections.map((section) => <div className="nav-section" key={section.label}>
            <p className="nav-section-label">{section.label}</p>
            {section.items.map(({ label, href, icon: Icon }) => {
              const active = pathname === href || (href !== '/dashboard' && pathname?.startsWith(`${href}/`));
              return <Link key={href} href={href} onClick={() => setMobileOpen(false)} className={cn('sidebar-link', active && 'active')}><Icon size={17} strokeWidth={1.8} /><span>{label}</span>{active && <span className="nav-active-mark" />}</Link>;
            })}
          </div>)}
        </nav>
        <div className="sidebar-spacer" />
        <Link href="/projects?new=1" onClick={() => setMobileOpen(false)} className="sidebar-create"><span><Plus size={16} /></span><span><strong>New workspace</strong><small>Start a research thread</small></span><ChevronRight size={15} /></Link>
        <div className="sidebar-bottom">
          <Link href="/settings" onClick={() => setMobileOpen(false)} className={cn('sidebar-link settings-link', pathname === '/settings' && 'active')}><Settings size={17} /><span>Settings</span></Link>
          <div className="profile-row"><span className="profile-avatar">{initial}</span><span className="profile-copy"><strong>{name}</strong><small>{profile?.primary_domain?.replaceAll('_', ' ') || 'Researcher'}</small></span><button type="button" className="signout-button" onClick={handleSignOut} title="Sign out" aria-label="Sign out"><LogOut size={16} /></button></div>
        </div>
      </aside>
      <div className="workspace-topline">
        <div className="topline-breadcrumb"><span>RESEARCHMIND</span><span className="breadcrumb-slash">/</span><strong>{pathname === '/dashboard' ? 'Home' : pathname?.split('/').filter(Boolean).pop()?.replace(/-/g, ' ')}</strong></div>
        <form className="topline-search" onSubmit={(event) => { event.preventDefault(); const value = new FormData(event.currentTarget).get('q')?.toString().trim(); router.push(value ? `/discover?q=${encodeURIComponent(value)}` : '/discover'); }}><Search size={15} /><input aria-label="Search research" name="q" placeholder="Search papers, topics, or DOIs" /><kbd>⌘ K</kbd></form>
        <Link href="/chat" className="topline-assistant"><Sparkles size={15} /><span>Ask ResearchMind</span></Link>
      </div>
    </>
  );
};
