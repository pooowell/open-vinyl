import { Fragment } from "react";

/** A request as one minimal line that wraps cleanly instead of overflowing: breaks after ? and &. */
export function RequestText({ text, className = "" }: { text: string; className?: string }) {
  const parts = text.split(/(?<=[?&])/);
  return (
    <code className={`block font-mono text-xs leading-relaxed text-secondary [overflow-wrap:anywhere] ${className}`}>
      {parts.map((p, i) => (
        <Fragment key={i}>
          {p}
          {i < parts.length - 1 && <wbr />}
        </Fragment>
      ))}
    </code>
  );
}
