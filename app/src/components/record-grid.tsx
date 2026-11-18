import type { ReactNode } from "react";
import type { Item } from "@/lib/collection";
import { Cover } from "./cover";

/** A grid of records: cover first, then title, artist and pressing. */
export function RecordGrid({ items, action, empty }: { items: Item[]; action?: (item: Item) => ReactNode; empty?: ReactNode }) {
  if (!items.length) return <div className="text-secondary">{empty ?? "Nothing here."}</div>;
  return (
    <ul className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 md:grid-cols-4">
      {items.map((item) => (
        <li key={item.id} className="grid min-w-0 content-start gap-2">
          <Cover src={item.cover_url} alt={item.title} />
          <div className="min-w-0">
            <p className="truncate font-medium" title={item.title}>{item.title}</p>
            <p className="truncate text-sm text-secondary">{[item.artist, item.year].filter(Boolean).join(" · ")}</p>
            {item.pressing_label && <p className="truncate text-xs text-secondary" title={item.pressing_label}>{item.pressing_label}</p>}
          </div>
          {action?.(item)}
        </li>
      ))}
    </ul>
  );
}
