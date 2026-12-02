'use client';

import React, { useState, useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { Bot, X } from 'lucide-react';
import { useAuth } from '@/components/auth/AuthProvider';
import { ResearchChatWorkspace } from './ResearchChatWorkspace';

export const FloatingChatWidget: React.FC = () => {
  const pathname = usePathname();
  const { user, loading } = useAuth();
  const [isOpen, setIsOpen] = useState(false);

  // Close with Escape when widget is open
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen]);

  // Hide on auth routes, /chat full workspace, or while unauthenticated
  if (
    loading ||
    !user ||
    pathname === '/chat' ||
    pathname === '/login' ||
    pathname === '/register'
  ) {
    return null;
  }

  return (
    <div className="fixed bottom-4 right-4 sm:bottom-6 sm:right-6 z-50 flex flex-col items-end gap-3">
      {/* Floating Chat Panel */}
      {isOpen && (
        <div
          role="dialog"
          aria-label="ResearchMind AI Assistant"
          className="w-[calc(100vw-2rem)] sm:w-[420px] md:w-[450px] h-[min(78vh,620px)] rounded-2xl border border-border bg-canvas shadow-popover overflow-hidden transition-all duration-200 origin-bottom-right"
        >
          <ResearchChatWorkspace
            variant="widget"
            onMinimize={() => setIsOpen(false)}
            onClose={() => setIsOpen(false)}
          />
        </div>
      )}

      {/* Bottom-Right Launcher Button */}
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        aria-label={isOpen ? 'Minimize ResearchMind AI chat' : 'Open ResearchMind AI chat'}
        aria-expanded={isOpen}
        className="group relative inline-flex items-center justify-center w-12 h-12 sm:w-14 sm:h-14 rounded-full bg-accent hover:bg-accent-hover text-white shadow-popover border border-accent-hover transition-transform duration-150 hover:scale-[1.03] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
      >
        {isOpen ? (
          <X className="w-5 h-5" />
        ) : (
          <Bot className="w-5 h-5" />
        )}
        {!isOpen && (
          <span
            aria-hidden="true"
            className="w-2.5 h-2.5 rounded-full bg-status-success border-2 border-surface absolute -top-0.5 -right-0.5"
          />
        )}
      </button>
    </div>
  );
};
