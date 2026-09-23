import { headers } from "next/headers";
import { getAuth } from "@/lib/auth";
import { databaseConfigured } from "@/lib/db";
export async function serverUser() {
  if (!databaseConfigured()) return undefined;
  const session = await getAuth().api.getSession({ headers: await headers() });
  return session?.user.username
    ? { id: session.user.id, username: session.user.username }
    : undefined;
}
