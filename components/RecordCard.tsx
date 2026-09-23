"use client";

import AlbumCover from "@/components/AlbumCover";
import WishlistMenu from "@/components/WishlistMenu";
import { ArrowUpRight, Check, Heart, LoaderCircle, Plus } from "lucide-react";
import {
  discogsLink,
  pressingLine,
  spotifyLink,
  type CatalogRecord,
  type LibraryAction,
  type LibraryRecord,
} from "@/lib/library";

export const Cover = AlbumCover;

export function RecordActions({
  record,
  busy,
  onAction,
  wishlistFirst = false,
}: {
  record?: LibraryRecord;
  busy: boolean;
  onAction: (action: LibraryAction) => void;
  wishlistFirst?: boolean;
}) {
  const actions = wishlistFirst
    ? (["wanted", "owned"] as const)
    : (["owned", "wanted"] as const);
  return (
    <div className={`record-actions${wishlistFirst ? " wishlist-first" : ""}`}>
      {actions.map((action) => (
        <button
          key={action}
          type="button"
          className={`record-action ${action}-action ${record?.[action] ? "selected" : ""}`}
          aria-pressed={!!record?.[action]}
          aria-label={`${record?.[action] ? "Remove from" : "Add to"} ${action === "owned" ? "collection" : "wishlist"}`}
          disabled={busy}
          onClick={() => onAction(action)}
        >
          {busy ? (
            <LoaderCircle className="spin" size={13} />
          ) : action === "wanted" ? (
            <Heart size={13} fill={record?.wanted ? "currentColor" : "none"} />
          ) : record?.owned ? (
            <Check size={13} />
          ) : (
            <Plus size={13} />
          )}
          <span>{action === "owned" ? "Collection" : "Wishlist"}</span>
        </button>
      ))}
    </div>
  );
}

export default function RecordCard({
  catalog,
  record,
  busy,
  priority,
  collection = false,
  wishlist = false,
  listen = false,
  wishlistFirst = false,
  onOpen,
  onAction,
  onDismiss,
}: {
  catalog: CatalogRecord;
  record?: LibraryRecord;
  busy: boolean;
  priority?: boolean;
  collection?: boolean;
  wishlist?: boolean;
  listen?: boolean;
  wishlistFirst?: boolean;
  onOpen: () => void;
  onAction: (action: LibraryAction) => void;
  onDismiss?: () => void;
}) {
  const link = discogsLink(catalog);
  return (
    <article
      className={`record-card${collection ? " collection-card" : ""}${wishlist ? " wishlist-card" : ""}`}
    >
      <button
        type="button"
        className="record-open"
        onClick={onOpen}
        aria-label={`Open ${catalog.title} by ${catalog.artist}`}
      >
        <Cover record={catalog} priority={priority} />
        <span className="record-title" title={catalog.title}>
          {catalog.title}
        </span>
        {!collection && (
          <span className="record-artist" title={catalog.artist}>
            {catalog.artist}
          </span>
        )}
      </button>
      {wishlist && (
        <WishlistMenu
          title={catalog.title}
          owned={!!record?.owned}
          busy={busy}
          onAction={onAction}
        />
      )}
      {!collection && !wishlist && (
        <>
          <div className="record-metadata" title={pressingLine(catalog)}>
            {pressingLine(catalog)}
          </div>
          <RecordActions
            record={record}
            busy={busy}
            onAction={onAction}
            wishlistFirst={wishlistFirst}
          />
          {listen && (
            <a
              className="spotify-link"
              href={spotifyLink(catalog)}
              target="_blank"
              rel="noreferrer"
              aria-label={`Find ${catalog.title} by ${catalog.artist} on Spotify`}
            >
              Listen on Spotify <ArrowUpRight size={14} aria-hidden="true" />
            </a>
          )}
          <div className="record-bottom">
            {link && (
              <a href={link} target="_blank" rel="noreferrer">
                Data provided by Discogs ↗
              </a>
            )}
            {onDismiss && (
              <button
                type="button"
                onClick={onDismiss}
                disabled={busy}
                aria-label={`Hide ${catalog.title}`}
              >
                Hide
              </button>
            )}
          </div>
        </>
      )}
    </article>
  );
}
