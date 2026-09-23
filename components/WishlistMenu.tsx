"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Check, Ellipsis, LoaderCircle, Plus, Trash2 } from "lucide-react";
import type { LibraryAction } from "@/lib/library";

export default function WishlistMenu({
  title,
  owned,
  busy,
  onAction,
}: {
  title: string;
  owned: boolean;
  busy: boolean;
  onAction: (action: LibraryAction) => void;
}) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const focusLast = useRef(false);
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState({ top: 0, left: 0 });
  useEffect(() => {
    if (!open) return;
    const close = () => menu.current?.hidePopover();
    const focusOutside = (event: FocusEvent) => {
      if (
        !menu.current?.contains(event.target as Node) &&
        event.target !== trigger.current
      )
        close();
    };
    window.addEventListener("resize", close);
    window.addEventListener("scroll", close, true);
    document.addEventListener("focusin", focusOutside);
    return () => {
      window.removeEventListener("resize", close);
      window.removeEventListener("scroll", close, true);
      document.removeEventListener("focusin", focusOutside);
    };
  }, [open]);
  function placeMenu() {
    const rect = trigger.current!.getBoundingClientRect();
    const height = 100;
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
    <div className="wishlist-menu">
      <button
        ref={trigger}
        type="button"
        className="wishlist-menu-trigger"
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
        className="wishlist-menu-panel"
        style={position}
        onToggle={(event) => {
          const visible = event.newState === "open";
          setOpen(visible);
          if (visible) {
            const items = menu.current?.querySelectorAll<HTMLButtonElement>(
              "button:not(:disabled)",
            );
            items?.[focusLast.current ? items.length - 1 : 0]?.focus();
          }
        }}
        onKeyDown={(event) => {
          const items = Array.from(
            menu.current!.querySelectorAll<HTMLButtonElement>(
              "button:not(:disabled)",
            ),
          );
          const index = items.indexOf(
            document.activeElement as HTMLButtonElement,
          );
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
        <button
          type="button"
          role="menuitem"
          disabled={busy || owned}
          onClick={() => choose("owned")}
        >
          {owned ? (
            <Check size={16} aria-hidden="true" />
          ) : (
            <Plus size={16} aria-hidden="true" />
          )}
          {owned ? "Already in collection" : "Add to collection"}
        </button>
        <button
          type="button"
          role="menuitem"
          disabled={busy}
          onClick={() => choose("wanted")}
        >
          <Trash2 size={15} aria-hidden="true" /> Remove from wishlist
        </button>
      </div>
    </div>
  );
}
