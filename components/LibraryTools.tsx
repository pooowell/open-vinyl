"use client";
import { useEffect, useRef, useState } from "react";
import { Download, Upload, X, ArrowUpRight } from "lucide-react";
import {
  createLibraryExport,
  mergeImportedRecord,
  parseLibraryImport,
  type ImportPreview,
  type LibraryRecord,
} from "@/lib/library";
import { downloadJson } from "@/lib/library-client";
import { loadLibraryState } from "@/lib/storage";

export default function LibraryTools({
  records,
  onSave,
  onClose,
  mode,
  onManual,
  onSignOut,
}: {
  records: LibraryRecord[];
  onSave: (record: LibraryRecord) => Promise<boolean>;
  onClose: () => void;
  mode: "cloud" | "local";
  onManual: () => void;
  onSignOut?: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null),
    input = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [error, setError] = useState("");
  const [progress, setProgress] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const node = dialog.current;
    node?.showModal();
    return () => node?.close();
  }, []);
  async function readFile(file?: File) {
    if (!file) return;
    try {
      setError("");
      setProgress("");
      if (file.size > 20_000_000)
        throw new Error("Choose a backup smaller than 20 MB.");
      setPreview(parseLibraryImport(JSON.parse(await file.text())));
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "This backup couldn’t be read.",
      );
    } finally {
      if (input.current) input.current.value = "";
    }
  }
  async function legacy() {
    try {
      const state = await loadLibraryState();
      if (!Object.keys(state.albums).length)
        throw new Error(
          "No old library was found in this browser at this address. Import a backup from the browser where your records are saved.",
        );
      downloadJson(state, "vinyl-destination-original-backup.json");
      setPreview(parseLibraryImport(state));
      setError("");
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "The old library couldn’t be read.",
      );
    }
  }
  async function importRecords() {
    if (!preview) return;
    setBusy(true);
    setError("");
    const existing = new Map(records.map((r) => [r.id, r]));
    let completed = 0;
    try {
      for (const incoming of preview.records) {
        const current = existing.get(incoming.id);
        const next = current
          ? mergeImportedRecord(current, incoming)
          : { ...incoming, version: 0 };
        if (!current || JSON.stringify(next) !== JSON.stringify(current)) {
          if (!(await onSave({ ...next, shareActivity: false })))
            throw new Error(
              "Import paused after a save failed. Refresh the library and retry this backup; completed records will be kept.",
            );
        }
        completed++;
        setProgress(
          `Imported ${completed} of ${preview.records.length} records`,
        );
      }
      setPreview(null);
      setProgress(
        `${completed} records checked and imported. Your original backup is unchanged.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Import failed.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <dialog
      className="tools-dialog"
      ref={dialog}
      onCancel={(e) => {
        if (busy) e.preventDefault();
        else onClose();
      }}
      aria-labelledby="tools-title"
    >
      <header className="drawer-header">
        <h2 id="tools-title">Library tools</h2>
        <button
          className="icon-button"
          onClick={onClose}
          disabled={busy}
          aria-label="Close library tools"
        >
          <X size={18} />
        </button>
      </header>
      <p className="muted">
        {mode === "cloud"
          ? "Your library is saved to your private account."
          : "This development library is saved on this device."}
      </p>
      <div className="tool-rows">
        <button
          onClick={() =>
            downloadJson(
              createLibraryExport(records),
              `vinyl-destination-${new Date().toISOString().slice(0, 10)}.json`,
            )
          }
        >
          <Download size={18} />
          <span>
            <strong>Export your library</strong>
            <small>Download records and notes as a JSON backup.</small>
          </span>
          <ArrowUpRight size={15} />
        </button>
        <button onClick={() => input.current?.click()} disabled={busy}>
          <Upload size={18} />
          <span>
            <strong>Import a backup</strong>
            <small>
              Preview before adding. Repeated imports won’t duplicate records.
            </small>
          </span>
          <ArrowUpRight size={15} />
        </button>
        <button onClick={legacy} disabled={busy}>
          <Download size={18} />
          <span>
            <strong>Bring over your old library</strong>
            <small>Back up and import records from this browser.</small>
          </span>
          <ArrowUpRight size={15} />
        </button>
        <button onClick={onManual} disabled={busy}>
          <span className="tool-plus">+</span>
          <span>
            <strong>Add a record manually</strong>
            <small>For records you can’t find in the catalog.</small>
          </span>
          <ArrowUpRight size={15} />
        </button>
      </div>
      <input
        ref={input}
        type="file"
        accept="application/json,.json"
        hidden
        onChange={(e) => void readFile(e.target.files?.[0])}
      />
      {preview && (
        <section className="import-preview">
          <h3>Ready to import</h3>
          <p>
            {preview.records.length} records · {preview.duplicates} duplicate
            entries merged
          </p>
          <p className="muted">
            {preview.unresolved} pressings to identify later.{" "}
            {preview.skipped > 0
              ? `${preview.skipped} unsaved suggestions skipped.`
              : ""}{" "}
            Existing notes and copies are preserved.
          </p>
          <button
            className="button primary"
            disabled={busy || !preview.records.length}
            onClick={importRecords}
          >
            {busy ? "Importing…" : "Import records"}
          </button>
        </section>
      )}
      {progress && <p role="status">{progress}</p>}
      {error && (
        <p className="inline-error" role="alert">
          {error}
        </p>
      )}
      {onSignOut && (
        <button className="button" onClick={onSignOut} disabled={busy}>
          Sign out
        </button>
      )}
      <p className="attribution">
        This application uses Discogs’ API but is not affiliated with, sponsored
        or endorsed by Discogs. ‘Discogs’ is a trademark of Zink Media, LLC.
      </p>
    </dialog>
  );
}
