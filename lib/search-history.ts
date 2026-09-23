const limit = 8;
const key = (username: string) =>
  `vinyl-destination:recent-searches:${username}`;

export function recentSearches(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  return value
    .filter((query): query is string => typeof query === "string")
    .map((query) => query.trim())
    .filter((query) => {
      if (!query || query.length > 200 || seen.has(query.toLowerCase()))
        return false;
      seen.add(query.toLowerCase());
      return true;
    })
    .slice(0, limit);
}
export function readSearchHistory(username: string): string[] {
  try {
    return recentSearches(
      JSON.parse(localStorage.getItem(key(username)) || "[]"),
    );
  } catch {
    return [];
  }
}
export function rememberSearch(username: string, query: string) {
  const next = recentSearches([query, ...readSearchHistory(username)]);
  try {
    localStorage.setItem(key(username), JSON.stringify(next));
  } catch {
    /* Search works without browser storage. */
  }
  return next;
}
export function clearSearchHistory(username: string) {
  try {
    localStorage.removeItem(key(username));
  } catch {
    /* Browser storage may be disabled. */
  }
}
