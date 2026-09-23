export const grades = [
  {
    code: "M",
    label: "Mint",
    api: "Mint (M)",
    hint: "Perfect and unplayed. Use this grade sparingly.",
  },
  {
    code: "NM",
    label: "Near Mint",
    api: "Near Mint (NM or M-)",
    hint: "Almost perfect, with no audible wear.",
  },
  {
    code: "VG+",
    label: "Very Good Plus",
    api: "Very Good Plus (VG+)",
    hint: "Light signs of use; plays cleanly with only minor imperfections.",
  },
  {
    code: "VG",
    label: "Very Good",
    api: "Very Good (VG)",
    hint: "Noticeable wear or surface noise, but still an enjoyable listen.",
  },
  {
    code: "G+",
    label: "Good Plus",
    api: "Good Plus (G+)",
    hint: "Significant wear and noise; should play through without skipping.",
  },
  {
    code: "G",
    label: "Good",
    api: "Good (G)",
    hint: "Heavy wear and noise. Good is a low grade in record collecting.",
  },
  {
    code: "F",
    label: "Fair",
    api: "Fair (F)",
    hint: "Serious wear; may skip or have other playback problems.",
  },
  {
    code: "P",
    label: "Poor",
    api: "Poor (P)",
    hint: "Severe damage; may not play properly.",
  },
] as const;
export type Grade = (typeof grades)[number]["code"];
export function gradeLabel(code: string) {
  const grade = grades.find((g) => g.code === code);
  return grade ? `${grade.label} (${grade.code})` : code || "Not graded";
}

export interface Money {
  value: number;
  currency: string;
}
export interface Valuation {
  state:
    | "available"
    | "ungraded"
    | "unidentified"
    | "seller_setup_required"
    | "no_sales"
    | "unavailable";
  estimate?: Money;
  asking?: Money;
  forSale?: number;
  checkedAt: number;
  grade?: Grade;
  assumedMint: boolean;
}
export function validMoney(value: unknown): Money | undefined {
  if (!value || typeof value !== "object") return;
  const money = value as Partial<Money>;
  if (
    typeof money.value === "number" &&
    Number.isFinite(money.value) &&
    money.value > 0 &&
    typeof money.currency === "string" &&
    /^[A-Z]{3}$/.test(money.currency)
  )
    return { value: money.value, currency: money.currency };
}
export function conditionEstimate(
  suggestions: Record<string, unknown>,
  condition: string,
  sealed: boolean,
) {
  const grade = sealed ? grades[0] : grades.find((g) => g.code === condition);
  return {
    grade: grade?.code,
    estimate: grade ? validMoney(suggestions[grade.api]) : undefined,
    assumedMint: sealed,
  };
}
export function formatMoney(money: Money) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: money.currency,
  }).format(money.value);
}
