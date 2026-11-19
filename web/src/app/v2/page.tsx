import type { Metadata } from "next";
import { V2 } from "./v2";

export const metadata: Metadata = {
  title: "The free vinyl record API",
  description: "Send a barcode, get the album and every pressing it could be. 8.1 million vinyl pressings, open data.",
  robots: { index: false }, // a QA prototype of the homepage; the canonical page is /
};

export default function Page() {
  return <V2 />;
}
