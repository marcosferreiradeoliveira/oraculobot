import { isAdmin } from "../lib/auth.js";
import { buildAdsReport } from "../lib/ads-report.js";

/** Admin: GET /api/ads-report?since=YYYY-MM-DD */
export async function GET(request: Request) {
  if (!isAdmin(request)) return new Response("Unauthorized", { status: 401 });
  const since = new URL(request.url).searchParams.get("since") || "";
  const result = await buildAdsReport(since);
  if ("error" in result) return Response.json({ error: result.error }, { status: result.status });
  return Response.json(result);
}
