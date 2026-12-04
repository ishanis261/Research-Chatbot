import type { Metadata } from "next";
import "./globals.css";
import { TopNavbar } from "@/components/layout/TopNavbar";
import { FloatingChatWidget } from "@/components/chat/FloatingChatWidget";
import { AuthProfileProvider } from '@/components/auth/AuthProfileProvider';

export const metadata: Metadata = {
  title: "ResearchMind AI — Academic Intelligence & Discovery Platform",
  description:
    "Multidisciplinary AI research platform across engineering, medicine, biotech, CS, agriculture, science, and humanities.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-canvas text-ink-primary flex flex-col antialiased">
        <AuthProfileProvider>
          <TopNavbar />
          <main className="flex-1 w-full">
            {children}
          </main>
          <FloatingChatWidget />
        </AuthProfileProvider>
      </body>
    </html>
  );
}
