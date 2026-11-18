// Barcode reading on the device. Only the decoded digits ever leave the phone.

type Detector = { detect(source: CanvasImageSource): Promise<{ rawValue: string }[]> };
declare global {
  interface Window {
    BarcodeDetector?: {
      new (opts: { formats: string[] }): Detector;
      getSupportedFormats(): Promise<string[]>;
    };
  }
}

const FORMATS = ["ean_13", "ean_8", "upc_a", "upc_e"];

/** Start the rear camera into `video` and call `onCode` once with the first barcode read. Returns stop(). */
export async function startScanner(video: HTMLVideoElement, onCode: (code: string) => void): Promise<() => void> {
  if (window.BarcodeDetector) {
    const supported = await window.BarcodeDetector.getSupportedFormats();
    if (FORMATS.some((f) => supported.includes(f))) return startNative(video, onCode);
  }
  return startZxing(video, onCode);
}

async function startNative(video: HTMLVideoElement, onCode: (code: string) => void) {
  const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
  video.srcObject = stream;
  await video.play();
  const detector = new window.BarcodeDetector!({ formats: FORMATS });
  let stopped = false;
  const stop = () => {
    stopped = true;
    stream.getTracks().forEach((t) => t.stop());
    video.srcObject = null;
  };
  const tick = async () => {
    if (stopped) return;
    try {
      const codes = await detector.detect(video);
      if (codes[0]?.rawValue) {
        stop();
        onCode(codes[0].rawValue);
        return;
      }
    } catch {
      /* frame not ready yet */
    }
    setTimeout(tick, 150);
  };
  tick();
  return stop;
}

async function startZxing(video: HTMLVideoElement, onCode: (code: string) => void) {
  // Loaded only when the browser has no BarcodeDetector (e.g. Safari, Firefox).
  const { BrowserMultiFormatReader } = await import("@zxing/browser");
  const { BarcodeFormat, DecodeHintType } = await import("@zxing/library");
  const hints = new Map([[DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.EAN_13, BarcodeFormat.EAN_8, BarcodeFormat.UPC_A, BarcodeFormat.UPC_E]]]);
  const reader = new BrowserMultiFormatReader(hints);
  let done = false;
  const controls = await reader.decodeFromConstraints(
    { video: { facingMode: { ideal: "environment" } }, audio: false },
    video,
    (result) => {
      if (result && !done) {
        done = true;
        controls.stop();
        onCode(result.getText());
      }
    },
  );
  return () => controls.stop();
}
