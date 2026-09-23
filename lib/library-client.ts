import {
  recordSchema,
  type CatalogRecord,
  type LibraryRecord,
} from "@/lib/library";
import { selectPressing } from "@/lib/pressings";
const basePath = (process.env.NEXT_PUBLIC_APP_BASE_PATH || "").replace(
  /\/$/,
  "",
);
export class RequestError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}
export async function apiRequest<T>(
  path: string,
  body?: unknown,
  method = "POST",
  signal?: AbortSignal,
): Promise<T> {
  const response = await fetch(`${basePath}${path}`, {
    method: body === undefined ? "GET" : method,
    headers:
      body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store",
    signal,
  });
  const value = await response.json();
  if (!response.ok)
    throw new RequestError(
      value.error || value.message || "The request failed. Please try again.",
      response.status,
    );
  return value as T;
}
function openPreviewDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("vinyl-destination-preview", 1);
    request.onupgradeneeded = () =>
      request.result.createObjectStore("records", { keyPath: "id" });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(new Error("Browser storage is unavailable."));
  });
}
export async function loadRecords(
  mode: "cloud" | "local",
): Promise<LibraryRecord[]> {
  if (mode === "cloud")
    return (await apiRequest<{ records: LibraryRecord[] }>("/api/library"))
      .records;
  const db = await openPreviewDb();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction("records", "readonly");
      const request = tx.objectStore("records").getAll();
      request.onsuccess = () =>
        resolve(request.result.map((r) => recordSchema.parse(r)));
      request.onerror = () =>
        reject(new Error("Your local library couldn’t be read."));
    });
  } finally {
    db.close();
  }
}
export async function saveRecord(
  mode: "cloud" | "local",
  record: LibraryRecord,
): Promise<LibraryRecord> {
  if (mode === "cloud")
    return (
      await apiRequest<{ record: LibraryRecord }>("/api/library", record, "PUT")
    ).record;
  const db = await openPreviewDb();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction("records", "readwrite"),
        store = tx.objectStore("records");
      const request = store.get(record.id);
      let saved: LibraryRecord;
      request.onsuccess = () => {
        if ((request.result?.version || 0) !== record.version) {
          tx.abort();
          reject(
            new RequestError(
              "This record changed in another tab. Refresh and try again.",
              409,
            ),
          );
          return;
        }
        saved = {
          ...record,
          version: record.version + 1,
          updatedAt: new Date().toISOString(),
        };
        store.put(saved);
      };
      tx.oncomplete = () => resolve(saved);
      tx.onerror = () =>
        reject(new Error("This record couldn’t be saved. Please try again."));
      tx.onabort = () =>
        reject(
          new Error(
            "The save was interrupted. Refresh your library and try again.",
          ),
        );
    });
  } finally {
    db.close();
  }
}
export function downloadJson(value: unknown, filename: string) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(value, null, 2)], { type: "application/json" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function savePressing(
  mode: "cloud" | "local",
  record: LibraryRecord,
  catalog: CatalogRecord,
): Promise<LibraryRecord> {
  if (mode === "cloud")
    return (
      await apiRequest<{ record: LibraryRecord }>(
        "/api/library",
        { id: record.id, version: record.version, catalog },
        "PATCH",
      )
    ).record;
  const db = await openPreviewDb();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction("records", "readwrite");
      const store = tx.objectStore("records");
      let saved: LibraryRecord;
      const sourceRequest = store.get(record.id);
      sourceRequest.onsuccess = () => {
        const source = sourceRequest.result;
        if (!source || source.version !== record.version) {
          reject(
            new RequestError(
              "This record changed. Refresh your library and try again.",
              409,
            ),
          );
          tx.abort();
          return;
        }
        const targetRequest = store.get(`release:${catalog.releaseId}`);
        targetRequest.onsuccess = () => {
          try {
            const target = targetRequest.result;
            saved = {
              ...selectPressing(
                recordSchema.parse(source),
                catalog,
                target && target.id !== record.id
                  ? recordSchema.parse(target)
                  : undefined,
              ),
              version: (target?.version || source.version) + 1,
              updatedAt: new Date().toISOString(),
            };
            if (saved.id !== record.id) store.delete(record.id);
            store.put(saved);
          } catch (error) {
            reject(error);
            tx.abort();
          }
        };
      };
      tx.oncomplete = () => resolve(saved);
      tx.onerror = tx.onabort = () =>
        reject(
          new Error("This pressing couldn’t be saved. Refresh and try again."),
        );
    });
  } finally {
    db.close();
  }
}
