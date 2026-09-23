"use client";
import { grades } from "@/lib/conditions";
import type { LibraryRecord } from "@/lib/library";

export type CopyCondition = Pick<
  LibraryRecord,
  "condition" | "sealed" | "sleeveCondition"
>;
export default function ConditionFields({
  value,
  onChange,
}: {
  value: CopyCondition;
  onChange: (next: CopyCondition) => void;
}) {
  const selected = value.sealed ? "sealed" : value.condition;
  return (
    <div className="condition-fields">
      <label>
        Record condition <span className="muted">(optional)</span>
        <select
          value={selected}
          onChange={(event) =>
            onChange({
              ...value,
              sealed: event.target.value === "sealed",
              condition:
                event.target.value === "sealed"
                  ? ""
                  : (event.target.value as LibraryRecord["condition"]),
            })
          }
        >
          <option value="">Not graded</option>
          <option value="sealed">Unopened / factory sealed</option>
          {grades.map((grade) => (
            <option key={grade.code} value={grade.code}>
              {grade.label} ({grade.code})
            </option>
          ))}
        </select>
      </label>
      <p className="condition-hint">
        {value.sealed
          ? "The vinyl inside is uninspected. An estimate will assume Mint condition."
          : grades.find((grade) => grade.code === value.condition)?.hint ||
            "Add a condition whenever you’re ready to estimate its value."}
      </p>
      <label>
        Sleeve condition <span className="muted">(optional)</span>
        <select
          value={value.sleeveCondition}
          onChange={(event) =>
            onChange({
              ...value,
              sleeveCondition: event.target
                .value as LibraryRecord["sleeveCondition"],
            })
          }
        >
          <option value="">Not graded</option>
          {grades.map((grade) => (
            <option key={grade.code} value={grade.code}>
              {grade.label} ({grade.code})
            </option>
          ))}
          <option value="Generic">Generic sleeve</option>
          <option value="No Cover">No cover</option>
        </select>
      </label>
      <a
        className="grading-link"
        href="https://support.discogs.com/hc/en-us/articles/360001566193-How-To-Grade-Items"
        target="_blank"
        rel="noreferrer"
      >
        Discogs grading guide ↗
      </a>
    </div>
  );
}
