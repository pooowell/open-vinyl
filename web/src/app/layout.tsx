import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import Link from "next/link";
import { getDeveloper } from "@/lib/auth";
import { logout } from "./actions";
import "./globals.css";

const sans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const mono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: "Open Vinyl: the open catalog of vinyl records", template: "%s · Open Vinyl" },
  description: "8.1 million vinyl pressings in 3.9 million albums, from open data. Identify records by barcode, code or cover photo.",
};

const DOCS = process.env.DOCS_URL ?? "https://docs.openvinyl.dev";

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const dev = await getDeveloper();
  return (
    <html lang="en" className={`${sans.variable} ${mono.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">
        <header className="border-b border-line">
          <nav className="mx-auto flex max-w-5xl items-center gap-6 px-4 py-4">
            <Link href="/" className="flex items-center gap-2 font-semibold">
              <svg viewBox="0 0 32 32" className="h-6 w-6" aria-hidden="true">
                <circle cx="16" cy="16" r="15" fill="currentColor" />
                <circle cx="16" cy="16" r="5" fill="var(--accent)" />
                <circle cx="16" cy="16" r="1.2" fill="var(--bg)" />
              </svg>
              Open Vinyl
            </Link>
            <div className="flex flex-1 items-center gap-5 text-sm text-muted">
              <a href={DOCS} className="hover:text-ink">Docs</a>
              <Link href="/#pricing" className="hover:text-ink">Pricing</Link>
            </div>
            {dev ? (
              <div className="flex items-center gap-3 text-sm">
                <Link href="/dashboard" className="btn-ghost">Dashboard</Link>
                <form action={logout}><button className="text-muted hover:text-ink">Sign out</button></form>
              </div>
            ) : (
              <div className="flex items-center gap-3 text-sm">
                <Link href="/login" className="text-muted hover:text-ink">Sign in</Link>
                <Link href="/login?next=/dashboard" className="btn-primary">Get an API key</Link>
              </div>
            )}
          </nav>
        </header>
        <main className="flex-1">{children}</main>
        <footer className="border-t border-line">
          <div className="mx-auto flex max-w-5xl flex-wrap gap-x-6 gap-y-2 px-4 py-6 text-xs text-muted">
            <span>Data: Discogs, MusicBrainz and Wikidata (CC0). Cover images are linked from the Cover Art Archive.</span>
            <a href={DOCS} className="hover:text-ink">Docs</a>
            <a href="https://github.com/pooowell/open-vinyl" className="hover:text-ink">GitHub</a>
          </div>
        </footer>
      </body>
    </html>
  );
}
