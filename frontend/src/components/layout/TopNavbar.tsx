'use client';

import React, { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Search,
  Bell,
  ChevronDown,
  BookOpen,
  FileSearch,
  GitCompare,
  Sparkles,
  Quote,
  ShieldCheck,
  FileText,
  MessageSquare,
  Settings,
  UploadCloud,
  Menu,
  X,
  Compass,
  FolderKanban,
  Bookmark,
  Home,
  CheckCircle2,
  LogOut,
} from 'lucide-react';
import { RESEARCH_DOMAINS } from '@/lib/domains';
import { getUserInitials } from '@/lib/user-profile';
import { sanitizeExternalUrl } from '@/lib/url-safety';
import { useAuthProfile } from '@/components/auth/AuthProfileProvider';
import { cn } from '@/lib/utils';

interface ResourceItem {
  label: string;
  description: string;
  href?: string;
  icon: React.ComponentType<{ className?: string }>;
  comingSoon?: boolean;
}

const PRIMARY_NAV = [
  { name: 'Home', href: '/dashboard', icon: Home },
  { name: 'Discover', href: '/discover', icon: Compass },
  { name: 'Workspace', href: '/projects', icon: FolderKanban },
  { name: 'Library', href: '/library', icon: Bookmark },
];

const RESOURCE_ITEMS: ResourceItem[] = [
  {
    label: 'PDF Analyzer',
    description: 'Parse multi-column PDFs into indexed sections',
    href: '/upload',
    icon: FileText,
  },
  {
    label: 'AI Research Assistant',
    description: 'Synthesize literature & query uploaded PDFs',
    href: '/chat',
    icon: MessageSquare,
  },
  {
    label: 'Citation Generator',
    description: 'Export BibTeX & copy formatted APA citations',
    href: '/library',
    icon: Quote,
  },
  {
    label: 'Literature Review',
    description: 'Automated thematic synthesis matrices',
    icon: FileSearch,
    comingSoon: true,
  },
  {
    label: 'Paper Comparison',
    description: 'Side-by-side methodology & metrics diff',
    icon: GitCompare,
    comingSoon: true,
  },
  {
    label: 'Research Gap Finder',
    description: 'Identify under-explored hypotheses',
    icon: Sparkles,
    comingSoon: true,
  },
  {
    label: 'DOI Verification',
    description: 'Dedicated Crossref registry lookup tool',
    icon: ShieldCheck,
    comingSoon: true,
  },
];

export const TopNavbar: React.FC = () => {
  const pathname = usePathname();
  const router = useRouter();

  const [searchQuery, setSearchQuery] = useState('');
  const [resourcesOpen, setResourcesOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);

  const navContainerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const { user, profile: authProfile, signOut } = useAuthProfile();
  const isAuthPage = pathname === '/login' || pathname === '/register';

  const profile = authProfile || {
    id: '',
    full_name: 'Researcher',
    username: '',
    email: user?.email || '',
    institution: '',
    primary_domain: 'computer_science_ai' as const,
    role: 'Researcher',
    avatar_url: null,
  };

  const displayName = profile.full_name.trim() || 'Researcher';
  const userInitials = getUserInitials(profile.full_name);
  const safeAvatarUrl = sanitizeExternalUrl(profile.avatar_url, { allowHttp: false });
  const userDomain =
    RESEARCH_DOMAINS[profile.primary_domain] || RESEARCH_DOMAINS.computer_science_ai;

  const closeAllMenus = () => {
    setResourcesOpen(false);
    setNotificationsOpen(false);
    setProfileOpen(false);
  };

  // Close menus on route change
  useEffect(() => {
    closeAllMenus();
    setMobileMenuOpen(false);
  }, [pathname]);

  // Outside click and keyboard Escape / Ctrl+K handling
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (navContainerRef.current && !navContainerRef.current.contains(e.target as Node)) {
        closeAllMenus();
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeAllMenus();
        setMobileMenuOpen(false);
        setMobileSearchOpen(false);
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchQuery.trim();
    if (!q) {
      router.push('/discover');
      return;
    }
    router.push(`/discover?q=${encodeURIComponent(q)}`);
    setMobileSearchOpen(false);
  };

  const isNavActive = (href: string) => {
    if (href === '/dashboard') {
      return pathname === '/dashboard' || pathname === '/';
    }
    return pathname === href || pathname?.startsWith(`${href}/`);
  };

  const isResourcesActive = pathname?.startsWith('/upload') || pathname?.startsWith('/chat');

  if (isAuthPage || !user) {
    return (
      <header className="sticky top-0 z-40 w-full bg-surface/95 backdrop-blur-sm border-b border-border">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
          <Link href="/login" className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-accent text-white flex items-center justify-center shadow-subtle shrink-0">
              <BookOpen className="w-4 h-4" />
            </div>
            <div className="flex items-center gap-1.5">
              <span className="font-semibold text-sm text-ink-primary tracking-tight">
                ResearchMind
              </span>
              <span className="text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded bg-accent-soft text-accent border border-accent-border">
                AI
              </span>
            </div>
          </Link>

          <div className="flex items-center gap-2 text-xs">
            <Link
              href="/login"
              className={cn(
                'px-3 py-1.5 rounded-lg font-medium transition-colors',
                pathname === '/login'
                  ? 'bg-surface-muted text-ink-primary'
                  : 'text-ink-secondary hover:text-ink-primary hover:bg-surface-subtle'
              )}
            >
              Sign In
            </Link>
            <Link
              href="/register"
              className="px-3 py-1.5 rounded-lg font-medium bg-accent text-white hover:bg-accent-hover transition-colors"
            >
              Register
            </Link>
          </div>
        </div>
      </header>
    );
  }

  return (
    <header
      ref={navContainerRef}
      className="sticky top-0 z-40 w-full bg-surface/95 backdrop-blur-sm border-b border-border"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
        {/* Left: Brand Logo */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            className="lg:hidden p-1.5 rounded-lg text-ink-secondary hover:text-ink-primary hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
            aria-label="Toggle navigation menu"
            aria-expanded={mobileMenuOpen}
          >
            {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>

          <Link
            href="/dashboard"
            className="flex items-center gap-2.5 group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 rounded-lg pr-1"
          >
            <div className="w-8 h-8 rounded-lg bg-accent text-white flex items-center justify-center shadow-subtle shrink-0">
              <BookOpen className="w-4 h-4" />
            </div>
            <div className="flex items-center gap-1.5">
              <span className="font-semibold text-sm text-ink-primary tracking-tight">
                ResearchMind
              </span>
              <span className="text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded bg-accent-soft text-accent border border-accent-border">
                AI
              </span>
            </div>
          </Link>
        </div>

        {/* Center: Primary Horizontal Navigation */}
        <nav
          aria-label="Primary Navigation"
          className="hidden lg:flex items-center gap-1"
        >
          {PRIMARY_NAV.map((item) => {
            const active = isNavActive(item.href);
            return (
              <Link
                key={item.name}
                href={item.href}
                className={cn(
                  'relative px-3 py-1.5 rounded-lg text-xs font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
                  active
                    ? 'text-ink-primary bg-surface-muted font-semibold'
                    : 'text-ink-secondary hover:text-ink-primary hover:bg-surface-subtle'
                )}
              >
                {item.name}
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-3 -bottom-[11px] h-[2px] rounded-full bg-accent"
                  />
                )}
              </Link>
            );
          })}

          {/* Resources Dropdown */}
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setResourcesOpen((prev) => !prev);
                setNotificationsOpen(false);
                setProfileOpen(false);
              }}
              aria-haspopup="menu"
              aria-expanded={resourcesOpen}
              className={cn(
                'relative inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
                resourcesOpen || isResourcesActive
                  ? 'text-ink-primary bg-surface-muted font-semibold'
                  : 'text-ink-secondary hover:text-ink-primary hover:bg-surface-subtle'
              )}
            >
              <span>Resources</span>
              <ChevronDown
                className={cn(
                  'w-3.5 h-3.5 text-ink-muted transition-transform duration-150',
                  resourcesOpen && 'rotate-180'
                )}
              />
              {isResourcesActive && (
                <span
                  aria-hidden="true"
                  className="absolute inset-x-3 -bottom-[11px] h-[2px] rounded-full bg-accent"
                />
              )}
            </button>

            {resourcesOpen && (
              <div
                role="menu"
                aria-label="Research Tools"
                className="absolute left-0 mt-2 w-80 rounded-xl bg-surface border border-border shadow-popover p-2 z-50"
              >
                <div className="px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                  Available Research Tools
                </div>
                <div className="space-y-0.5">
                  {RESOURCE_ITEMS.filter((r) => !r.comingSoon).map((item) => {
                    const Icon = item.icon;
                    return (
                      <Link
                        key={item.label}
                        href={item.href || '/dashboard'}
                        role="menuitem"
                        onClick={() => setResourcesOpen(false)}
                        className="flex items-start gap-2.5 p-2 rounded-lg hover:bg-surface-subtle transition-colors group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                      >
                        <div className="w-7 h-7 rounded-md bg-accent-soft text-accent flex items-center justify-center shrink-0 mt-0.5">
                          <Icon className="w-3.5 h-3.5" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-medium text-ink-primary group-hover:text-accent transition-colors">
                            {item.label}
                          </p>
                          <p className="text-[11px] text-ink-secondary truncate">
                            {item.description}
                          </p>
                        </div>
                      </Link>
                    );
                  })}
                </div>

                <div className="my-1.5 border-t border-border" />

                <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                  In Development
                </div>
                <div className="space-y-0.5">
                  {RESOURCE_ITEMS.filter((r) => r.comingSoon).map((item) => {
                    const Icon = item.icon;
                    return (
                      <div
                        key={item.label}
                        role="menuitem"
                        aria-disabled="true"
                        className="flex items-start justify-between gap-2 p-2 rounded-lg opacity-65 cursor-not-allowed"
                      >
                        <div className="flex items-start gap-2.5 min-w-0">
                          <div className="w-7 h-7 rounded-md bg-surface-muted text-ink-muted flex items-center justify-center shrink-0 mt-0.5">
                            <Icon className="w-3.5 h-3.5" />
                          </div>
                          <div className="min-w-0">
                            <p className="text-xs font-medium text-ink-primary">
                              {item.label}
                            </p>
                            <p className="text-[11px] text-ink-secondary truncate">
                              {item.description}
                            </p>
                          </div>
                        </div>
                        <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-surface-muted text-ink-secondary border border-border shrink-0 mt-0.5">
                          Soon
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </nav>

        {/* Right: Global Search, Notifications, Profile Dropdown */}
        <div className="flex items-center gap-2 shrink-0">
          {/* Desktop Global Search Input */}
          <form onSubmit={handleSearchSubmit} className="hidden md:block relative w-56 lg:w-64">
            <Search className="w-3.5 h-3.5 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search papers, DOIs..."
              aria-label="Global research search"
              className="w-full h-8 pl-8 pr-12 bg-surface-subtle border border-border rounded-lg text-xs text-ink-primary placeholder:text-ink-muted focus:outline-none focus:bg-surface focus:border-accent focus:ring-2 focus:ring-accent/15 transition-all"
            />
            <kbd className="hidden xl:inline-flex items-center px-1.5 py-0.5 text-[10px] font-mono text-ink-muted bg-surface border border-border rounded absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none">
              ⌘K
            </kbd>
          </form>

          {/* Mobile Search Toggle */}
          <button
            type="button"
            onClick={() => setMobileSearchOpen((prev) => !prev)}
            className="md:hidden p-1.5 rounded-lg text-ink-secondary hover:text-ink-primary hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
            aria-label="Search papers"
          >
            <Search className="w-4 h-4" />
          </button>

          {/* AI Chat Quick Trigger */}
          <Link
            href="/chat"
            className={cn(
              'hidden sm:inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg text-xs font-medium border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40',
              pathname === '/chat'
                ? 'bg-accent text-white border-accent'
                : 'bg-surface text-ink-primary border-border hover:bg-surface-subtle'
            )}
          >
            <MessageSquare className="w-3.5 h-3.5" />
            <span className="hidden xl:inline">AI Chat</span>
          </Link>

          {/* Notifications Popover */}
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setNotificationsOpen((prev) => !prev);
                setResourcesOpen(false);
                setProfileOpen(false);
              }}
              aria-label="Notifications"
              aria-expanded={notificationsOpen}
              className="relative p-1.5 rounded-lg text-ink-secondary hover:text-ink-primary hover:bg-surface-muted transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
            >
              <Bell className="w-4 h-4" />
              <span className="w-1.5 h-1.5 rounded-full bg-accent absolute top-1.5 right-1.5" />
            </button>

            {notificationsOpen && (
              <div
                role="dialog"
                aria-label="Notifications"
                className="absolute right-0 mt-2 w-72 rounded-xl bg-surface border border-border shadow-popover p-3 z-50 space-y-2.5"
              >
                <div className="flex items-center justify-between border-b border-border pb-2">
                  <span className="text-xs font-semibold text-ink-primary">Workspace Notices</span>
                  <span className="text-[10px] font-medium text-status-success bg-status-successBg border border-status-successBorder px-1.5 py-0.5 rounded">
                    Active
                  </span>
                </div>
                <div className="space-y-2 text-xs">
                  <div className="flex items-start gap-2 p-2 rounded-lg bg-surface-subtle border border-border">
                    <CheckCircle2 className="w-3.5 h-3.5 text-status-success shrink-0 mt-0.5" />
                    <div>
                      <p className="font-medium text-ink-primary">Integrity Guardrails On</p>
                      <p className="text-[11px] text-ink-secondary">
                        Crossref DOI verification &amp; [SUGGESTION] tagging enforced.
                      </p>
                    </div>
                  </div>
                  <div className="flex items-start gap-2 p-2 rounded-lg bg-surface-subtle border border-border">
                    <FileText className="w-3.5 h-3.5 text-accent shrink-0 mt-0.5" />
                    <div>
                      <p className="font-medium text-ink-primary">PyMuPDF Parser Ready</p>
                      <p className="text-[11px] text-ink-secondary">
                        Upload PDFs via Resources → PDF Analyzer.
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* User Profile & Settings Dropdown */}
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setProfileOpen((prev) => !prev);
                setResourcesOpen(false);
                setNotificationsOpen(false);
              }}
              aria-haspopup="menu"
              aria-expanded={profileOpen}
              className="flex items-center gap-2 pl-1 pr-2 py-1 rounded-lg hover:bg-surface-muted transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
            >
              {safeAvatarUrl ? (
                <img
                  src={safeAvatarUrl}
                  alt={displayName}
                  className="w-7 h-7 rounded-full object-cover border border-border"
                />
              ) : (
                <div className="w-7 h-7 rounded-full bg-accent-soft border border-accent-border text-accent flex items-center justify-center text-[11px] font-semibold">
                  {userInitials}
                </div>
              )}
              <ChevronDown className="w-3.5 h-3.5 text-ink-muted hidden sm:block" />
            </button>

            {profileOpen && (
              <div
                role="menu"
                aria-label="User Menu"
                className="absolute right-0 mt-2 w-60 rounded-xl bg-surface border border-border shadow-popover p-1.5 z-50"
              >
                <div className="px-2.5 py-2 border-b border-border mb-1">
                  <p className="text-xs font-semibold text-ink-primary truncate">
                    {displayName}
                  </p>
                  {profile.username && (
                    <p className="text-[11px] text-accent font-mono truncate">
                      @{profile.username}
                    </p>
                  )}
                  <p className="text-[11px] text-ink-secondary truncate">
                    {profile.role}
                  </p>
                  <p className="text-[10px] text-ink-muted mt-0.5 truncate">
                    {userDomain.label}
                  </p>
                </div>

                <Link
                  href="/chat"
                  role="menuitem"
                  onClick={() => setProfileOpen(false)}
                  className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs text-ink-primary hover:bg-surface-subtle transition-colors"
                >
                  <MessageSquare className="w-3.5 h-3.5 text-ink-secondary" />
                  <span>AI Research Chat</span>
                </Link>
                <Link
                  href="/upload"
                  role="menuitem"
                  onClick={() => setProfileOpen(false)}
                  className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs text-ink-primary hover:bg-surface-subtle transition-colors"
                >
                  <UploadCloud className="w-3.5 h-3.5 text-ink-secondary" />
                  <span>Upload PDF</span>
                </Link>
                <div className="my-1 border-t border-border" />
                <Link
                  href="/settings"
                  role="menuitem"
                  onClick={() => setProfileOpen(false)}
                  className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs text-ink-primary hover:bg-surface-subtle transition-colors"
                >
                  <Settings className="w-3.5 h-3.5 text-ink-secondary" />
                  <span>Settings &amp; Governance</span>
                </Link>
                <button
                  type="button"
                  role="menuitem"
                  onClick={async () => {
                    setProfileOpen(false);
                    await signOut();
                    router.replace('/login');
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs text-ink-primary hover:bg-surface-subtle transition-colors"
                >
                  <LogOut className="w-3.5 h-3.5 text-ink-secondary" />
                  <span>Logout</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Mobile Expandable Search Bar */}
      {mobileSearchOpen && (
        <div className="md:hidden px-4 pb-3 border-t border-border bg-surface">
          <form onSubmit={handleSearchSubmit} className="relative pt-2.5">
            <Search className="w-3.5 h-3.5 text-ink-muted absolute left-3 top-[19px] pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search papers, DOIs, or topics..."
              className="w-full h-9 pl-8 pr-4 bg-surface-subtle border border-border rounded-lg text-xs text-ink-primary placeholder:text-ink-muted focus:outline-none focus:border-accent"
              autoFocus
            />
          </form>
        </div>
      )}

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="lg:hidden border-t border-border bg-surface px-4 py-3 space-y-3">
          <div className="grid grid-cols-2 gap-1.5">
            {PRIMARY_NAV.map((item) => {
              const Icon = item.icon;
              const active = isNavActive(item.href);
              return (
                <Link
                  key={item.name}
                  href={item.href}
                  className={cn(
                    'flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium border transition-colors',
                    active
                      ? 'bg-accent-soft text-accent border-accent-border font-semibold'
                      : 'bg-surface text-ink-secondary border-border hover:text-ink-primary'
                  )}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{item.name}</span>
                </Link>
              );
            })}
          </div>

          <div className="pt-2 border-t border-border space-y-1.5">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted px-1">
              Resources
            </p>
            <div className="space-y-1">
              {RESOURCE_ITEMS.map((item) => {
                const Icon = item.icon;
                if (item.comingSoon) {
                  return (
                    <div
                      key={item.label}
                      className="flex items-center justify-between px-3 py-1.5 rounded-lg text-xs text-ink-muted opacity-70"
                    >
                      <span className="flex items-center gap-2">
                        <Icon className="w-3.5 h-3.5" />
                        {item.label}
                      </span>
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-surface-muted border border-border">
                        Soon
                      </span>
                    </div>
                  );
                }
                return (
                  <Link
                    key={item.label}
                    href={item.href || '/dashboard'}
                    className="flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium text-ink-primary hover:bg-surface-subtle"
                  >
                    <Icon className="w-3.5 h-3.5 text-accent" />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </header>
  );
};
