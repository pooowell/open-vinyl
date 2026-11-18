import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getAccount, safeNext } from "@/lib/auth";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const { next, error } = await searchParams;
  const target = safeNext(next);
  if ((await getAccount())?.handle) redirect(target);
  return (
    <section className="mx-auto grid max-w-sm gap-6 py-12">
      <div className="grid gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">Sign in</h1>
        <p className="text-secondary">We&apos;ll email you a link. New here? The same link creates your account.</p>
      </div>
      {error === "link" && (
        <p className="rounded-xl border border-warn/40 bg-warn/10 px-4 py-3 text-sm text-warn">
          That sign-in link is used or expired. Ask for a new one below.
        </p>
      )}
      <LoginForm next={target} />
    </section>
  );
}
