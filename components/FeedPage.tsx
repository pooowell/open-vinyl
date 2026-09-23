"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Radio, RefreshCw, Search } from "lucide-react";
import SocialShell from "@/components/SocialShell";
import { SocialLibrary, SocialActions } from "@/components/SocialLibrary";
import { Cover } from "@/components/RecordCard";
import { ProfileAvatar, Rating } from "@/components/ProfilePage";
import PeopleList, { type Person } from "@/components/PeopleList";
import { apiRequest } from "@/lib/library-client";
import type { Activity } from "@/lib/social";
export default function FeedPage({
  username,
  initial,
  initialPeople,
}: {
  username: string;
  initial: { activities: Activity[]; nextCursor: string | null };
  initialPeople: Person[];
}) {
  const [peopleOpen, setPeopleOpen] = useState(initial.activities.length === 0);
  const [feed, setFeed] = useState(initial),
    [people, setPeople] = useState(initialPeople),
    [query, setQuery] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [peopleError, setPeopleError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void apiRequest<{ people: Person[] }>(
        `/api/social?kind=people&query=${encodeURIComponent(query)}`,
        undefined,
        "GET",
        controller.signal,
      )
        .then((r) => {
          setPeople(r.people);
          setPeopleError("");
        })
        .catch((e) => {
          if (!controller.signal.aborted) setPeopleError(e.message);
        });
    }, 300);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query]);
  async function load(more = false) {
    setBusy(true);
    setError("");
    try {
      const next = await apiRequest<typeof initial>(
        `/api/social?kind=feed${more && feed.nextCursor ? `&cursor=${encodeURIComponent(feed.nextCursor)}` : ""}`,
      );
      setFeed((old) => ({
        ...next,
        activities: more
          ? [
              ...old.activities,
              ...next.activities.filter(
                (n) => !old.activities.some((a) => a.id === n.id),
              ),
            ]
          : next.activities,
      }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <SocialShell username={username} active="feed">
      <div className="social-page-heading">
        <div>
          <h1>
            Feed<span className="title-period">.</span>
          </h1>
        </div>
        <button className="button" onClick={() => load()} disabled={busy}>
          <RefreshCw size={15} />
          Refresh
        </button>
      </div>
      <SocialLibrary username={username}>
        <div className="feed-layout">
          <section
            className="activity-list"
            aria-label="Activity from people you follow"
          >
            {error && (
              <p className="inline-error" role="alert">
                {error}
              </p>
            )}
            {feed.activities.length ? (
              feed.activities.map((a) => {
                const path = `/u/${a.username}/records/${a.record.id}`;
                return (
                  <article className="activity" key={a.id}>
                    <div className="activity-who">
                      <Link href={`/u/${a.username}`}>
                        <ProfileAvatar
                          src={a.avatar}
                          name={a.displayName || a.username}
                        />
                        <span>
                          <strong>{a.displayName || a.username}</strong>
                          <span className="muted">
                            {a.kind === "added"
                              ? "Added a record"
                              : "Rated or reviewed"}
                          </span>
                        </span>
                      </Link>
                      <time dateTime={a.createdAt}>
                        {new Date(a.createdAt).toLocaleDateString("en-US", {
                          month: "short",
                          day: "numeric",
                          timeZone: "UTC",
                        })}
                      </time>
                    </div>
                    <div className="activity-record">
                      <Link href={path}>
                        <Cover record={a.record.catalog} />
                      </Link>
                      <div className="activity-copy">
                        <div className="activity-caption">
                          <Link href={path}>
                            <h2>{a.record.catalog.title}</h2>
                            <p className="record-artist">
                              {a.record.catalog.artist}
                            </p>
                          </Link>
                          <SocialActions
                            catalog={a.record.catalog}
                            path={path}
                            menu
                          />
                        </div>
                        <Rating value={a.record.rating} />
                        {a.record.publicReview && (
                          <p className="feed-review">{a.record.publicReview}</p>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })
            ) : (
              <div className="empty-state">
                <Radio size={32} strokeWidth={1} />
                <h2>No activity yet</h2>
                <p>Follow collectors to see their new records and reviews.</p>
                <Link className="button" href={`/u/${username}`}>
                  View your profile
                </Link>
              </div>
            )}
            {feed.nextCursor && (
              <button
                className="button"
                disabled={busy}
                onClick={() => load(true)}
              >
                Load more
              </button>
            )}
          </section>
          <aside className="feed-people">
            <h2>Find people</h2>
            <button
              className="people-toggle"
              onClick={() => setPeopleOpen(!peopleOpen)}
              aria-expanded={peopleOpen}
              aria-controls="feed-people-content"
            >
              <Search size={16} /> Find people{" "}
              <span>{peopleOpen ? "−" : "+"}</span>
            </button>
            <div
              id="feed-people-content"
              className={peopleOpen ? "people-content open" : "people-content"}
            >
              <label className="people-search">
                <Search size={16} />
                <input
                  type="search"
                  aria-label="Search people"
                  placeholder="Name or username"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  maxLength={100}
                />
              </label>
              {peopleError ? (
                <p className="inline-error" role="alert">
                  {peopleError}
                </p>
              ) : (
                <PeopleList people={people} />
              )}{" "}
              {!people.length && !peopleError && (
                <p className="form-help">
                  {query
                    ? "No public profiles found."
                    : "No other public profiles yet."}
                </p>
              )}
              <Link className="text-button" href={`/u/${username}`}>
                Share your profile ↗
              </Link>
            </div>
          </aside>
        </div>
      </SocialLibrary>
    </SocialShell>
  );
}
