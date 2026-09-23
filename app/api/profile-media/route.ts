import sharp from "sharp";
import { z } from "zod";
import {
  ApiError,
  apiError,
  json,
  optionalUser,
  requireUser,
  sameOrigin,
} from "@/lib/api";
import { getDb } from "@/lib/db";
import { profileOwner } from "@/lib/social-db";
import { requestBudget } from "@/lib/request-budget";
const kindSchema = z.enum(["avatar", "turntable", "speakers"]);
export async function GET(request: Request) {
  try {
    const p = new URL(request.url).searchParams,
      kind = kindSchema.parse(p.get("kind")),
      user = await optionalUser(request);
    const owner = await profileOwner(
      getDb(),
      z.string().min(3).max(24).parse(p.get("username")),
      user?.id,
    );
    const { rows } = await getDb().query(
      "SELECT bytes FROM vinyl_profile_media WHERE user_id=$1 AND kind=$2",
      [owner.id, kind],
    );
    if (!rows.length) throw new ApiError("Photo not found.", 404);
    return new Response(new Uint8Array(rows[0].bytes), {
      headers: {
        "Content-Type": "image/webp",
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (e) {
    return apiError(e);
  }
}
export async function PUT(request: Request) {
  try {
    sameOrigin(request);
    const user = await requireUser(request);
    await requestBudget(request, "photo-upload", 30);
    const kind = kindSchema.parse(
      new URL(request.url).searchParams.get("kind"),
    );
    if (
      !["image/jpeg", "image/png", "image/webp"].includes(
        request.headers.get("content-type") || "",
      )
    )
      throw new ApiError("Choose a JPG, PNG, or WebP photo.");
    if (Number(request.headers.get("content-length") || 0) > 4_000_000)
      throw new ApiError("Choose a photo smaller than 4 MB.", 413);
    const data = await request.arrayBuffer();
    if (data.byteLength > 4_000_000)
      throw new ApiError("Choose a photo smaller than 4 MB.", 413);
    let bytes: Buffer;
    try {
      bytes = await sharp(Buffer.from(data), {
        limitInputPixels: 25_000_000,
        animated: false,
      })
        .rotate()
        .resize({
          width: 1200,
          height: 1200,
          fit: "inside",
          withoutEnlargement: true,
        })
        .webp({ quality: 80 })
        .toBuffer();
    } catch {
      throw new ApiError(
        "This photo couldn’t be read. Try a JPG, PNG, or WebP.",
      );
    }
    if (bytes.byteLength > 750000)
      throw new ApiError(
        "This photo is too detailed. Try a smaller image.",
        413,
      );
    await getDb().query(
      "INSERT INTO vinyl_profile_media(user_id,kind,bytes) VALUES($1,$2,$3) ON CONFLICT(user_id,kind) DO UPDATE SET bytes=$3,updated_at=now()",
      [user.id, kind, bytes],
    );
    return json({ ok: true });
  } catch (e) {
    return apiError(e);
  }
}
export async function DELETE(request: Request) {
  try {
    sameOrigin(request);
    const user = await requireUser(request);
    const kind = kindSchema.parse(
      new URL(request.url).searchParams.get("kind"),
    );
    await getDb().query(
      "DELETE FROM vinyl_profile_media WHERE user_id=$1 AND kind=$2",
      [user.id, kind],
    );
    return json({ ok: true });
  } catch (e) {
    return apiError(e);
  }
}
