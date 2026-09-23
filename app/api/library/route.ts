import { getDb } from "@/lib/db";
import { apiError, json, readJson, requireUser, sameOrigin } from "@/lib/api";
import {
  changeRecordPressing,
  readRecords,
  writeRecord,
} from "@/lib/library-db";
import { z } from "zod";
import { catalogSchema } from "@/lib/library";

export async function GET(request: Request) {
  try {
    const user = await requireUser(request);
    return json({ records: await readRecords(getDb(), user.id) });
  } catch (error) {
    return apiError(error);
  }
}
export async function PUT(request: Request) {
  try {
    sameOrigin(request);
    const user = await requireUser(request);
    return json({
      record: await writeRecord(getDb(), user.id, await readJson(request)),
    });
  } catch (error) {
    return apiError(error);
  }
}

export async function PATCH(request: Request) {
  try {
    sameOrigin(request);
    const user = await requireUser(request);
    const body = z
      .object({
        id: z.string().min(1).max(600),
        version: z.number().int().positive(),
        catalog: catalogSchema,
      })
      .parse(await readJson(request));
    return json({
      record: await changeRecordPressing(
        getDb(),
        user.id,
        body.id,
        body.version,
        body.catalog,
      ),
    });
  } catch (error) {
    return apiError(error);
  }
}
