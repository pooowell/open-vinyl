"use client";
import { useEffect, useState } from "react";
import { LoaderCircle, RefreshCw } from "lucide-react";
import { apiRequest } from "@/lib/library-client";
import { formatMoney, gradeLabel, type Valuation } from "@/lib/conditions";
import type { LibraryRecord } from "@/lib/library";

export default function ValueEstimate({ record }: { record: LibraryRecord }) {
  const [value, setValue] = useState<Valuation | null>(null);
  const [loading, setLoading] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const { condition, sealed } = record;
  const releaseId = record.catalog.releaseId;
  useEffect(() => {
    const session = new AbortController();
    // Synchronize the panel with the current pressing and its external price source.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setValue(null);
    if (!releaseId || (!condition && !sealed)) {
      setLoading(false);
      return;
    }
    setLoading(true);
    apiRequest<Valuation>(
      "/api/catalog",
      { kind: "valuation", releaseId, condition, sealed },
      "POST",
      session.signal,
    )
      .then((next) => {
        if (!session.signal.aborted) setValue(next);
      })
      .catch(() => {
        if (!session.signal.aborted)
          setValue({
            state: "unavailable",
            checkedAt: Date.now(),
            assumedMint: sealed,
          });
      })
      .finally(() => {
        if (!session.signal.aborted) setLoading(false);
      });
    return () => session.abort();
  }, [releaseId, condition, sealed, attempt]);
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === "visible") setAttempt((n) => n + 1);
    };
    const interval = setInterval(refresh, 60 * 60 * 1000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);
  return (
    <section className="value-estimate" aria-label="Estimated value">
      <div className="value-heading">
        <h3>Estimated value</h3>
        {releaseId && (condition || sealed) && (
          <button
            className="icon-button"
            aria-label="Refresh estimated value"
            disabled={loading}
            onClick={() => setAttempt((n) => n + 1)}
          >
            <RefreshCw size={15} className={loading ? "spin" : ""} />
          </button>
        )}
      </div>
      <div aria-live="polite">
        {loading ? (
          <p className="value-loading">
            <LoaderCircle size={18} className="spin" /> Checking Discogs…
          </p>
        ) : value?.state === "available" && value.estimate ? (
          <>
            <p className="value-amount">
              {formatMoney(value.estimate)}{" "}
              <span>{value.estimate.currency} / copy</span>
            </p>
            {record.quantity > 1 && (
              <p>
                {formatMoney({
                  ...value.estimate,
                  value: value.estimate.value * record.quantity,
                })}{" "}
                for {record.quantity} copies at this grade.
              </p>
            )}
            <p>
              Discogs price suggestion · {gradeLabel(value.grade || condition)}
            </p>
            <p className="value-disclaimer">
              {value.assumedMint
                ? "Assumes Mint vinyl inside the sealed sleeve. "
                : ""}
              Sleeve condition, shipping, and fees are not included. This is an
              estimate, not a guaranteed sale price.
            </p>
          </>
        ) : (
          <>
            <p className="value-unavailable">
              {!releaseId
                ? "Choose a pressing to estimate its value."
                : !condition && !sealed
                  ? "Choose a condition to estimate its value."
                  : "Estimate unavailable"}
            </p>
            {value?.state === "seller_setup_required" ? (
              <>
                <p>
                  Discogs requires seller settings for condition-based
                  estimates. Once those are complete, tap refresh.
                </p>
                <a
                  className="text-button"
                  href="https://www.discogs.com/settings/seller/"
                  target="_blank"
                  rel="noreferrer"
                >
                  Complete Discogs seller settings ↗
                </a>
              </>
            ) : value?.state === "no_sales" ? (
              <p>
                Discogs has no price suggestion for this pressing and grade yet.
              </p>
            ) : value?.state === "unavailable" ? (
              <p>
                Discogs couldn’t provide a price right now. Your record and
                condition are saved.
              </p>
            ) : null}
          </>
        )}
        {!loading && value?.asking && (
          <div className="asking-price">
            <span>Lowest current listing</span>
            <strong>
              {formatMoney(value.asking)} {value.asking.currency}
            </strong>
            <small>
              Asking price across conditions, not your copy’s estimated value.
            </small>
          </div>
        )}
      </div>
      {releaseId && (
        <a
          className="grading-link"
          href={`https://www.discogs.com/release/${releaseId}`}
          target="_blank"
          rel="noreferrer"
        >
          Data provided by Discogs ↗
        </a>
      )}
      {value && !loading && (
        <small className="value-checked">
          Checked {new Date(value.checkedAt).toLocaleString()}
        </small>
      )}
    </section>
  );
}
