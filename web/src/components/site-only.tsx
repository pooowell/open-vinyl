"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

/** Site chrome (header, footer, backdrop) that steps aside on pages with their own, like /v2. */
export function SiteOnly({ children }: { children: ReactNode }) {
  const path = usePathname();
  return path?.startsWith("/v2") ? null : <>{children}</>;
}
