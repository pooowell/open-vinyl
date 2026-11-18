"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";
import { addToCollection, lookup, type LookupState } from "../actions";
import { startScanner } from "./camera";
import { Cover } from "@/components/cover";

type Added = { key: string; outcome: "added" | "already" };

export function Scanner() {
  const video = useRef<HTMLVideoElement>(null);
  const stopRef = useRef<(() => void) | null>(null);
  const [camera, setCamera] = useState<"off" | "starting" | "on">("off");
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [manual, setManual] = useState("");
  const [result, setResult] = useState<LookupState>({ status: "idle" });
  const [added, setAdded] = useState<Added | null>(null);
  const [addError, setAddError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => () => stopRef.current?.(), []);

  function find(code: string) {
    setAdded(null);
    setAddError(null);
    startTransition(async () => setResult(await lookup(code)));
  }

  async function startCamera() {
    setCameraError(null);
    setCamera("starting");
    try {
      stopRef.current = await startScanner(video.current!, (code) => {
        stopRef.current = null;
        setCamera("off");
        if (navigator.vibrate) navigator.vibrate(60);
        setManual(code);
        find(code);
      });
      setCamera("on");
    } catch (e) {
      setCamera("off");
      const name = (e as Error).name;
      setCameraError(
        name === "NotAllowedError"
          ? "Camera access was blocked. Allow it in your browser settings, or type the barcode below."
          : window.isSecureContext
            ? "Couldn't start the camera. Type the barcode below instead."
            : "The camera needs HTTPS. Type the barcode below, or open the app over HTTPS.",
      );
    }
  }

  function stopCamera() {
    stopRef.current?.();
    stopRef.current = null;
    setCamera("off");
  }

  function add(barcode: string, albumId: string, releaseId: number | null) {
    const key = `${albumId}:${releaseId ?? ""}`;
    setAddError(null);
    startTransition(async () => {
      const r = await addToCollection(barcode, albumId, releaseId);
      if (r.ok) setAdded({ key, outcome: r.outcome });
      else setAddError(r.message);
    });
  }

  return (
    <div className="grid gap-6">
      <div className="relative aspect-[4/3] w-full overflow-hidden rounded-2xl border border-line bg-surface">
        <video ref={video} muted playsInline className={`h-full w-full object-cover ${camera === "on" ? "" : "hidden"}`} />
        {camera === "on" ? (
          <>
            <div className="pointer-events-none absolute inset-x-[12%] top-1/2 h-[30%] -translate-y-1/2 rounded-xl border-2 border-foreground/80" />
            <button onClick={stopCamera} className="btn-ghost absolute bottom-3 right-3 bg-background/70">Stop camera</button>
          </>
        ) : (
          <div className="absolute inset-0 grid place-items-center p-6 text-center">
            <div className="grid justify-items-center gap-3">
              <button onClick={startCamera} className="btn-primary px-6 py-3 text-base" disabled={camera === "starting"}>
                {camera === "starting" ? "Starting camera…" : result.status === "idle" ? "Start camera" : "Scan another"}
              </button>
              {cameraError && <p className="max-w-sm text-sm text-warn">{cameraError}</p>}
            </div>
          </div>
        )}
      </div>

      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (manual.trim()) find(manual.trim());
        }}
      >
        <label htmlFor="barcode" className="sr-only">Barcode digits</label>
        <input id="barcode" inputMode="numeric" autoComplete="off" placeholder="Barcode digits, e.g. 0 93624 95217 6"
               value={manual} onChange={(e) => setManual(e.target.value)} className="input font-mono" />
        <button className="btn-ghost shrink-0" disabled={pending}>Look up</button>
      </form>

      {pending && result.status === "idle" && <p className="text-secondary">Looking up…</p>}
      <Result state={result} pending={pending} added={added} addError={addError} onAdd={add} />
    </div>
  );
}

function Result({ state, pending, added, addError, onAdd }: {
  state: LookupState;
  pending: boolean;
  added: Added | null;
  addError: string | null;
  onAdd: (barcode: string, albumId: string, releaseId: number | null) => void;
}) {
  if (state.status === "idle") return null;
  if (state.status === "error") return <p className="text-warn">{state.message}</p>;
  if (state.match === "none")
    return (
      <div className="grid gap-1 rounded-2xl border border-line bg-surface p-5">
        <p className="font-medium">No record with barcode <span className="font-mono">{state.barcode}</span></p>
        <p className="text-sm text-secondary">Check the digits, or try another barcode on the sleeve or sticker. Many records from before 1980 have none.</p>
      </div>
    );

  const addedLabel = (key: string) =>
    added?.key === key ? (added.outcome === "added" ? "Added ✓" : "Already in your collection") : null;

  return (
    <div className="grid gap-4">
      {state.match === "several_albums" && (
        <p className="text-sm text-secondary">This barcode is used by more than one album. Pick yours.</p>
      )}
      {state.albums.map((album) => {
        const ps = album.pressings?.items ?? [];
        const one = ps.length === 1 ? ps[0] : null;
        const albumKey = `${album.id}:${one?.id ?? ""}`;
        return (
          <article key={album.id} className="grid gap-4 rounded-2xl border border-line bg-surface p-4 sm:grid-cols-[160px_1fr]">
            <Cover src={album.cover} alt={album.title} />
            <div className="grid content-start gap-3">
              <div>
                <h2 className="text-xl font-semibold text-balance">{album.title}</h2>
                <p className="text-secondary">{[album.artist, album.year].filter(Boolean).join(" · ")}</p>
              </div>
              {one ? (
                <p className="text-sm text-secondary">Pressing: <span className="text-foreground">{describe(one)}</span></p>
              ) : (
                <p className="text-sm text-secondary">
                  This barcode is on {ps.length} of the album&apos;s {album.pressings?.of_vinyl_versions ?? album.vinyl_versions} vinyl
                  pressings. Add the album now, or pick your pressing below if you know it.
                </p>
              )}
              <div className="flex flex-wrap items-center gap-3">
                <button className="btn-primary" disabled={pending || Boolean(addedLabel(albumKey))}
                        onClick={() => onAdd(state.barcode, album.id, one?.id ?? null)}>
                  {addedLabel(albumKey) ?? "Add to collection"}
                </button>
                {addedLabel(albumKey) && <Link href="/collection" className="text-sm text-secondary underline">See collection</Link>}
              </div>
              {!one && ps.length > 1 && (
                <details className="rounded-xl border border-line">
                  <summary className="cursor-pointer px-4 py-2 text-sm text-secondary">Pick the exact pressing</summary>
                  <ul className="divide-y divide-line">
                    {ps.map((p) => {
                      const key = `${album.id}:${p.id}`;
                      return (
                        <li key={p.id} className="flex items-center justify-between gap-3 px-4 py-2 text-sm">
                          <span className="min-w-0">{describe(p)}</span>
                          <button className="btn-ghost shrink-0 px-3 py-1" disabled={pending || Boolean(addedLabel(key))}
                                  onClick={() => onAdd(state.barcode, album.id, p.id)}>
                            {addedLabel(key) ?? "This one"}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                  <p className="px-4 pb-3 text-xs text-secondary">
                    The back cover&apos;s small print (&ldquo;Made in…&rdquo;, label name) and the etching near the center label usually tell them apart.
                  </p>
                </details>
              )}
              {addError && <p className="text-sm text-warn">{addError}</p>}
            </div>
          </article>
        );
      })}
    </div>
  );
}

function describe(p: { country: string | null; year: number | null; label: { name: string; catno: string | null }[]; format_text: string | null }) {
  const where = [p.country, p.year].filter(Boolean).join(" ");
  const label = p.label[0] ? [p.label[0].name, p.label[0].catno].filter(Boolean).join(" ") : "";
  return [where || "Unknown year", label, p.format_text].filter(Boolean).join(" · ");
}
