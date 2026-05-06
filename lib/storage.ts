import type { LibraryState, StoredAlbum } from "@/lib/types";

const DB_NAME = "vinyl-destination";
const DB_VERSION = 1;
const STORE_NAME = "state";
const STATE_KEY = "library";
const SETTINGS_KEY = "vinyl-destination-settings";

export interface AppSettings {
  activeView: string;
}

export const defaultLibraryState: LibraryState = {
  albums: {},
  tracks: [],
  imports: [],
  updatedAt: Date.now()
};

export async function loadLibraryState(): Promise<LibraryState> {
  if (typeof indexedDB === "undefined") return defaultLibraryState;
  const db = await openDatabase();
  const stored = await readValue<LibraryState>(db, STATE_KEY);
  return stored ?? defaultLibraryState;
}

export async function saveLibraryState(state: LibraryState): Promise<void> {
  if (typeof indexedDB === "undefined") return;
  const db = await openDatabase();
  await writeValue(db, STATE_KEY, { ...state, updatedAt: Date.now() });
}

export function loadSettings(): AppSettings {
  if (typeof localStorage === "undefined") return { activeView: "discover" };
  try {
    const parsed = JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}") as Partial<AppSettings>;
    return { activeView: parsed.activeView || "discover" };
  } catch {
    return { activeView: "discover" };
  }
}

export function saveSettings(settings: AppSettings): void {
  if (typeof localStorage === "undefined") return;
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}

export function updateAlbumStatus(
  state: LibraryState,
  album: StoredAlbum,
  status: StoredAlbum["status"]
): LibraryState {
  return {
    ...state,
    albums: {
      ...state.albums,
      [album.id]: {
        ...state.albums[album.id],
        ...album,
        status,
        lastUpdated: Date.now()
      }
    },
    updatedAt: Date.now()
  };
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function readValue<T>(db: IDBDatabase, key: string): Promise<T | undefined> {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, "readonly");
    const store = transaction.objectStore(STORE_NAME);
    const request = store.get(key);
    request.onsuccess = () => resolve(request.result as T | undefined);
    request.onerror = () => reject(request.error);
  });
}

function writeValue<T>(db: IDBDatabase, key: string, value: T): Promise<void> {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, "readwrite");
    const store = transaction.objectStore(STORE_NAME);
    const request = store.put(value, key);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}
