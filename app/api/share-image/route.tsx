import { ImageResponse } from "next/og";
import { readProfile } from "@/lib/social-db";
import { getDb } from "@/lib/db";
import { apiError, ApiError } from "@/lib/api";
export async function GET(request: Request) {
  let profile;
  try {
    const username = new URL(request.url).searchParams.get("username");
    if (!username || username.length > 24)
      throw new ApiError("Profile not found.", 404);
    profile = await readProfile(getDb(), username);
  } catch (e) {
    return apiError(e);
  }
  return new ImageResponse(
    <div
      style={{
        display: "flex",
        width: "100%",
        height: "100%",
        background: "#0b0b0b",
        color: "#f5f5f5",
        padding: 80,
        flexDirection: "column",
        justifyContent: "space-between",
        fontFamily: "sans-serif",
      }}
    >
      <div style={{ display: "flex", fontSize: 22, letterSpacing: 5 }}>
        VINYL DESTINATION
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
        <div
          style={{
            display: "flex",
            fontSize: 68,
            maxWidth: 1040,
            overflow: "hidden",
          }}
        >
          {(profile.displayName || profile.username).slice(0, 45)}
        </div>
        <div style={{ display: "flex", fontSize: 28, color: "#aaa" }}>
          @{profile.username}
        </div>
      </div>
      <div
        style={{
          display: "flex",
          fontSize: 25,
          borderTop: "1px solid #444",
          paddingTop: 30,
        }}
      >
        {profile.records.filter((r) => r.owned).length} records · View
        collection ↗
      </div>
    </div>,
    { width: 1200, height: 630, headers: { "Cache-Control": "no-store" } },
  );
}
