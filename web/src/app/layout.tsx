import type { Metadata } from "next";
import { GeistMono } from "geist/font/mono";
import { GeistPixelSquare } from "geist/font/pixel";
import { GeistSans } from "geist/font/sans";
import Link from "next/link";
import { LogoMark } from "@/components/logo";
import "./globals.css";
import { SmoothScroll } from "@/components/smooth-scroll";
import { VinylBackground } from "@/components/vinyl-background";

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

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${GeistSans.variable} ${GeistMono.variable} ${GeistPixelSquare.variable} h-full antialiased`}>
      <body className="relative isolate flex min-h-full flex-col">
        <SmoothScroll />
        <VinylBackground />
        <header className="border-b border-line bg-bg/70 backdrop-blur">
          <nav className="mx-auto flex max-w-6xl items-center gap-6 px-5 py-4 sm:px-8 font-mono text-sm">
            <Link href="/" className="flex flex-1 items-center gap-2 text-ink">
              <LogoMark />
              open vinyl
            </Link>
            <a href={DOCS} className="text-muted hover:text-ink">docs</a>
          </nav>
        </header>
        <main className="flex-1">{children}</main>
        <footer className="border-t border-line">
          <p className="mx-auto max-w-6xl px-5 py-6 sm:px-8 text-center font-mono text-xs text-faint">
            © 2026 open vinyl · <Link href="/terms" className="hover:text-ink">terms</Link>
          </p>
        </footer>
      </body>
    </html>
  );
}
