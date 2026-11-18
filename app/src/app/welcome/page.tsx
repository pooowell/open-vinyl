import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getAccount, safeNext } from "@/lib/auth";
import { ProfileForm } from "./profile-form";

export const metadata: Metadata = { title: "Welcome" };

export default async function WelcomePage({ searchParams }: PageProps<"/welcome">) {
  const account = await getAccount();
  const { next } = await searchParams;
  if (!account) redirect("/login");
  if (account.handle) redirect(safeNext(next));
  const suggestion = account.email.split("@")[0].toLowerCase().replace(/[^a-z0-9_]/g, "").slice(0, 20);
  return (
    <section className="mx-auto grid max-w-sm gap-6 py-12">
      <div className="grid gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">Pick a handle</h1>
        <p className="text-secondary">Friends find you by your handle. Your email stays private.</p>
      </div>
      <ProfileForm next={safeNext(next)} suggestion={suggestion} />
    </section>
  );
}
