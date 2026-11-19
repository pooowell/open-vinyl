/** Two records framing the hero, one on each side, half off the screen and clear of the text: grooves,
 *  a light streak across them, and a white label printed with the Open Vinyl mark and name. They turn
 *  slowly. Phones get the bottom half of one record at the top of the hero. */
export function HeroRecords() {
  return (
    <div className="hero-records" aria-hidden="true">
      <span className="hero-record hero-record--left"><span className="hero-record__disc"><Label /></span></span>
      <span className="hero-record hero-record--right"><span className="hero-record__disc"><Label /></span></span>
    </div>
  );
}

/** The label: the Open Vinyl mark (outer ring, faint groove, the dot as the spindle) and the name. */
function Label() {
  return (
    <svg viewBox="0 0 100 100" className="hero-record__label">
      <circle cx="50" cy="50" r="50" fill="#f1efea" />
      <circle cx="50" cy="50" r="44" fill="none" stroke="#0b0b0b" strokeWidth="3" />
      <circle cx="50" cy="50" r="27" fill="none" stroke="#0b0b0b" strokeWidth="1.5" opacity=".4" />
      <circle cx="50" cy="50" r="8.5" fill="#0b0b0b" />
      <text x="50" y="86" textAnchor="middle" fill="#0b0b0b" fontSize="8.5" fontWeight="500" letterSpacing="-0.2"
            style={{ fontFamily: "var(--font-geist-sans), system-ui, sans-serif" }}>open vinyl</text>
    </svg>
  );
}
