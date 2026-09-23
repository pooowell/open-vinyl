"use client";
import { useState } from "react";
import { Share2 } from "lucide-react";
export default function ShareButton({
  path,
  title,
}: {
  path: string;
  title: string;
}) {
  const [status, setStatus] = useState("");
  async function share() {
    try {
      const url = new URL(path, window.location.origin).href;
      if (navigator.share) await navigator.share({ title, url });
      else {
        await navigator.clipboard.writeText(url);
        setStatus("Link copied");
      }
    } catch (e) {
      if (e instanceof Error && e.name !== "AbortError")
        setStatus("Couldn’t share. Copy the page address.");
    }
  }
  return (
    <span className="share-control">
      <button className="button" onClick={share}>
        <Share2 size={16} />
        Share
      </button>
      {status && (
        <span role="status" className="form-help">
          {status}
        </span>
      )}
    </span>
  );
}
