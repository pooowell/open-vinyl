import type { Metadata, Viewport } from "next";
import { GeistMono } from "geist/font/mono";
import { GeistSans } from "geist/font/sans";
import { Grenze_Gotisch } from "next/font/google";
import Link from "next/link";
import { ExternalIcon } from "@/components/external-icon";
import { LogoMark } from "@/components/logo";
import "./globals.css";

const grenzeGotisch = Grenze_Gotisch({
  variable: "--font-grenze-gotisch",
  subsets: ["latin"],
  weight: ["600", "700", "800"],
});

const SITE_TITLE = "Open Vinyl — Free Vinyl Record API & Barcode Lookup";
const SITE_DESCRIPTION =
  "Free vinyl record API. Look up any vinyl record by barcode, catalog number, ISRC, or artist across 8.1 million pressings. REST, MCP server for AI agents, and a CLI.";

export const metadata: Metadata = {
  metadataBase: new URL("https://openvinyl.dev"),
  title: { default: SITE_TITLE, template: "%s · Open Vinyl" },
  description: SITE_DESCRIPTION,
  keywords: [
    "vinyl record api",
    "vinyl barcode lookup",
    "record collection api",
    "discogs data",
    "music catalog api",
    "vinyl pressings",
    "mcp server",
  ],
  alternates: { canonical: "/" },
  openGraph: {
    type: "website",
    url: "https://openvinyl.dev",
    siteName: "Open Vinyl",
    title: SITE_TITLE,
    description: "Look up any vinyl record by barcode, catalog number, or artist. REST, MCP, and CLI.",
  },
  twitter: {
    card: "summary_large_image",
    title: SITE_TITLE,
    description: "Look up any vinyl record by barcode, catalog number, or artist. REST, MCP, and CLI.",
  },
};

export const viewport: Viewport = {
  themeColor: "#0b0b0b",
  width: "device-width",
  initialScale: 1,
};

const DOCS = process.env.DOCS_URL ?? "https://docs.openvinyl.dev";
const EMAIL = "hello@openvinyl.dev";

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${GeistSans.variable} ${GeistMono.variable} ${grenzeGotisch.variable} h-full antialiased`}
    >
      <body className="flex min-h-full flex-col overflow-x-clip bg-background text-foreground">
        <header className="sticky top-0 z-50 border-b border-line bg-background">
          <nav className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-5 py-3.5 sm:px-8">
            <Link
              href="/"
              className="inline-flex items-center text-foreground transition-opacity hover:opacity-80"
              aria-label="Open Vinyl home"
            >
              <LogoMark className="h-8 w-8" />
            </Link>
            <a
              href={DOCS}
              className="inline-flex items-center gap-1.5 text-sm font-medium text-foreground transition-colors hover:text-secondary"
            >
              Read the docs <ExternalIcon className="h-3.5 w-3.5" />
            </a>
          </nav>
        </header>

        <main className="flex-1 overflow-x-clip">{children}</main>

        <footer className="border-t border-line bg-background">
          <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-x-6 gap-y-3 px-5 py-8 text-xs text-secondary sm:px-8">
            <div className="grid gap-1">
              <p>
                © 2026{" "}
                <a
                  href="https://tinyportal.studio"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-foreground/85 hover:text-foreground hover:underline"
                >
                  Tiny Portal LLC
                </a>{" "}
                ·{" "}
                <a href={`mailto:${EMAIL}`} className="hover:text-foreground hover:underline">
                  {EMAIL}
                </a>
              </p>
              <p className="text-faint">
                Not affiliated with Discogs or MusicBrainz. Cover art © its rights holders.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
              <a href={DOCS} className="hover:text-foreground hover:underline">
                Docs
              </a>
              <Link href="/privacy" className="hover:text-foreground hover:underline">
                Privacy
              </Link>
              <Link href="/terms" className="hover:text-foreground hover:underline">
                Terms
              </Link>
            </div>
          </div>
        </footer>
      </body>
    </html>
  );
}
