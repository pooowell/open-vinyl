import { z } from "zod";
import { apiError, json, readJson, requireUser, sameOrigin } from "@/lib/api";
import {
  catalogDetail,
  catalogPressings,
  catalogValuation,
  discoverCatalog,
  searchCatalog,
} from "@/lib/catalog";
import { catalogSchema, recordSchema } from "@/lib/library";

const requestSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("pressings"),
    catalog: catalogSchema,
    page: z.number().int().min(1).max(100).default(1),
  }),
  z.object({
    kind: z.literal("valuation"),
    releaseId: z.number().int().positive(),
    condition: z.enum(["", "M", "NM", "VG+", "VG", "G+", "G", "F", "P"]),
    sealed: z.boolean().default(false),
  }),
  z.object({
    kind: z.literal("search"),
    query: z.string().trim().min(1).max(200),
    page: z.number().int().min(1).max(100).default(1),
  }),
  z.object({
    kind: z.literal("detail"),
    releaseId: z.number().int().positive(),
  }),
  z.object({
    kind: z.literal("discover"),
    library: z.array(recordSchema).max(5000),
    page: z.number().int().min(1).max(20).default(1),
  }),
]);
export async function POST(request: Request) {
  try {
    sameOrigin(request);
    await requireUser(request, true);
    const body = requestSchema.parse(await readJson(request, 10_000_000));
    if (body.kind === "pressings")
      return json(await catalogPressings(body.catalog, body.page));
    if (body.kind === "valuation")
      return json(
        await catalogValuation(body.releaseId, body.condition, body.sealed),
      );
    if (body.kind === "search")
      return json(await searchCatalog(body.query, body.page));
    if (body.kind === "detail")
      return json(await catalogDetail(body.releaseId));
    return json(await discoverCatalog(body.library, body.page));
  } catch (error) {
    return apiError(error);
  }
}
