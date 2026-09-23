/** Keep leading zeroes: UPC/EAN identifiers are strings, never numbers. */
export function normalizeBarcode(input: string): string | null {
  const code = input.trim().replace(/[\s-]/g, "");
  if (!/^(?:\d{8}|\d{12}|\d{13}|\d{14})$/.test(code)) return null;
  let sum = 0;
  for (
    let i = code.length - 2, weight = 3;
    i >= 0;
    i--, weight = weight === 3 ? 1 : 3
  ) {
    sum += Number(code[i]) * weight;
  }
  return (10 - (sum % 10)) % 10 === Number(code.at(-1)) ? code : null;
}

/** UPC-E encodes a zero-suppressed UPC-A; use the full number for catalog lookup. */
export function expandUpce(code: string): string | null {
  if (!/^[01]\d{7}$/.test(code)) return null;
  const [system, a, b, c, d, e, last, check] = code;
  const body = "012".includes(last)
    ? `${a}${b}${last}0000${c}${d}${e}`
    : last === "3"
      ? `${a}${b}${c}00000${d}${e}`
      : last === "4"
        ? `${a}${b}${c}${d}00000${e}`
        : `${a}${b}${c}${d}${e}0000${last}`;
  return normalizeBarcode(`${system}${body}${check}`);
}

export function cameraErrorMessage(error: unknown): string {
  const name =
    error && typeof error === "object" && "name" in error ? error.name : "";
  if (name === "NotAllowedError" || name === "SecurityError")
    return "Camera access is blocked. Allow it in your browser’s site settings, or use a photo or the barcode number below.";
  if (name === "NotFoundError" || name === "OverconstrainedError")
    return "No camera was found. You can use a photo or enter the barcode number below.";
  if (name === "NotReadableError" || name === "AbortError")
    return "The camera is busy. Close other camera apps and try again, or use a photo.";
  return "The camera couldn’t start. Try again, use a photo, or enter the barcode number below.";
}
