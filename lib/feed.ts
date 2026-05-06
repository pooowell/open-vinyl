export const INITIAL_DISCOVER_COUNT = 20;
export const DISCOVER_PAGE_SIZE = 12;

export function nextVisibleAlbumCount(current: number, total: number): number {
  return Math.min(total, current + DISCOVER_PAGE_SIZE);
}

export function shouldLoadMoreDiscovery(current: number, total: number): boolean {
  return total > 0 && current >= total;
}
