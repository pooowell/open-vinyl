"use client";

import AlbumCover from "@/components/AlbumCover";
import RecordMenu from "@/components/RecordMenu";
import { Check, Heart, LoaderCircle, Plus } from "lucide-react";
import {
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
  const actions = (
    wishlistFirst
      ? (["wanted", "owned"] as const)
      : (["owned", "wanted"] as const)
  ).filter((action) => action !== "wanted" || !record?.owned || record.wanted);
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
  return (
    <article
      className={`record-card album-card${collection ? " collection-card" : ""}${wishlist ? " wishlist-card" : ""}`}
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
        <span className="record-artist" title={catalog.artist}>
          {catalog.artist}
        </span>
      </button>
      <RecordMenu
        catalog={catalog}
        record={record}
        busy={busy}
        collection={collection}
        wishlist={wishlist}
        wishlistFirst={wishlistFirst}
        listen={listen}
        onAction={onAction}
        onDismiss={onDismiss}
      />
    </article>
  );
}
