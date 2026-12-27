import { notFound } from "next/navigation";
import { CommandCenter } from "@/components/admin/command-center";
import { AdminLockScreen } from "@/components/admin/lock-screen";
import { isAdminAuthenticated, isAdminConfigured, isAdminEnabled } from "@/lib/admin-auth";

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  if (!isAdminEnabled()) {
    notFound();
  }

  const authed = await isAdminAuthenticated();
  if (!authed) {
    return <AdminLockScreen configured={isAdminConfigured()} />;
  }

  const envLabel = process.env.VERCEL_ENV ? `${process.env.VERCEL_ENV} · iad1` : "local";
  const vercelLogsUrl = process.env.VERCEL_LOGS_URL || "https://vercel.com/dashboard";
  const vercelFirewallUrl = process.env.VERCEL_FIREWALL_URL || "https://vercel.com/dashboard";

  return (
    <CommandCenter
      envLabel={envLabel}
      vercelLogsUrl={vercelLogsUrl}
      vercelFirewallUrl={vercelFirewallUrl}
    />
  );
}
