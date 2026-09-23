import { redirect } from "next/navigation";
import { serverUser } from "@/lib/server-user";
import { readProfile } from "@/lib/social-db";
import { getDb } from "@/lib/db";
import ProfileSettings from "@/components/ProfileSettings";
export default async function Page() {
  const user = await serverUser();
  if (!user) redirect("/signin?next=/settings");
  const [profile, blocks] = await Promise.all([
    readProfile(getDb(), user.username, user.id),
    getDb().query(
      'SELECT u.username FROM vinyl_blocks b JOIN "user" u ON u.id=b.blocked_id WHERE b.blocker_id=$1',
      [user.id],
    ),
  ]);
  return (
    <ProfileSettings
      initial={profile}
      blockedUsers={blocks.rows.map((r) => r.username)}
    />
  );
}
