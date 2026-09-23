"use client";

import { useEffect, useId, useRef, useState } from "react";
import {
  ArrowUpRight,
  Check,
  Ellipsis,
  EyeOff,
  Heart,
  LoaderCircle,
  Plus,
  Trash2,
} from "lucide-react";
import {
  spotifyLink,
  type CatalogRecord,
  type LibraryAction,
  type LibraryRecord,
} from "@/lib/library";

export default function RecordMenu({
  catalog,
  record,
  busy,
  collection = false,
  wishlist = false,
  wishlistFirst = false,
  listen = false,
  onAction,
  onDismiss,
}: {
  catalog: CatalogRecord;
  record?: Pick<LibraryRecord, "owned" | "wanted">;
  busy: boolean;
  collection?: boolean;
  wishlist?: boolean;
  wishlistFirst?: boolean;
  listen?: boolean;
  onAction: (action: LibraryAction) => void;
  onDismiss?: () => void;
}) {
  const title = catalog.title;
  const actions = (
    collection || wishlistFirst
      ? (["wanted", "owned"] as const)
      : (["owned", "wanted"] as const)
  ).filter((action) => action !== "wanted" || !record?.owned || record.wanted);
  const itemCount = actions.length + Number(listen) + Number(!!onDismiss);
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const focusLast = useRef(false);
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState({ top: 0, left: 0 });
  useEffect(() => {
    if (!open) return;
    const close = () => menu.current?.hidePopover();
    const scrollOutside = (event: Event) => {
      if (!menu.current?.contains(event.target as Node)) close();
    };
    const focusOutside = (event: FocusEvent) => {
      if (
        !menu.current?.contains(event.target as Node) &&
        event.target !== trigger.current
      )
        close();
    };
    window.addEventListener("resize", close);
    window.addEventListener("scroll", scrollOutside, true);
    document.addEventListener("focusin", focusOutside);
    return () => {
      window.removeEventListener("resize", close);
      window.removeEventListener("scroll", scrollOutside, true);
      document.removeEventListener("focusin", focusOutside);
    };
  }, [open]);
  function placeMenu() {
    const rect = trigger.current!.getBoundingClientRect();
    const height = Math.min(itemCount * 44 + 12, window.innerHeight - 16);
    setPosition({
      left: Math.max(8, Math.min(rect.right - 210, window.innerWidth - 218)),
      top:
        rect.bottom + height + 8 < window.innerHeight
          ? rect.bottom + 4
          : Math.max(8, rect.top - height - 4),
    });
  }
  function choose(action: LibraryAction) {
    menu.current?.hidePopover();
    onAction(action);
  }
  return (
    <div className="record-menu">
      <button
        ref={trigger}
        type="button"
        className="record-menu-trigger"
        aria-label={`More options for ${title}`}
        title="More options"
        aria-haspopup="menu"
        aria-controls={id}
        aria-expanded={open}
        popoverTarget={id}
        disabled={busy}
        onClick={() => {
          focusLast.current = false;
          placeMenu();
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            focusLast.current = event.key === "ArrowUp";
            placeMenu();
            menu.current?.showPopover();
          }
        }}
      >
        {busy ? (
          <LoaderCircle size={18} className="spin" aria-hidden="true" />
        ) : (
          <Ellipsis size={17} aria-hidden="true" />
        )}
      </button>
      <div
        ref={menu}
        id={id}
        popover="auto"
        role="menu"
        aria-label={`Actions for ${title}`}
        className="record-menu-panel"
        style={position}
        onToggle={(event) => {
          const visible = event.newState === "open";
          setOpen(visible);
          if (visible) {
            const items = menu.current?.querySelectorAll<HTMLElement>(
              '[role="menuitem"]:not(:disabled)',
            );
            items?.[focusLast.current ? items.length - 1 : 0]?.focus();
          }
        }}
        onKeyDown={(event) => {
          if (
            event.key === " " &&
            document.activeElement instanceof HTMLAnchorElement
          ) {
            event.preventDefault();
            document.activeElement.click();
            return;
          }
          const items = Array.from(
            menu.current!.querySelectorAll<HTMLElement>(
              '[role="menuitem"]:not(:disabled)',
            ),
          );
          const index = items.indexOf(document.activeElement as HTMLElement);
          if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
            event.preventDefault();
            const next =
              event.key === "Home"
                ? 0
                : event.key === "End"
                  ? items.length - 1
                  : (index +
                      (event.key === "ArrowDown" ? 1 : -1) +
                      items.length) %
                    items.length;
            items[next]?.focus();
          }
        }}
      >
        {actions.map((action) => {
          const selected = !!record?.[action];
          const alreadyOwned = wishlist && action === "owned" && selected;
          const label = action === "owned" ? "collection" : "wishlist";
          const Icon = alreadyOwned
            ? Check
            : selected
              ? Trash2
              : action === "wanted"
                ? Heart
                : Plus;
          return (
            <button
              key={action}
              type="button"
              role="menuitem"
              disabled={busy || alreadyOwned}
              onClick={() => choose(action)}
            >
              <Icon size={16} aria-hidden="true" />
              {alreadyOwned
                ? "Already in collection"
                : `${selected ? "Remove from" : "Add to"} ${label}`}
            </button>
          );
        })}
        {listen && (
          <a
            role="menuitem"
            href={spotifyLink(catalog)}
            target="_blank"
            rel="noreferrer"
            onClick={() => menu.current?.hidePopover()}
          >
            <ArrowUpRight size={16} aria-hidden="true" /> Listen on Spotify
          </a>
        )}
        {onDismiss && (
          <button
            type="button"
            role="menuitem"
            disabled={busy}
            onClick={() => {
              menu.current?.hidePopover();
              onDismiss();
            }}
          >
            <EyeOff size={16} aria-hidden="true" /> Hide recommendation
          </button>
        )}
      </div>
    </div>
  );
}
