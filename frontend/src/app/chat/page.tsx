'use client';

import React, { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { ResearchChatWorkspace } from '@/components/chat/ResearchChatWorkspace';
import { LoadingSkeleton } from '@/components/ui/LoadingSkeleton';

function ChatPageContent() {
  const searchParams = useSearchParams();
  const docParam = searchParams.get('doc');

  return <ResearchChatWorkspace variant="page" initialDocId={docParam} />;
}

export default function ChatPage() {
  return (
    <Suspense
      fallback={
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6">
          <LoadingSkeleton count={3} />
        </div>
      }
    >
      <ChatPageContent />
    </Suspense>
  );
}
