"use client";
import { useEffect, useRef, useState } from "react";
import { ArrowRight, LoaderCircle, X } from "lucide-react";
import { Cover } from "@/components/RecordCard";
import { apiRequest } from "@/lib/library-client";
import { type CatalogRecord, type LibraryRecord } from "@/lib/library";
import { pressingSummary, type PressingOption } from "@/lib/pressings";

export default function CopySetup({
  record,
  onClose,
  onPressing,
}: {
  record: LibraryRecord;
  onClose: () => void;
  onPressing: (
    record: LibraryRecord,
    catalog: CatalogRecord,
  ) => Promise<LibraryRecord>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [options, setOptions] = useState<PressingOption[]>([]);
  const [choice, setChoice] = useState<CatalogRecord | null>(
    record.catalog.releaseId ? record.catalog : null,
  );
  const [page, setPage] = useState(1),
    [hasMore, setHasMore] = useState(false),
    [retry, setRetry] = useState(0);
  const [loading, setLoading] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const lookup = useRef(record.catalog);
  useEffect(() => {
    const node = dialog.current;
    node?.showModal();
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      node?.close();
      document.body.style.overflow = overflow;
    };
  }, []);
  useEffect(() => {
    const session = new AbortController();
    // Fetch and hydrate the choices for this saved album.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoading(true);
    setError("");
    apiRequest<{ pressings: PressingOption[]; hasMore: boolean }>(
      "/api/catalog",
      { kind: "pressings", catalog: lookup.current, page },
      "POST",
      session.signal,
    )
      .then((result) => {
        if (session.signal.aborted) return;
        setOptions((old) => [
          ...new Map(
            [...(page === 1 ? [] : old), ...result.pressings].map((option) => [
              option.catalog.id,
              option,
            ]),
          ).values(),
        ]);
        setHasMore(result.hasMore);
      })
      .catch((issue) => {
        if (!session.signal.aborted) setError(issue.message);
      })
      .finally(() => {
        if (!session.signal.aborted) setLoading(false);
      });
    return () => session.abort();
  }, [page, retry]);
  async function confirmPressing() {
    if (!choice) return;
    setBusy(true);
    setError("");
    try {
      await onPressing(record, choice);
      onClose();
    } catch (issue) {
      setError(
        issue instanceof Error
          ? issue.message
          : "This pressing couldn’t be saved.",
      );
    } finally {
      setBusy(false);
    }
  }
  function close(event?: React.SyntheticEvent) {
    if (busy) {
      event?.preventDefault();
      return;
    }
    onClose();
  }
  return (
    <dialog
      ref={dialog}
      className="copy-setup-dialog tools-dialog"
      onCancel={close}
      aria-labelledby="copy-setup-title"
    >
      <header className="drawer-header">
        <div>
          <span className="eyebrow">SAVED TO YOUR COLLECTION</span>
          <h2 id="copy-setup-title">Which pressing is yours?</h2>
        </div>
        <button
          className="icon-button"
          disabled={busy}
          aria-label="Close copy setup"
          onClick={close}
        >
          <X size={21} />
        </button>
      </header>
      <div className="setup-album">
        <Cover record={record.catalog} />
        <div>
          <strong>{record.catalog.title}</strong>
          <p>{record.catalog.artist}</p>
          <span>
            {record.catalog.releaseId
              ? [
                  record.catalog.year,
                  record.catalog.country,
                  record.catalog.catalogNumber,
                ]
                  .filter(Boolean)
                  .join(" · ")
              : "Album added · pressing unconfirmed"}
          </span>
        </div>
      </div>
      <p className="setup-intro">
        Compare the back cover or label. Open the details for markings near the
        center of the vinyl.
      </p>
      <fieldset className="pressing-options">
        <legend className="visually-hidden">Choose your pressing</legend>
        {options.map((option) => (
          <div
            className={`pressing-option ${choice?.releaseId === option.catalog.releaseId ? "chosen" : ""}`}
            key={option.catalog.id}
          >
            <label>
              <input
                type="radio"
                name="pressing"
                checked={choice?.releaseId === option.catalog.releaseId}
                onChange={() => setChoice(option.catalog)}
              />
              <span>
                <strong>
                  {option.catalog.year || "Year unknown"} ·{" "}
                  {option.catalog.country || "Country unknown"}
                </strong>
                <span>
                  {option.catalog.label || "Label unknown"} ·{" "}
                  {option.catalog.catalogNumber || "Catalog number unknown"}
                </span>
                <small>{option.catalog.formats.join(" · ")}</small>
              </span>
            </label>
            {option.notes && (
              <p className="pressing-notes">{pressingSummary(option)}</p>
            )}
            <details>
              <summary>Identifiers & pressing details</summary>
              {option.notes && (
                <p className="pressing-full-notes">{option.notes}</p>
              )}
              <dl>
                {option.companies.map((company, i) => (
                  <div key={`${company.role}-${i}`}>
                    <dt>{company.role}</dt>
                    <dd>{company.name}</dd>
                  </div>
                ))}
                {option.identifiers.map((identifier, i) => (
                  <div key={`${identifier.type}-${i}`}>
                    <dt>
                      {identifier.type}
                      {identifier.description
                        ? ` · ${identifier.description}`
                        : ""}
                    </dt>
                    <dd>{identifier.value}</dd>
                  </div>
                ))}
              </dl>
              <a
                href={`https://www.discogs.com/release/${option.catalog.releaseId}`}
                target="_blank"
                rel="noreferrer"
              >
                View this pressing on Discogs ↗
              </a>
            </details>
            <a
              className="pressing-source"
              href={`https://www.discogs.com/release/${option.catalog.releaseId}`}
              target="_blank"
              rel="noreferrer"
            >
              Data provided by Discogs ↗
            </a>
          </div>
        ))}
      </fieldset>
      {loading && (
        <p className="value-loading" role="status">
          <LoaderCircle className="spin" size={17} /> Loading pressing details…
        </p>
      )}
      {!loading && !options.length && !error && (
        <p className="setup-intro">
          No matching pressings on this page.{" "}
          {hasMore
            ? "Try the next page."
            : "Your album stays saved so you can identify it later."}
        </p>
      )}
      {hasMore && (
        <button
          className="button"
          disabled={loading}
          onClick={() => setPage((n) => n + 1)}
        >
          More pressings
        </button>
      )}
      <div className="setup-actions">
        <button className="button" disabled={busy} onClick={() => close()}>
          Finish later
        </button>
        <button
          className="button primary"
          disabled={!choice || busy}
          onClick={() => void confirmPressing()}
        >
          {busy ? "Saving…" : "Confirm pressing"}
          <ArrowRight size={16} />
        </button>
      </div>
      {error && (
        <div className="inline-error" role="alert">
          {error}
          <button
            className="text-button"
            disabled={loading || busy}
            onClick={() => setRetry((n) => n + 1)}
          >
            Retry loading pressings
          </button>
        </div>
      )}
    </dialog>
  );
}
