import type { Metadata, Viewport } from "next";
import { GeistMono } from "geist/font/mono";
import { GeistSans } from "geist/font/sans";
import { Grenze_Gotisch } from "next/font/google";
import "./globals.css";

const grenzeGotisch = Grenze_Gotisch({
  variable: "--font-grenze-gotisch",
  subsets: ["latin"],
  weight: ["600", "700", "800"],
});

const SITE_TITLE = "open vinyl — vinyl record api";
const SITE_DESCRIPTION =
  "Free vinyl record API. Look up any vinyl record by barcode, catalog number, ISRC, or artist across 8.1 million pressings. REST, MCP server for AI agents, and a CLI.";

export const metadata: Metadata = {
  metadataBase: new URL("https://openvinyl.dev"),
  title: { default: SITE_TITLE, template: "%s · open vinyl" },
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

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      className={`${GeistSans.variable} ${GeistMono.variable} ${grenzeGotisch.variable} h-full antialiased`}
    >
      <body className="flex min-h-full flex-col overflow-x-clip bg-background text-foreground">{children}</body>
    </html>
  );
}
