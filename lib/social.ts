import { z } from "zod";
import { catalogSchema } from "@/lib/library";
const link = z
  .string()
  .trim()
  .max(1000)
  .refine(
    (value) =>
      !value ||
      (() => {
        try {
          return new URL(value).protocol === "https:";
        } catch {
          return false;
        }
      })(),
    "Use an https link.",
  )
  .default("");
export const equipmentSchema = z
  .object({ model: z.string().trim().max(120).default(""), url: link })
  .default({ model: "", url: "" });
export const profileSchema = z.object({
  displayName: z.string().trim().max(60).default(""),
  bio: z.string().trim().max(240).default(""),
  visibility: z.enum(["private", "public"]).default("private"),
  shareAdds: z.boolean().default(true),
  showWishlist: z.boolean().default(false),
  turntable: equipmentSchema,
  speakers: equipmentSchema,
});
export type ProfileFields = z.infer<typeof profileSchema>;
export type PublicRecord = {
  id: string;
  catalog: z.infer<typeof catalogSchema>;
  owned: boolean;
  wanted: boolean;
  rating: number;
  publicReview: string;
  addedAt: string;
};
export type Profile = ProfileFields & {
  username: string;
  version: number;
  isSelf: boolean;
  following: boolean;
  followers: number;
  followingCount: number;
  media: Partial<Record<"avatar" | "turntable" | "speakers", string>>;
  records: PublicRecord[];
};
export type Activity = {
  id: string;
  kind: "added" | "review";
  createdAt: string;
  username: string;
  displayName: string;
  avatar?: string;
  record: PublicRecord;
};
export function safeReturnPath(value?: string | null) {
  return value &&
    value.startsWith("/") &&
    !value.startsWith("//") &&
    !value.includes("\\") &&
    !/[\r\n]/.test(value) &&
    value.length < 2000
    ? value
    : "/";
}
export const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3)
  .max(24)
  .regex(/^[a-z0-9_]+$/, "Use letters, numbers, or underscores.")
  .refine(
    (v) =>
      ![
        "admin",
        "administrator",
        "support",
        "vinyl",
        "system",
        "api",
        "signin",
        "feed",
      ].includes(v),
    "Choose another username.",
  );
