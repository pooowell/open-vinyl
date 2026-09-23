"use client";
import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { Disc3 } from "lucide-react";
import type { CatalogRecord } from "@/lib/library";
import { artworkKind, type Artwork } from "@/lib/artwork";
import { lookupArtwork } from "@/lib/artwork-client";

type CoverProps = { record: CatalogRecord; priority?: boolean };

export default function AlbumCover(props: CoverProps) {
  // A different album must never inherit the previous album's artwork or errors.
  return (
    <AlbumImage
      key={`${props.record.artist}\n${props.record.title}\n${artworkKind(props.record.formats) || ""}`}
      {...props}
    />
  );
}

function AlbumImage({ record, priority = false }: CoverProps) {
  const { artist, title } = record;
  const kind = artworkKind(record.formats);
  const [artwork, setArtwork] = useState<Artwork | null>(null);
  const [failedImages, setFailedImages] = useState<string[]>([]);
  const node = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        observer.disconnect();
        void lookupArtwork(artist, title, kind).then((value) => {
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
  }, [artist, title, kind]);

  const images = [...new Set([record.image, artwork?.image])].filter(
    (url): url is string => !!url && !failedImages.includes(url),
  );
  const archiveCover = !!artwork && images.includes(artwork.image);
  return (
    <div
      className="record-cover"
      ref={node}
      title={
        archiveCover
          ? "Album artwork from Cover Art Archive; pressing artwork may differ."
          : undefined
      }
    >
      {images.length ? (
        images.map((image, index) => (
          <Image
            key={image}
            src={image}
            alt={index === images.length - 1 ? `${title} album cover` : ""}
            aria-hidden={index !== images.length - 1 || undefined}
            fill
            sizes="(max-width: 600px) 45vw, (max-width: 1100px) 28vw, 22vw"
            loading={priority ? "eager" : "lazy"}
            onError={() => setFailedImages((failed) => [...failed, image])}
          />
        ))
      ) : (
        <div className="cover-missing">
          <Disc3 size={48} strokeWidth={1} />
          <span>{artist}</span>
        </div>
      )}
    </div>
  );
}
