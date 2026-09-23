import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "next/link";
import { cache } from "react";
import ProfilePage from "@/components/ProfilePage";
import SocialShell from "@/components/SocialShell";
import PeopleList from "@/components/PeopleList";
import { getDb } from "@/lib/db";
import { serverUser } from "@/lib/server-user";
import { readProfile, connections } from "@/lib/social-db";
import { ApiError } from "@/lib/api";
const publicProfile = cache(async (username: string) => {
  try {
    return await readProfile(getDb(), username);
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return null;
    throw e;
  }
});
type Props = { params: Promise<{ username: string; section?: string[] }> };
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { username, section } = await params;
  const profile = await publicProfile(username);
  if (!profile) return { title: "Profile unavailable · Vinyl Destination" };
  const record =
    section?.[0] === "records"
      ? profile.records.find((r) => r.id === section[1])
      : undefined;
  if (section?.[0] === "records" && !record)
    return { title: "Record unavailable · Vinyl Destination" };
  const title = record
    ? `${record.catalog.title} · @${profile.username}`
    : `${profile.displayName || profile.username}’s collection`;
  const description = record
    ? `${record.catalog.artist} in @${profile.username}’s collection on Vinyl Destination.`
    : `${profile.records.filter((r) => r.owned).length} records · @${profile.username} on Vinyl Destination`;
  const base =
    process.env.BETTER_AUTH_URL ||
    "https://vinyl-destination.prollynothing.xyz";
  const url = new URL(
    `/u/${profile.username}${record ? `/records/${record.id}` : ""}`,
    base,
  ).href;
  return {
    title: `${title} · Vinyl Destination`,
    description,
    openGraph: {
      title,
      description,
      url,
      type: "website",
      images: [
        {
          url: new URL(
            `/api/share-image?username=${encodeURIComponent(profile.username)}`,
            base,
          ).href,
          width: 1200,
          height: 630,
        },
      ],
    },
  };
}
export default async function Page({ params }: Props) {
  const { username, section } = await params;
  const user = await serverUser();
  let profile;
  try {
    profile = await readProfile(getDb(), username, user?.id);
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) notFound();
    throw e;
  }
  if (section?.length) {
    if (
      section.length === 1 &&
      (section[0] === "followers" || section[0] === "following")
    ) {
      const list = await connections(getDb(), username, section[0], user?.id);
      return (
        <SocialShell username={user?.username} active="profile">
          <Link className="text-button" href={`/u/${username}`}>
            ← @{username}
          </Link>
          <div className="social-page-heading">
            <h1>{section[0] === "followers" ? "Followers" : "Following"}</h1>
          </div>
          <PeopleList people={list} />
          {!list.length && <p className="muted">No public profiles to show.</p>}
        </SocialShell>
      );
    }
    if (
      section.length !== 2 ||
      section[0] !== "records" ||
      !profile.records.some((r) => r.id === section[1])
    )
      notFound();
  }
  return (
    <ProfilePage
      initial={profile}
      viewer={user?.username}
      recordId={section?.[1]}
    />
  );
}
