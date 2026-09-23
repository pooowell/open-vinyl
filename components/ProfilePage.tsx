"use client";
import { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowUpRight,
  Disc3,
  Lock,
  Settings,
  Speaker,
  Star,
} from "lucide-react";
import SocialShell from "@/components/SocialShell";
import ShareButton from "@/components/ShareButton";
import { SocialLibrary, SocialActions } from "@/components/SocialLibrary";
import { Cover } from "@/components/RecordCard";
import { apiRequest } from "@/lib/library-client";
import { discogsLink, spotifyLink } from "@/lib/library";
import type { Profile, PublicRecord } from "@/lib/social";
export function Rating({ value }: { value: number }) {
  return value > 0 ? (
    <span className="public-rating" aria-label={`${value} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Star
          key={n}
          size={13}
          fill={n <= value ? "currentColor" : "none"}
          strokeWidth={1.4}
        />
      ))}
    </span>
  ) : null;
}
export function ProfileAvatar({ src, name }: { src?: string; name: string }) {
  return (
    <span className="profile-avatar">
      {src ? (
        <Image src={src} alt="" fill sizes="80px" />
      ) : (
        name.slice(0, 1).toUpperCase()
      )}
    </span>
  );
}
function Setup({ profile }: { profile: Profile }) {
  return (
    <section className="profile-setup">
      <h2>Setup</h2>
      <div className="setup-pair">
        {(["turntable", "speakers"] as const).map((kind) => (
          <div className="setup-item" key={kind}>
            <div className="setup-photo">
              {profile.media[kind] ? (
                <Image
                  src={profile.media[kind]!}
                  alt={`${profile[kind].model || kind} setup`}
                  fill
                  sizes="(max-width: 760px) 100px, 160px"
                />
              ) : kind === "turntable" ? (
                <Disc3 size={38} strokeWidth={1} />
              ) : (
                <Speaker size={38} strokeWidth={1} />
              )}
            </div>
            <div>
              <span className="eyebrow">
                {kind === "turntable" ? "Turntable" : "Speakers"}
              </span>
              {profile[kind].model ? (
                <>
                  <p>{profile[kind].model}</p>
                  {profile[kind].url && (
                    <a
                      href={profile[kind].url}
                      className="text-button"
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Product info <ArrowUpRight size={12} />
                    </a>
                  )}
                </>
              ) : profile.isSelf ? (
                <Link href="/settings" className="text-button">
                  Add {kind}
                </Link>
              ) : (
                <p className="muted">Not added</p>
              )}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
export default function ProfilePage({
  initial,
  viewer,
  recordId,
}: {
  initial: Profile;
  viewer?: string;
  recordId?: string;
}) {
  const router = useRouter();
  const [profile, setProfile] = useState(initial),
    [view, setView] = useState<"owned" | "wanted">("owned"),
    [query, setQuery] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const path = `/u/${profile.username}`;
  const record = recordId
    ? profile.records.find((r) => r.id === recordId)
    : undefined;
  async function follow() {
    setBusy(true);
    setError("");
    try {
      await apiRequest("/api/social", {
        kind: "follow",
        username: profile.username,
        following: !profile.following,
      });
      setProfile((p) => ({
        ...p,
        following: !p.following,
        followers: p.followers + (p.following ? -1 : 1),
      }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function block() {
    setBusy(true);
    try {
      await apiRequest("/api/social", {
        kind: "block",
        username: profile.username,
        blocked: true,
      });
      router.push("/feed");
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  const records = profile.records.filter(
    (r) =>
      r[view] &&
      `${r.catalog.artist} ${r.catalog.title}`
        .toLowerCase()
        .includes(query.toLowerCase()),
  );
  return (
    <SocialShell username={viewer} active="profile">
      <SocialLibrary
        username={viewer}
        onSaved={
          profile.isSelf
            ? (saved) => {
                setProfile((current) => ({
                  ...current,
                  records: current.records.map((record) =>
                    record.catalog.id === saved.id
                      ? { ...record, owned: saved.owned, wanted: saved.wanted }
                      : record,
                  ),
                }));
              }
            : undefined
        }
      >
        {record ? (
          <>
            <Link href={path} className="text-button">
              <ArrowLeft size={15} /> @{profile.username}’s collection
            </Link>
            <PublicRecordView record={record} profile={profile} />
          </>
        ) : (
          <>
            <header className="profile-heading">
              <div className="profile-identity">
                <ProfileAvatar
                  src={profile.media.avatar}
                  name={profile.displayName || profile.username}
                />
                <div>
                  <h1>{profile.displayName || profile.username}</h1>
                  <p className="muted">@{profile.username}</p>
                </div>
              </div>
              <div className="profile-controls">
                {profile.isSelf ? (
                  <Link className="button" href="/settings">
                    <Settings size={16} />
                    Settings
                  </Link>
                ) : viewer ? (
                  <button
                    className={`button ${profile.following ? "" : "primary"}`}
                    onClick={follow}
                    disabled={busy}
                  >
                    {profile.following ? "Following" : "Follow"}
                  </button>
                ) : (
                  <Link
                    className="button primary"
                    href={`/signin?signup=1&next=${encodeURIComponent(path)}`}
                  >
                    Follow
                  </Link>
                )}
                {profile.visibility === "public" && (
                  <ShareButton
                    path={path}
                    title={`${profile.displayName || profile.username}’s records`}
                  />
                )}
              </div>
            </header>
            {profile.bio && <p className="profile-bio">{profile.bio}</p>}
            <div className="profile-counts">
              <span>
                <strong>{profile.records.filter((r) => r.owned).length}</strong>{" "}
                records
              </span>
              <Link href={`${path}/followers`}>
                <strong>{profile.followers}</strong> followers
              </Link>
              <Link href={`${path}/following`}>
                <strong>{profile.followingCount}</strong> following
              </Link>
            </div>
            {profile.isSelf && profile.visibility === "private" && (
              <div className="profile-private">
                <Lock size={15} />
                <span>Private profile</span>
                <Link href="/settings">Manage sharing ↗</Link>
              </div>
            )}
            <Setup profile={profile} />
            {error && (
              <p role="alert" className="inline-error">
                {error}
              </p>
            )}
            <div className="profile-library-toolbar">
              <div className="profile-tabs">
                <button
                  aria-pressed={view === "owned"}
                  onClick={() => setView("owned")}
                >
                  Collection
                </button>
                {(profile.isSelf || profile.showWishlist) && (
                  <button
                    aria-pressed={view === "wanted"}
                    onClick={() => setView("wanted")}
                  >
                    Wishlist
                  </button>
                )}
              </div>
              <label className="sr-only" htmlFor="profile-filter">
                Filter records
              </label>
              <input
                id="profile-filter"
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Filter records"
              />
            </div>
            {records.length ? (
              <div className="record-grid public-record-grid">
                {records.map((r, i) => (
                  <article className="record-card" key={r.id}>
                    <div className="album-card">
                      <Link
                        className="record-open"
                        href={`${path}/records/${r.id}`}
                        aria-label={`Open ${r.catalog.title} by ${r.catalog.artist}`}
                      >
                        <Cover record={r.catalog} priority={i < 4} />
                        <span className="record-title" title={r.catalog.title}>
                          {r.catalog.title}
                        </span>
                        <span
                          className="record-artist"
                          title={r.catalog.artist}
                        >
                          {r.catalog.artist}
                        </span>
                      </Link>
                      <SocialActions
                        catalog={r.catalog}
                        path={`${path}/records/${r.id}`}
                        menu
                      />
                    </div>
                    <Rating value={r.rating} />
                  </article>
                ))}
              </div>
            ) : (
              <div className="empty-state">
                <Disc3 size={30} strokeWidth={1} />
                <h2>
                  {query
                    ? "No matching records"
                    : view === "owned"
                      ? "No records yet"
                      : "Wishlist is empty"}
                </h2>
                {profile.isSelf && (
                  <Link className="button" href="/?view=search">
                    Add records
                  </Link>
                )}
              </div>
            )}
            {!profile.isSelf && viewer && (
              <details className="profile-options">
                <summary>Profile options</summary>
                <button className="text-button" disabled={busy} onClick={block}>
                  Block @{profile.username}
                </button>
                <p className="form-help">
                  Removes follows and hides each other’s profiles while signed
                  in.
                </p>
              </details>
            )}
          </>
        )}
      </SocialLibrary>
    </SocialShell>
  );
}
function PublicRecordView({
  record,
  profile,
}: {
  record: PublicRecord;
  profile: Profile;
}) {
  const path = `/u/${profile.username}/records/${record.id}`,
    link = discogsLink(record.catalog);
  return (
    <article className="public-record-detail">
      <Cover record={record.catalog} priority />
      <div className="public-record-copy">
        <span className="eyebrow">
          @{profile.username} / {record.owned ? "Collection" : "Wishlist"}
        </span>
        <h1>{record.catalog.title}</h1>
        <p className="record-artist">{record.catalog.artist}</p>
        <Rating value={record.rating} />
        {record.publicReview && (
          <p className="public-review">{record.publicReview}</p>
        )}
        <SocialActions catalog={record.catalog} path={path} />
        <a
          className="spotify-link"
          href={spotifyLink(record.catalog)}
          target="_blank"
          rel="noreferrer"
        >
          Listen on Spotify <ArrowUpRight size={14} />
        </a>
        {profile.visibility === "public" ? (
          <ShareButton
            path={path}
            title={`${record.catalog.title} in ${profile.username}’s collection`}
          />
        ) : profile.isSelf ? (
          <Link className="text-button" href="/settings">
            Manage sharing ↗
          </Link>
        ) : null}
        {link && (
          <a
            className="source-link"
            href={link}
            target="_blank"
            rel="noreferrer"
          >
            Data provided by Discogs ↗
          </a>
        )}
        {profile.isSelf && (
          <Link
            className="text-button"
            href={`/?record=${encodeURIComponent(record.catalog.id)}`}
          >
            Edit rating & review ↗
          </Link>
        )}
      </div>
    </article>
  );
}
