import Link from "next/link";
export default function NotFound() {
  return (
    <main className="unavailable-page">
      <span className="eyebrow">VINYL DESTINATION</span>
      <h1>Page unavailable</h1>
      <p>This page is private, no longer shared, or doesn’t exist.</p>
      <div className="empty-actions">
        <Link className="button primary" href="/signin">
          Sign in
        </Link>
        <Link className="button" href="/feed">
          Feed
        </Link>
      </div>
    </main>
  );
}
