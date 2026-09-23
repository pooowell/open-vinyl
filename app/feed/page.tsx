import { redirect } from "next/navigation";
import { serverUser } from "@/lib/server-user";
import { readFeed, people } from "@/lib/social-db";
import { getDb } from "@/lib/db";
import FeedPage from "@/components/FeedPage";
export default async function Page() {
  const user = await serverUser();
  if (!user) redirect("/signin?next=/feed");
  const [initial, initialPeople] = await Promise.all([
    readFeed(getDb(), user.id),
    people(getDb(), user.id),
  ]);
  return (
    <FeedPage
      username={user.username}
      initial={initial}
      initialPeople={initialPeople}
    />
  );
}
