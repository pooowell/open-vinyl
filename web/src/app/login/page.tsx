import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getDeveloper, safeNext } from "@/lib/auth";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const { next, error } = await searchParams;
  const target = safeNext(next);
  if (await getDeveloper()) redirect(target);
  return (
    <section className="mx-auto grid max-w-sm gap-6 px-4 py-16">
      <div className="grid gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">Sign in or sign up</h1>
        <p className="text-muted">Enter your email and we&apos;ll send you a link. No password. New accounts get a free key right away.</p>
      </div>
      {error === "link" && (
        <p className="rounded-lg border border-warn/40 bg-warn/10 px-4 py-3 text-sm text-warn">
          That link has been used or has expired. Ask for a new one below.
        </p>
      )}
      <LoginForm next={target} />
    </section>
  );
}
