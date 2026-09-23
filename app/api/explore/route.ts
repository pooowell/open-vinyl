import { z } from "zod";
import { apiError, json, readJson, sameOrigin } from "@/lib/api";
import { discoverCatalog, searchCatalog } from "@/lib/catalog";
import { requestBudget } from "@/lib/request-budget";
import { groupBarcodeResults } from "@/lib/pressings";
export async function POST(request: Request) {
  try {
    sameOrigin(request);
    await requestBudget(request, "public-catalog", 20, 60);
    const body = z
      .object({
        query: z.string().trim().max(200).default(""),
        page: z.number().int().min(1).max(5).default(1),
      })
      .parse(await readJson(request, 1500));
    if (body.query) {
      const value = await searchCatalog(body.query, body.page);
      return json({
        ...value,
        hasMore: value.hasMore && body.page < 5,
        records: groupBarcodeResults(
          value.records,
          /^\d{8,14}$/.test(body.query) ? body.query : undefined,
        ),
      });
    }
    return json({
      ...(await discoverCatalog([], body.page)),
      hasMore: body.page < 5,
    });
  } catch (e) {
    return apiError(e);
  }
}
