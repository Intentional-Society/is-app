import "./globals.css";

import type { Metadata } from "next";
import { Gudea, Ovo } from "next/font/google";

import { AuthProvider } from "@/components/auth-provider";
import { LegacyBrowserNotice } from "@/components/legacy-browser-notice";
import { NavigationHistory } from "@/components/navigation-history";
import { QueryProvider } from "@/components/query-provider";
import { SiteHeader } from "@/components/site-header";
import { ThemeScript } from "@/components/theme-script";
import { UpdateBanner } from "@/components/update-banner";
import { loadMe } from "@/lib/api-server";
import { getServerUser } from "@/lib/supabase/server-user";
import { cn } from "@/lib/utils";

const gudea = Gudea({
  subsets: ["latin"],
  weight: ["400", "700"],
  style: ["normal", "italic"],
  variable: "--font-gudea",
});

const ovo = Ovo({
  subsets: ["latin"],
  weight: "400",
  variable: "--font-ovo",
});

// Noindex by default; the public pages (/, /signin, /signup) opt back in. Page
// titles get an "IS Web: " prefix, and a page without one gets title.default.
export const metadata: Metadata = {
  title: {
    template: "IS Web: %s",
    default: "Intentional Society Web App",
  },
  description: "The IS Web App — for the member network of Intentional Society",
  robots: { index: false, follow: false },
  openGraph: {
    title: "Intentional Society Web App",
    description: "The IS Web App — for the member network of Intentional Society",
    url: "https://app.intentionalsociety.org",
    siteName: "Intentional Society Web App",
    type: "website",
  },
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const user = await getServerUser();
  const me = user ? await loadMe() : null;

  return (
    // suppressHydrationWarning: ThemeScript adds .dark to <html> before
    // React hydrates, so the class attribute legitimately differs from
    // the server-rendered markup. Scoped to this element only.
    <html lang="en" className={cn("font-sans", gudea.variable, ovo.variable)} suppressHydrationWarning>
      <head>
        <ThemeScript />
      </head>
      <body className="antialiased">
        <LegacyBrowserNotice />
        <AuthProvider initialUser={user}>
          <QueryProvider>
            <NavigationHistory />
            <SiteHeader
              displayName={me?.profile?.displayName ?? null}
              isAdmin={me?.profile?.isAdmin ?? false}
              isIvParticipant={me?.isIvParticipant ?? false}
            />
            {children}
            <UpdateBanner />
          </QueryProvider>
        </AuthProvider>
      </body>
    </html>
  );
}
