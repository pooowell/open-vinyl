/** Two records framing the hero, one on each side, half off the screen and clear of the text. Pure CSS:
 *  grooves, a light streak across them, and a white label with the spindle hole. They turn slowly. Phones get one record,
 *  faint, behind the top of the hero. */
export function HeroRecords() {
  return (
    <div className="hero-records" aria-hidden="true">
      <span className="hero-record hero-record--left"><span className="hero-record__disc"><span className="hero-record__label" /></span></span>
      <span className="hero-record hero-record--right"><span className="hero-record__disc"><span className="hero-record__label" /></span></span>
    </div>
  );
}
