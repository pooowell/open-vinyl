"use client";
import Link from "next/link";
import { Compass, Disc3, Library, Radio, UserRound } from "lucide-react";
export default function SocialShell({
  username,
  active,
  children,
}: {
  username?: string;
  active: "profile" | "feed" | "settings";
  children: React.ReactNode;
}) {
  const links = [
    { href: "/feed", label: "Feed", Icon: Radio, current: active === "feed" },
    { href: "/?view=discover", label: "Discover", Icon: Compass },
    { href: "/", label: "Collection", Icon: Library },
    {
      href: username ? `/u/${username}` : "/signin",
      label: username ? "Profile" : "Sign in",
      Icon: UserRound,
      current: active === "profile" || active === "settings",
    },
  ];
  return (
    <div className="social-shell">
      <header className="social-header">
        <Link href="/" className="brand">
          <Disc3 size={23} />
          <span>
            VINYL <br />
            DESTINATION
          </span>
        </Link>
        <nav className="social-nav" aria-label="Main navigation">
          {links.map(({ href, label, Icon, current }) => (
            <Link
              key={label}
              href={href}
              aria-current={current ? "page" : undefined}
            >
              <Icon size={18} />
              <span>{label}</span>
            </Link>
          ))}
        </nav>
        {!username && (
          <Link href="/signin?signup=1" className="button primary join-button">
            Join
          </Link>
        )}
      </header>
      <main className="social-main">{children}</main>
      <footer className="social-footer">
        VINYL DESTINATION{" "}
        <span>
          Album data provided by{" "}
          <a href="https://www.discogs.com/" target="_blank" rel="noreferrer">
            Discogs ↗
          </a>{" "}
          · Alternate artwork:{" "}
          <a
            href="https://coverartarchive.org/"
            target="_blank"
            rel="noreferrer"
          >
            Cover Art Archive ↗
          </a>
        </span>
      </footer>
    </div>
  );
}
