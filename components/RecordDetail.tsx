"use client";
import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, Star, X } from "lucide-react";
import { Cover, RecordActions } from "@/components/RecordCard";
import ConditionFields from "@/components/ConditionFields";
import ValueEstimate from "@/components/ValueEstimate";
import { apiRequest } from "@/lib/library-client";
import {
  discogsLink,
  newLibraryRecord,
  pressingLine,
  type CatalogRecord,
  type LibraryAction,
  type LibraryRecord,
} from "@/lib/library";

type Track = { position: string; title: string; duration: string };
export default function RecordDetail({
  catalog,
  record,
  busy,
  onClose,
  onAction,
  onSave,
  onFindPressing,
  onSetup,
}: {
  catalog: CatalogRecord;
  record?: LibraryRecord;
  busy: boolean;
  onClose: () => void;
  onAction: (action: LibraryAction, catalog: CatalogRecord) => void;
  onSave: (record: LibraryRecord) => Promise<boolean>;
  onFindPressing: () => void;
  onSetup: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [details, setDetails] = useState(catalog);
  const [tracks, setTracks] = useState<Track[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(!!catalog.releaseId);
  const [rating, setRating] = useState(record?.rating || 0);
  const [publicReview, setPublicReview] = useState(record?.publicReview || "");
  const [notes, setNotes] = useState(record?.notes || "");
  const [condition, setCondition] = useState<LibraryRecord["condition"]>(
    record?.condition || "",
  );
  const [location, setLocation] = useState(record?.location || "");
  const [sealed, setSealed] = useState(record?.sealed || false);
  const [sleeveCondition, setSleeveCondition] = useState<
    LibraryRecord["sleeveCondition"]
  >(record?.sleeveCondition || "");
  const [quantity, setQuantity] = useState(record?.quantity || 1);
  const [saved, setSaved] = useState(false);
  const formBaseline = useRef({
    notes: record?.notes || "",
    publicReview: record?.publicReview || "",
    rating: record?.rating || 0,
    condition: record?.condition || "",
    sealed: record?.sealed || false,
    sleeveCondition: record?.sleeveCondition || "",
    location: record?.location || "",
    quantity: record?.quantity || 1,
  });
  useEffect(() => {
    const node = dialog.current;
    node?.showModal();
    return () => node?.close();
  }, []);
  useEffect(() => {
    if (!catalog.releaseId) return;
    const controller = new AbortController();
    apiRequest<{ catalog: CatalogRecord; tracks: Track[] }>(
      "/api/catalog",
      { kind: "detail", releaseId: catalog.releaseId },
      "POST",
      controller.signal,
    )
      .then((value) => {
        setDetails({ ...value.catalog, barcode: catalog.barcode });
        setTracks(value.tracks);
      })
      .catch((err) => {
        if (!controller.signal.aborted) setError(err.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [catalog.releaseId, catalog.barcode]);
  const link = discogsLink(details);
  async function save(event: React.FormEvent) {
    event.preventDefault();
    const current = record || newLibraryRecord(details);
    if (
      Object.entries(formBaseline.current).some(
        ([key, value]) => current[key as keyof LibraryRecord] !== value,
      )
    ) {
      setError(
        "These details changed in another tab. Copy any unsaved notes, then reopen this record to see the latest version.",
      );
      return;
    }
    const success = await onSave({
      ...current,
      catalog: { ...details, id: current.id },
      notes,
      publicReview,
      rating,
      shareActivity: true,
      condition,
      sealed,
      sleeveCondition,
      location,
      quantity,
    });
    setSaved(success);
    if (success)
      formBaseline.current = {
        notes,
        publicReview,
        rating,
        condition,
        sealed,
        sleeveCondition,
        location,
        quantity,
      };
    setError(
      success
        ? ""
        : "Your details couldn’t be saved. They’re still here; close this panel and refresh your library before retrying.",
    );
  }
  return (
    <dialog
      className="record-dialog"
      ref={dialog}
      onCancel={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      aria-labelledby="record-detail-title"
    >
      <div className="drawer-inner">
        <header className="drawer-header">
          <span className="eyebrow">Record details</span>
          <button
            type="button"
            className="icon-button"
            onClick={onClose}
            aria-label="Close record details"
          >
            <X size={19} />
          </button>
        </header>
        <Cover record={details} priority />
        <div className="detail-heading">
          <h2 id="record-detail-title">{details.title}</h2>
          <p>{details.artist}</p>
        </div>
        <RecordActions
          record={record}
          busy={busy}
          onAction={(action) => onAction(action, details)}
        />
        <p className="detail-pressing">{pressingLine(details)}</p>
        {record?.owned && (
          <button className="text-button" onClick={onSetup}>
            {details.releaseId ? "Change pressing" : "Identify your pressing"}{" "}
            <ArrowUpRight size={14} />
          </button>
        )}
        {!details.releaseId && (
          <button className="text-button" onClick={onFindPressing}>
            Find the right pressing <ArrowUpRight size={14} />
          </button>
        )}
        <dl className="detail-facts">
          <div>
            <dt>Label</dt>
            <dd>{details.label || "—"}</dd>
          </div>
          <div>
            <dt>Catalog no.</dt>
            <dd>{details.catalogNumber || "—"}</dd>
          </div>
          <div>
            <dt>Genres</dt>
            <dd>{details.genres.join(", ") || "—"}</dd>
          </div>
          <div>
            <dt>Styles</dt>
            <dd>{details.styles.slice(0, 4).join(", ") || "—"}</dd>
          </div>
        </dl>
        {error && (
          <p role="alert" className="inline-error">
            {error}
          </p>
        )}
        {link && (
          <a
            className="source-link"
            href={link}
            target="_blank"
            rel="noreferrer"
          >
            Data provided by Discogs <ArrowUpRight size={13} />
          </a>
        )}
        {record && (record.owned || record.wanted) && (
          <form
            className="detail-form"
            onSubmit={save}
            onChange={() => setSaved(false)}
          >
            <h3>Rating & review</h3>
            <div
              className="rating-picker"
              role="group"
              aria-label="Your rating"
            >
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  type="button"
                  key={n}
                  aria-label={`Rate ${n} out of 5`}
                  aria-pressed={rating === n}
                  onClick={() => {
                    setRating(rating === n ? 0 : n);
                    setSaved(false);
                  }}
                >
                  <Star
                    size={25}
                    fill={n <= rating ? "currentColor" : "none"}
                  />
                </button>
              ))}
              {rating > 0 && (
                <button
                  type="button"
                  className="text-button"
                  onClick={() => {
                    setRating(0);
                    setSaved(false);
                  }}
                >
                  Clear
                </button>
              )}
            </div>
            <label>
              Public review
              <textarea
                rows={4}
                maxLength={3000}
                value={publicReview}
                onChange={(e) => setPublicReview(e.target.value)}
                placeholder="What do you think of this album?"
              />
            </label>
            <p className="form-help">Shown when your profile is public.</p>
            <details className="copy-details">
              <summary>Your copy · optional</summary>
              <div className="copy-fields">
                <ConditionFields
                  value={{ condition, sealed, sleeveCondition }}
                  onChange={(next) => {
                    setCondition(next.condition);
                    setSealed(next.sealed);
                    setSleeveCondition(next.sleeveCondition);
                    setSaved(false);
                  }}
                />
                <div className="field-row">
                  <label>
                    Copies
                    <input
                      type="number"
                      min={1}
                      max={100}
                      value={quantity}
                      onChange={(e) => setQuantity(Number(e.target.value))}
                    />
                  </label>
                </div>
                <label>
                  Shelf or location
                  <input
                    value={location}
                    maxLength={200}
                    placeholder="Living room, shelf A"
                    onChange={(e) => setLocation(e.target.value)}
                  />
                </label>
                <label>
                  Private notes
                  <textarea
                    value={notes}
                    maxLength={5000}
                    placeholder="Notes"
                    onChange={(e) => setNotes(e.target.value)}
                    rows={4}
                  />
                </label>
              </div>
            </details>
            <button className="button primary" disabled={busy}>
              {busy ? "Saving…" : saved ? "Saved" : "Save details"}
            </button>
          </form>
        )}
        {record?.owned && <ValueEstimate record={record} />}
        <section className="tracklist">
          <h3>
            Tracklist {loading && <span className="muted"> / loading</span>}
          </h3>
          {tracks.length > 0 ? (
            <ol>
              {tracks.map((track, index) => (
                <li key={`${index}-${track.position}`}>
                  <span>{track.position}</span>
                  <span>{track.title}</span>
                  <span>{track.duration}</span>
                </li>
              ))}
            </ol>
          ) : (
            !loading && <p className="muted">No tracklist available.</p>
          )}
        </section>
      </div>
    </dialog>
  );
}
