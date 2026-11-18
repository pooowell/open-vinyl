import type { Metadata } from "next";
import { requireAccount } from "@/lib/auth";
import { Scanner } from "./scanner";

export const metadata: Metadata = { title: "Scan" };

export default async function ScanPage() {
  await requireAccount("/scan");
  return (
    <section className="mx-auto grid max-w-xl gap-6">
      <div className="grid gap-1">
        <h1 className="text-3xl font-semibold tracking-tight">Scan a record</h1>
        <p className="text-secondary">Hold the barcode on the back of the sleeve in the frame, or type the digits under it.</p>
      </div>
      <Scanner />
    </section>
  );
}
