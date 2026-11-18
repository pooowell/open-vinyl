import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import Image from "next/image";
import Link from "next/link";
import { logout } from "./actions";
import { getAccount } from "@/lib/auth";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: "Vinyl Destination", template: "%s · Vinyl Destination" },
  description: "Scan your records, keep your collection, and compare it with friends.",
};

export const viewport: Viewport = { themeColor: "#0b0b0b", width: "device-width", initialScale: 1 };

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const account = await getAccount();
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">
        <header className="sticky top-0 z-20 border-b border-line bg-background/90 backdrop-blur">
          <nav className="mx-auto flex max-w-5xl items-center gap-4 px-4 py-3">
            <Link href={account ? "/collection" : "/"} className="shrink-0" aria-label="Vinyl Destination home">
              <Image src="/vinyl-destination-logo-transparent.png" alt="Vinyl Destination" width={96} height={56} priority className="h-9 w-auto" />
            </Link>
            {account?.handle ? (
              <>
                <div className="flex flex-1 items-center gap-1 text-sm">
                  <NavLink href="/collection">Collection</NavLink>
                  <NavLink href="/scan">Scan</NavLink>
                  <NavLink href="/friends">Friends</NavLink>
                </div>
                <form action={logout}>
                  <button className="text-sm text-secondary hover:text-foreground" title={`Signed in as @${account.handle}`}>
                    Sign out
                  </button>
                </form>
              </>
            ) : (
              <div className="flex flex-1 justify-end">
                {!account && <Link href="/login" className="btn-ghost">Sign in</Link>}
              </div>
            )}
          </nav>
        </header>
        <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-8">{children}</main>
        <footer className="mx-auto w-full max-w-5xl px-4 py-6 text-xs text-secondary">
          Catalog data from the Open Vinyl API (Discogs, MusicBrainz and Wikidata, CC0). Cover art from the Cover Art Archive.
        </footer>
      </body>
    </html>
  );
}

function NavLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className="rounded-full px-3 py-1.5 text-secondary hover:bg-raised hover:text-foreground">
      {children}
    </Link>
  );
}
