import type { Comparison } from "@/lib/collection";
import { RecordGrid } from "./record-grid";

/** Both / only them / only you, matched by album (pressings may differ). */
export function ComparisonView({ comparison, theirName }: { comparison: Comparison; theirName: string }) {
  const { both, onlyMine, onlyTheirs } = comparison;
  const samePressing = both.filter((b) => b.samePressing).length;
  return (
    <div className="grid gap-10">
      <div className="grid grid-cols-3 gap-3 text-center">
        <Stat n={both.length} label="You both have" />
        <Stat n={onlyTheirs.length} label={`Only ${theirName}`} />
        <Stat n={onlyMine.length} label="Only you" />
      </div>
      <Section title="You both have" note={both.length ? `${samePressing} of them the same pressing` : undefined}>
        <RecordGrid
          items={both.map((b) => ({ ...b.theirs, cover_url: b.theirs.cover_url ?? b.mine.cover_url }))}
          empty="No albums in common yet."
        />
      </Section>
      <Section title={`Only ${theirName} has`}>
        <RecordGrid items={onlyTheirs} empty={`Nothing you don't have.`} />
      </Section>
      <Section title="Only you have">
        <RecordGrid items={onlyMine} empty="Nothing they don't have." />
      </Section>
    </div>
  );
}

function Stat({ n, label }: { n: number; label: string }) {
  return (
    <div className="rounded-2xl border border-line bg-surface px-2 py-4">
      <p className="text-3xl font-semibold tabular-nums">{n}</p>
      <p className="text-xs text-secondary">{label}</p>
    </div>
  );
}

function Section({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <section className="grid gap-4">
      <div className="flex items-baseline gap-3">
        <h2 className="text-lg font-semibold">{title}</h2>
        {note && <span className="text-sm text-secondary">{note}</span>}
      </div>
      {children}
    </section>
  );
}
