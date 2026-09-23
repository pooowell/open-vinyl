"use client";
import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { Disc3 } from "lucide-react";
import type { CatalogRecord } from "@/lib/library";
import type { Artwork } from "@/lib/artwork";
import { apiRequest, RequestError } from "@/lib/library-client";
let queue: Promise<unknown> = Promise.resolve();
const lookups = new Map<string, Promise<Artwork | null>>();
function lookup(record: CatalogRecord) {
  const key = `${record.artist}\n${record.title}`;
  const prior = lookups.get(key);
  if (prior) return prior;
  const next = queue.then(async () => {
    try {
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          return (
            await apiRequest<{ artwork: Artwork | null }>("/api/artwork", {
              artist: record.artist,
              title: record.title,
            })
          ).artwork;
        } catch (e) {
          if (!(e instanceof RequestError) || e.status !== 429 || attempt === 2)
            return null;
          await new Promise((r) => setTimeout(r, 1600));
        }
      }
      return null;
    } finally {
      await new Promise((r) => setTimeout(r, 1100));
    }
  });
  queue = next.catch(() => null);
  lookups.set(key, next);
  return next;
}
export default function AlbumCover({
  record,
  priority = false,
}: {
  record: CatalogRecord;
  priority?: boolean;
}) {
  const [failed, setFailed] = useState(false),
    [artwork, setArtwork] = useState<Artwork | null>(null),
    [fallbackFailed, setFallbackFailed] = useState(false);
  const node = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (record.image && !failed) return;
    let active = true;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        observer.disconnect();
        void lookup(record).then((value) => {
          if (active) setArtwork(value);
        });
      },
      { rootMargin: "100px" },
    );
    if (node.current) observer.observe(node.current);
    return () => {
      active = false;
      observer.disconnect();
    };
  }, [record, failed]);
  const image =
    record.image && !failed
      ? record.image
      : !fallbackFailed
        ? artwork?.image
        : undefined;
  return (
    <div className="record-cover" ref={node}>
      {image ? (
        <Image
          src={image}
          alt={`${record.title} album cover`}
          fill
          sizes="(max-width: 600px) 45vw, (max-width: 1100px) 28vw, 22vw"
          loading={priority ? "eager" : "lazy"}
          onError={() => {
            if (record.image && !failed) setFailed(true);
            else setFallbackFailed(true);
          }}
        />
      ) : (
        <div className="cover-missing">
          <Disc3 size={48} strokeWidth={1} />
          <span>{record.artist}</span>
        </div>
      )}
      {artwork && image === artwork.image && (
        <span
          className="artwork-credit"
          title="Album artwork from Cover Art Archive via MusicBrainz; pressing artwork may differ."
        >
          Cover Art Archive
        </span>
      )}
    </div>
  );
}
