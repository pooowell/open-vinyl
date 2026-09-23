"use client";
import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  Camera,
  ImagePlus,
  LoaderCircle,
  ScanBarcode,
  X,
} from "lucide-react";
import {
  cameraErrorMessage,
  expandUpce,
  normalizeBarcode,
} from "@/lib/barcode";

type Status = "starting" | "scanning" | "paused" | "error" | "photo";
export default function BarcodeScanner({
  onClose,
  onDetected,
}: {
  onClose: () => void;
  onDetected: (code: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null),
    video = useRef<HTMLVideoElement>(null),
    fileInput = useRef<HTMLInputElement>(null);
  const controller = useRef<AbortController | null>(null);
  const [attempt, setAttempt] = useState(0),
    [status, setStatus] = useState<Status>("starting");
  const [error, setError] = useState(""),
    [number, setNumber] = useState(""),
    [numberError, setNumberError] = useState("");
  const [hint, setHint] = useState(false);
  useEffect(() => {
    const node = dialog.current;
    node?.showModal();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      node?.close();
      controller.current?.abort();
      document.body.style.overflow = previousOverflow;
    };
  }, []);
  useEffect(() => {
    const session = new AbortController();
    controller.current = session;
    // Reflect the lifecycle of the external camera session.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setStatus("starting");
    setError("");
    setHint(false);
    import("@/lib/barcode-scanner")
      .then(async ({ startBarcodeCamera }) => {
        if (session.signal.aborted || !video.current) return;
        await startBarcodeCamera(
          video.current,
          session.signal,
          (code) => {
            if (!session.signal.aborted) {
              session.abort();
              onDetected(code);
            }
          },
          (issue) => {
            if (!session.signal.aborted) {
              setError(cameraErrorMessage(issue));
              setStatus("error");
            }
          },
        );
        if (!session.signal.aborted) setStatus("scanning");
      })
      .catch((issue) => {
        if (!session.signal.aborted) {
          setError(cameraErrorMessage(issue));
          setStatus("error");
        }
      });
    const timeout = setTimeout(() => {
      if (!session.signal.aborted) setHint(true);
    }, 12000);
    const pause = () => {
      controller.current?.abort();
      setStatus("paused");
    };
    const hidden = () => {
      if (document.visibilityState === "hidden") pause();
    };
    document.addEventListener("visibilitychange", hidden);
    window.addEventListener("pagehide", pause);
    return () => {
      session.abort();
      clearTimeout(timeout);
      document.removeEventListener("visibilitychange", hidden);
      window.removeEventListener("pagehide", pause);
    };
  }, [attempt, onDetected]);
  function close() {
    controller.current?.abort();
    onClose();
  }
  async function readPhoto(file?: File) {
    if (!file) return;
    controller.current?.abort();
    const session = new AbortController();
    controller.current = session;
    setStatus("photo");
    setError("");
    try {
      const { readBarcodePhoto } = await import("@/lib/barcode-scanner");
      const code = await readBarcodePhoto(file, session.signal);
      if (!session.signal.aborted) {
        session.abort();
        onDetected(code);
      }
    } catch (issue) {
      if (!session.signal.aborted) {
        setError(
          issue instanceof Error
            ? issue.message
            : "This photo couldn’t be read. Try another photo or enter the number below.",
        );
        setStatus("error");
      }
    } finally {
      if (fileInput.current) fileInput.current.value = "";
    }
  }
  function submitNumber(event: React.FormEvent) {
    event.preventDefault();
    const code =
      normalizeBarcode(number) || expandUpce(number.replace(/[\s-]/g, ""));
    if (!code) {
      setNumberError(
        "Check all the digits, including any small numbers at either end of the barcode.",
      );
      return;
    }
    controller.current?.abort();
    onDetected(code);
  }
  return (
    <dialog
      ref={dialog}
      className="scanner-dialog"
      aria-labelledby="scanner-title"
      aria-describedby="scanner-description"
      onCancel={close}
    >
      <header className="drawer-header">
        <div>
          <span className="eyebrow">ADD A RECORD</span>
          <h2 id="scanner-title">Scan a barcode</h2>
        </div>
        <button
          className="icon-button"
          onClick={close}
          aria-label="Close scanner"
        >
          <X size={21} />
        </button>
      </header>
      <p id="scanner-description">
        Point your camera at the barcode on the sleeve.
      </p>
      <div
        className={`scanner-preview ${status === "scanning" ? "is-scanning" : ""}`}
      >
        <video
          ref={video}
          autoPlay
          muted
          playsInline
          aria-label="Barcode camera preview"
        />
        {status === "scanning" ? (
          <div className="scan-guide" aria-hidden="true">
            <i />
            <i />
            <i />
            <i />
            <span>Keep the whole barcode in view</span>
          </div>
        ) : (
          <div className="scanner-placeholder">
            {status === "starting" || status === "photo" ? (
              <LoaderCircle size={29} className="spin" />
            ) : (
              <ScanBarcode size={45} strokeWidth={1} />
            )}
            <span role="status">
              {status === "starting"
                ? "Starting camera…"
                : status === "photo"
                  ? "Reading your photo…"
                  : status === "paused"
                    ? "Camera paused"
                    : "Use a photo or enter the number"}
            </span>
          </div>
        )}
      </div>
      <div className="scan-status" role="status">
        {status === "scanning"
          ? hint
            ? "Not picking it up? Move back a little and avoid glare. You can also use a photo."
            : "Hold steady. Matching albums will open automatically."
          : "Only the barcode number is searched. Photos stay on your device."}
      </div>
      {error && (
        <p className="inline-error" role="alert">
          {error}
        </p>
      )}
      <div className="scanner-options">
        <button
          className="button"
          onClick={() => fileInput.current?.click()}
          disabled={status === "photo"}
        >
          <ImagePlus size={17} />
          Use a photo
        </button>
        {(status === "paused" || status === "error") && (
          <button
            className="button"
            onClick={() => setAttempt((value) => value + 1)}
          >
            <Camera size={17} />
            {status === "paused" ? "Resume camera" : "Try camera again"}
          </button>
        )}
      </div>
      <input
        ref={fileInput}
        type="file"
        accept="image/*"
        hidden
        aria-label="Barcode photo"
        onChange={(event) => void readPhoto(event.target.files?.[0])}
      />
      <form className="barcode-entry" onSubmit={submitNumber}>
        <label htmlFor="barcode-number">Or enter the barcode number</label>
        <div>
          <input
            id="barcode-number"
            value={number}
            onChange={(event) => {
              setNumber(event.target.value);
              setNumberError("");
            }}
            inputMode="numeric"
            autoComplete="off"
            maxLength={30}
            placeholder="Numbers below the bars"
            aria-invalid={!!numberError}
            aria-describedby={numberError ? "barcode-error" : undefined}
          />
          <button
            className="button primary"
            disabled={!number.trim()}
            aria-label="Find barcode"
          >
            <ArrowRight size={19} />
          </button>
        </div>
        {numberError && (
          <p id="barcode-error" className="inline-error" role="alert">
            {numberError}
          </p>
        )}
      </form>
    </dialog>
  );
}
