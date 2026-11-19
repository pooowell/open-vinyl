/** Two records framing the hero, one on each side, half off the screen and clear of the text: grooves,
 *  a light streak across them, and a white label printed with the Open Vinyl mark and name. They turn
 *  slowly. Phones get the bottom half of one record at the top of the hero. */
export function HeroRecords() {
  return (
    <div className="hero-records" aria-hidden="true">
      <span className="hero-record hero-record--left"><span className="hero-record__disc"><Label id="left" /></span></span>
      <span className="hero-record hero-record--right"><span className="hero-record__disc"><Label id="right" /></span></span>
    </div>
  );
}

/** The label, in the logo's colours: black, a white outer ring and a faint white groove, with "open
 *  vinyl" set like the wordmark and curved over the top. The centre is a real hole (cut in CSS). */
function Label({ id }: { id: string }) {
  return (
    <svg viewBox="0 0 100 100" className="hero-record__label">
      <defs>
        {/* starts at the left and runs clockwise over the top, so 25% is the top centre */}
        <path id={`hero-label-${id}`} d="M 50 50 m -31 0 a 31 31 0 1 1 62 0 a 31 31 0 1 1 -62 0" />
      </defs>
      <circle cx="50" cy="50" r="50" fill="#0b0b0b" />
      <circle cx="50" cy="50" r="45" fill="none" stroke="#f1efea" strokeWidth="2.5" />
      <circle cx="50" cy="50" r="20" fill="none" stroke="#f1efea" strokeWidth="1.2" opacity=".45" />
      <text fill="#f1efea" fontSize="12" fontWeight="500" letterSpacing="-0.2" textAnchor="middle"
            style={{ fontFamily: "var(--font-geist-sans), system-ui, sans-serif" }}>
        <textPath href={`#hero-label-${id}`} startOffset="25%">open vinyl</textPath>
      </text>
    </svg>
  );
}
