import type { Metadata } from "next";
import { GeistMono } from "geist/font/mono";
import { GeistSans } from "geist/font/sans";
import Link from "next/link";
import { BackToTop } from "@/components/back-to-top";
import { ExternalIcon } from "@/components/external-icon";
import { LogoMark } from "@/components/logo";
import "./globals.css";
import { SmoothScroll } from "@/components/smooth-scroll";

export const metadata: Metadata = {
  metadataBase: new URL("https://openvinyl.dev"),
  title: { default: "Open Vinyl: Free Vinyl Record API and Barcode Lookup", template: "%s · Open Vinyl" },
  description:
    "Free vinyl record API. Look up any vinyl record by barcode, catalog number or artist across 8.1 million pressings. REST, MCP server for AI agents, and a CLI.",
  keywords: ["vinyl record api", "vinyl barcode lookup", "record collection api", "discogs data", "music catalog api",
             "vinyl pressings", "mcp server"],
  alternates: { canonical: "/" },
  openGraph: {
    type: "website",
    url: "https://openvinyl.dev",
    siteName: "Open Vinyl",
    title: "Open Vinyl: Free Vinyl Record API",
    description: "Look up any vinyl record by barcode, catalog number or artist. REST, MCP and CLI.",
  },
  twitter: { card: "summary", title: "Open Vinyl: Free Vinyl Record API",
             description: "Look up any vinyl record by barcode, catalog number or artist." },
};

const DOCS = process.env.DOCS_URL ?? "https://docs.openvinyl.dev";
const EMAIL = "hello@openvinyl.dev";

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${GeistSans.variable} ${GeistMono.variable} h-full antialiased`}>
      <body className="relative isolate flex min-h-full flex-col">
        <SmoothScroll />
        <div className="backdrop" aria-hidden="true" />
        <header className="sticky top-0 z-50 border-b border-white/[0.06] bg-bg/85 backdrop-blur-md">
          <nav className="mx-auto flex max-w-6xl items-center gap-6 px-5 py-3.5 sm:px-8">
            <Link href="/" className="flex flex-1 items-center gap-2.5 font-medium tracking-tight text-ink">
              <LogoMark className="h-5 w-5" />
              open vinyl
            </Link>
            <div className="hidden items-center gap-7 text-sm text-muted md:flex">
              <Link href="/#features" className="hover:text-ink">Features</Link>
              <Link href="/#catalog" className="hover:text-ink">Catalog</Link>
              <Link href="/#spotlight" className="hover:text-ink">Spotlight</Link>
            </div>
            <div className="flex flex-1 justify-end">
              <a href={DOCS} className="inline-flex items-center gap-1.5 text-sm font-medium text-ink transition hover:text-muted">Read the docs <ExternalIcon className="h-3.5 w-3.5" /></a>
            </div>
          </nav>
        </header>
        <main className="flex-1">{children}</main>
        <footer className="border-t border-white/[0.06]">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-6 gap-y-3 px-5 py-8 text-sm text-faint sm:px-8">
            <div className="grid gap-1">
              <p className="flex items-center gap-2"><LogoMark className="h-4 w-4" /> © 2026 Open Vinyl · <a href={`mailto:${EMAIL}`} className="hover:text-ink">{EMAIL}</a></p>
              <p className="text-xs">Not affiliated with Discogs, MusicBrainz or Wikidata. Cover art © its rights holders.</p>
            </div>
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
              <BackToTop />
              <a href={`mailto:${EMAIL}?subject=Problem%20report`} className="hover:text-ink">Report a problem</a>
              <a href={DOCS} className="hover:text-ink">Docs</a>
              <Link href="/privacy" className="hover:text-ink">Privacy</Link>
              <Link href="/terms" className="hover:text-ink">Terms</Link>
            </div>
          </div>
        </footer>
      </body>
    </html>
  );
}
