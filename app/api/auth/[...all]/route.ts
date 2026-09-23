import { getAuth } from "@/lib/auth";
import { apiError } from "@/lib/api";

async function handle(request: Request) {
  try {
    const response = await getAuth().handler(request);
    response.headers.set("Cache-Control", "no-store");
    return response;
  } catch (error) {
    return apiError(error);
  }
}
export const GET = handle;
export const POST = handle;
