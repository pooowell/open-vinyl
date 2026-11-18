/** The open vinyl mark: a record seen from above. Outer edge, a faint groove, the spindle dot. */
export function LogoMark({ className = "h-4 w-4", title }: { className?: string; title?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} role={title ? "img" : undefined} aria-hidden={title ? undefined : true}>
      {title && <title>{title}</title>}
      <circle cx="16" cy="16" r="14.5" fill="none" stroke="currentColor" strokeWidth="2" />
      <circle cx="16" cy="16" r="9" fill="none" stroke="currentColor" strokeWidth="1" opacity=".45" />
      <circle cx="16" cy="16" r="3" fill="currentColor" />
    </svg>
  );
}
