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

/** The label, in the logo's colours: black, a white outer ring, a faint white groove, the white dot as
 *  the spindle, and "open vinyl" printed around it. */
function Label({ id }: { id: string }) {
  return (
    <svg viewBox="0 0 100 100" className="hero-record__label">
      <defs>
        <path id={`hero-label-${id}`} d="M 50 50 m -35 0 a 35 35 0 1 1 70 0 a 35 35 0 1 1 -70 0" />
      </defs>
      <circle cx="50" cy="50" r="50" fill="#0b0b0b" />
      <circle cx="50" cy="50" r="45" fill="none" stroke="#f1efea" strokeWidth="2.5" />
      <circle cx="50" cy="50" r="25" fill="none" stroke="#f1efea" strokeWidth="1.2" opacity=".45" />
      <circle cx="50" cy="50" r="7" fill="#f1efea" />
      <text fill="#f1efea" fontSize="8" fontWeight="500" letterSpacing="2.2"
            style={{ fontFamily: "var(--font-geist-sans), system-ui, sans-serif" }}>
        <textPath href={`#hero-label-${id}`}>OPEN VINYL  ·  OPEN VINYL  ·</textPath>
      </text>
    </svg>
  );
}
