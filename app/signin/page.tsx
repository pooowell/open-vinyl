import { serverUser } from "@/lib/server-user";
import AuthPage from "@/components/AuthPage";
import { safeReturnPath } from "@/lib/social";
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; signup?: string }>;
}) {
  const p = await searchParams;
  const next = safeReturnPath(p.next);
  const authenticated = !!(await serverUser());
  return (
    <AuthPage
      returnTo={next}
      signup={p.signup === "1"}
      authenticated={authenticated}
    />
  );
}
