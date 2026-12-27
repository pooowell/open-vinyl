import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { isAdminEnabled } from "@/lib/admin-auth";

export const metadata: Metadata = {
  title: "ops",
  robots: { index: false, follow: false },
};

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  if (!isAdminEnabled()) {
    notFound();
  }
  return <div className="flex min-h-full flex-1 flex-col bg-background text-foreground">{children}</div>;
}
