"use client";
import { useEffect, useRef } from "react";
import { Heart, Plus, X } from "lucide-react";
import { Cover } from "@/components/RecordCard";
import { discogsLink, spotifyLink, type CatalogRecord } from "@/lib/library";
export default function GuestAlbum({
  catalog,
  onClose,
  onAdd,
}: {
  catalog: CatalogRecord;
  onClose: () => void;
  onAdd: (catalog: CatalogRecord, action: "owned" | "wanted") => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className="record-dialog"
      aria-labelledby="guest-album-title"
      onCancel={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="drawer-inner">
        <header className="drawer-header">
          <span className="eyebrow">Album</span>
          <button
            className="icon-button"
            onClick={onClose}
            aria-label="Close album"
          >
            <X size={20} />
          </button>
        </header>
        <Cover record={catalog} priority />
        <div className="detail-heading">
          <h2 id="guest-album-title">{catalog.title}</h2>
          <p>{catalog.artist}</p>
        </div>
        <div className="social-record-actions">
          <button
            className="button primary"
            onClick={() => onAdd(catalog, "wanted")}
          >
            <Heart size={16} />
            Wishlist
          </button>
          <button className="button" onClick={() => onAdd(catalog, "owned")}>
            <Plus size={16} />
            Collection
          </button>
        </div>
        <a
          className="spotify-link"
          href={spotifyLink(catalog)}
          target="_blank"
          rel="noreferrer"
        >
          Listen on Spotify ↗
        </a>
        {catalog.genres.length > 0 && (
          <p className="detail-pressing">{catalog.genres.join(" · ")}</p>
        )}
        {discogsLink(catalog) && (
          <a
            className="source-link"
            href={discogsLink(catalog)}
            target="_blank"
            rel="noreferrer"
          >
            Data provided by Discogs ↗
          </a>
        )}
      </div>
    </dialog>
  );
}
