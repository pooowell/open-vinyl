// This module is loaded only after the scanner is opened. Frames and photos stay on-device.
import {
  BarcodeFormat,
  BinaryBitmap,
  DecodeHintType,
  HybridBinarizer,
  MultiFormatOneDReader,
  NotFoundException,
  ChecksumException,
  FormatException,
  RGBLuminanceSource,
  type Result,
} from "@zxing/library";
import { expandUpce, normalizeBarcode } from "@/lib/barcode";

function makeReader() {
  const hints = new Map<DecodeHintType, unknown>([
    [
      DecodeHintType.POSSIBLE_FORMATS,
      [
        BarcodeFormat.EAN_13,
        BarcodeFormat.EAN_8,
        BarcodeFormat.UPC_A,
        BarcodeFormat.UPC_E,
      ],
    ],
    [DecodeHintType.TRY_HARDER, true],
  ]);
  const reader = new MultiFormatOneDReader(hints);
  return { decode: (bitmap: BinaryBitmap) => reader.decode(bitmap, hints) };
}
function decodedValue(result: Result) {
  return result.getBarcodeFormat() === BarcodeFormat.UPC_E
    ? expandUpce(result.getText())
    : normalizeBarcode(result.getText());
}
function miss(error: unknown) {
  return (
    error instanceof NotFoundException ||
    error instanceof ChecksumException ||
    error instanceof FormatException
  );
}

/** Rotate the canvas ourselves so upright and sideways sleeves decode identically. */
function readImage(
  reader: ReturnType<typeof makeReader>,
  canvas: HTMLCanvasElement,
  image: CanvasImageSource,
  width: number,
  height: number,
) {
  for (const rotated of [false, true]) {
    canvas.width = rotated ? height : width;
    canvas.height = rotated ? width : height;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("Image preview unavailable");
    context.fillStyle = "white";
    context.fillRect(0, 0, canvas.width, canvas.height);
    if (rotated) {
      context.translate(height, 0);
      context.rotate(Math.PI / 2);
    }
    context.drawImage(image, 0, 0, width, height);
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
    const gray = new Uint8ClampedArray(canvas.width * canvas.height);
    for (let i = 0; i < gray.length; i++) {
      const offset = i * 4;
      gray[i] =
        (306 * pixels[offset] +
          601 * pixels[offset + 1] +
          117 * pixels[offset + 2] +
          512) >>
        10;
    }
    const source = new RGBLuminanceSource(gray, canvas.width, canvas.height);
    try {
      const code = decodedValue(
        reader.decode(new BinaryBitmap(new HybridBinarizer(source))),
      );
      if (code) return code;
    } catch (error) {
      if (!miss(error)) throw error;
    }
  }
  return null;
}

export async function startBarcodeCamera(
  video: HTMLVideoElement,
  signal: AbortSignal,
  onResult: (code: string) => void,
  onError: (error: unknown) => void,
) {
  signal.throwIfAborted();
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia)
    throw new DOMException("Camera unavailable", "NotFoundError");
  let stream: MediaStream | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  const stop = () => {
    stopped = true;
    clearTimeout(timer);
    stream?.getTracks().forEach((track) => track.stop());
    if (stream && video.srcObject === stream) {
      video.pause();
      video.srcObject = null;
    }
    signal.removeEventListener("abort", stop);
  };
  signal.addEventListener("abort", stop, { once: true });
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: { ideal: "environment" },
        width: { ideal: 1280 },
        height: { ideal: 720 },
      },
    });
    // Permission prompts can resolve after the dialog has already been closed.
    if (signal.aborted) {
      stop();
      signal.throwIfAborted();
    }
    video.srcObject = stream;
    video.muted = true;
    video.playsInline = true;
    await video.play();
    if (signal.aborted) {
      stop();
      signal.throwIfAborted();
    }
    const reader = makeReader(),
      canvas = document.createElement("canvas");
    let lastCode = "",
      matches = 0;
    const scan = () => {
      if (stopped || signal.aborted) return;
      try {
        if (video.readyState >= 2 && video.videoWidth) {
          const scale = Math.min(
            1,
            1280 / Math.max(video.videoWidth, video.videoHeight),
          );
          const code = readImage(
            reader,
            canvas,
            video,
            Math.round(video.videoWidth * scale),
            Math.round(video.videoHeight * scale),
          );
          if (code) {
            matches = code === lastCode ? matches + 1 : 1;
            lastCode = code;
            if (matches >= 2) {
              stop();
              onResult(code);
              return;
            }
          } else {
            matches = 0;
          }
        }
      } catch (error) {
        if (!miss(error)) {
          stop();
          onError(error);
          return;
        }
        matches = 0;
      }
      timer = setTimeout(scan, 220);
    };
    timer = setTimeout(scan, 100);
    return { stop };
  } catch (error) {
    stop();
    throw error;
  }
}

export async function readBarcodePhoto(
  file: File,
  signal: AbortSignal,
): Promise<string> {
  if (!file.type.startsWith("image/"))
    throw new Error("Choose a photo of the barcode.");
  if (file.size > 20_000_000)
    throw new Error("Choose a photo smaller than 20 MB.");
  signal.throwIfAborted();
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    try {
      await image.decode();
    } catch {
      throw new Error(
        "This photo couldn’t be opened. Try a JPG or PNG, or enter the barcode below.",
      );
    }
    signal.throwIfAborted();
    const scale = Math.min(
      1,
      1800 / Math.max(image.naturalWidth, image.naturalHeight),
    );
    const width = Math.max(1, Math.round(image.naturalWidth * scale)),
      height = Math.max(1, Math.round(image.naturalHeight * scale));
    const canvas = document.createElement("canvas"),
      reader = makeReader();
    const code = readImage(reader, canvas, image, width, height);
    if (code) return code;
    throw new Error(
      "No barcode found. Try a closer, well-lit photo with the whole barcode visible, or enter its number below.",
    );
  } finally {
    URL.revokeObjectURL(url);
  }
}
