import { describe, expect, it } from "vitest";
import { cameraErrorMessage, expandUpce, normalizeBarcode } from "@/lib/barcode";

describe("sleeve barcodes", () => {
  it("preserves leading zeroes and removes printed spacing", () => {
    expect(normalizeBarcode("0 634904 032418")).toBe("0634904032418");
    expect(normalizeBarcode("634904-032418")).toBe("634904032418");
    expect(normalizeBarcode("96385074")).toBe("96385074");
    expect(normalizeBarcode("10012345000017")).toBe("10012345000017");
  });
  it("rejects partial scans, wrong check digits and non-product content", () => {
    for (const value of ["634904032419", "63490403241", "https://example.com", "634904O32418", "", "123456789012345"]) expect(normalizeBarcode(value)).toBeNull();
  });
  it("expands and validates zero-suppressed UPC-E numbers", () => {
    expect(expandUpce("04252614")).toBe("042100005264");
    expect(expandUpce("04252615")).toBeNull();
    expect(expandUpce("24252614")).toBeNull();
  });
  it("provides a usable fallback when camera access is unavailable", () => {
    expect(cameraErrorMessage({ name: "NotAllowedError" })).toContain("site settings");
    expect(cameraErrorMessage({ name: "NotFoundError" })).toContain("photo");
    expect(cameraErrorMessage({ name: "NotReadableError" })).toContain("busy");
  });
});
