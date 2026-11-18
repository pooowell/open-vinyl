export function Cover({ src, alt }: { src: string | null; alt: string }) {
  return src ? (
    // Cover Art Archive images are linked, not stored, so a plain <img> avoids proxying them.
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt={alt} loading="lazy" className="aspect-square w-full rounded-xl bg-raised object-cover" />
  ) : (
    <div className="grid aspect-square w-full place-items-center rounded-xl bg-raised text-xs text-secondary" aria-label={`${alt}: no cover image`}>
      <svg viewBox="0 0 64 64" className="h-1/2 w-1/2 opacity-40" aria-hidden="true">
        <circle cx="32" cy="32" r="28" fill="none" stroke="currentColor" strokeWidth="2" />
        <circle cx="32" cy="32" r="6" fill="none" stroke="currentColor" strokeWidth="2" />
      </svg>
    </div>
  );
}
