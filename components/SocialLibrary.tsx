"use client";
import { useRouter } from "next/navigation";
import { rememberPendingAdd } from "@/lib/pending-add";
import { createContext, useContext, useEffect, useState, useRef } from "react";
import { Heart, Plus, Check } from "lucide-react";
import { loadRecords, saveRecord } from "@/lib/library-client";
import {
  applyLibraryAction,
  newLibraryRecord,
  type LibraryRecord,
  type CatalogRecord,
  type LibraryAction,
} from "@/lib/library";
import { findLibraryRecord } from "@/lib/pressings";
const Context = createContext<{
  username?: string;
  records: LibraryRecord[];
  ready: boolean;
  error: string;
  busy: Set<string>;
  act: (c: CatalogRecord, a: LibraryAction) => Promise<void>;
} | null>(null);
export function SocialLibrary({
  username,
  children,
}: {
  username?: string;
  children: React.ReactNode;
}) {
  const [records, setRecords] = useState<LibraryRecord[]>([]),
    [ready, setReady] = useState(!username),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(new Set<string>());
  const current = useRef(records),
    pending = useRef(new Set<string>());
  useEffect(() => {
    if (!username) return;
    let active = true;
    loadRecords("cloud")
      .then((r) => {
        if (active) {
          current.current = r;
          setRecords(r);
          setReady(true);
        }
      })
      .catch(() => {
        if (active)
          setError(
            "Your library couldn’t be loaded. Reload before adding records.",
          );
      });
    return () => {
      active = false;
    };
  }, [username]);
  async function act(c: CatalogRecord, a: LibraryAction) {
    const prior = findLibraryRecord(c, current.current) || newLibraryRecord(c);
    if (pending.current.has(prior.id)) return;
    pending.current.add(prior.id);
    setBusy(new Set(pending.current));
    setError("");
    try {
      const next = applyLibraryAction(prior, a);
      if (a === "owned" && next.owned)
        next.setupPending = !next.catalog.releaseId;
      const saved = await saveRecord("cloud", next);
      current.current = [
        ...current.current.filter((r) => r.id !== saved.id),
        saved,
      ];
      setRecords(current.current);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      pending.current.delete(prior.id);
      setBusy(new Set(pending.current));
    }
  }
  return (
    <Context.Provider value={{ username, records, ready, error, busy, act }}>
      {error && (
        <p className="inline-error" role="alert">
          {error}
        </p>
      )}
      {children}
    </Context.Provider>
  );
}
export function SocialActions({
  catalog,
  path,
}: {
  catalog: CatalogRecord;
  path: string;
}) {
  const router = useRouter();
  const state = useContext(Context);
  if (!state) return null;
  if (!state.username)
    return (
      <button
        className="button primary"
        onClick={() => {
          try {
            rememberPendingAdd(catalog, "wanted");
            router.push(`/signin?signup=1&next=${encodeURIComponent(path)}`);
          } catch {
            router.push(`/signin?signup=1&next=${encodeURIComponent(path)}`);
          }
        }}
      >
        <Heart size={15} />
        Wishlist
      </button>
    );
  const record = findLibraryRecord(catalog, state.records);
  const busy = !state.ready || state.busy.has(record?.id || catalog.id);
  return (
    <div className="social-record-actions">
      <button
        className={`button primary ${record?.wanted ? "selected" : ""}`}
        aria-pressed={!!record?.wanted}
        disabled={busy}
        onClick={() => void state.act(catalog, "wanted")}
      >
        <Heart size={15} fill={record?.wanted ? "currentColor" : "none"} />
        {record?.wanted ? "Wishlisted" : "Wishlist"}
      </button>
      <button
        className="button"
        aria-label={
          record?.owned ? "Remove from collection" : "Add to collection"
        }
        aria-pressed={!!record?.owned}
        disabled={busy}
        onClick={() => void state.act(catalog, "owned")}
      >
        {record?.owned ? <Check size={17} /> : <Plus size={17} />}
      </button>
    </div>
  );
}
