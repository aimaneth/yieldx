import { NextRequest, NextResponse } from "next/server";
import { getMarketsSnapshot } from "@/lib/markets";

export const dynamic = "force-dynamic";

const CACHE_HEADER = "public, max-age=5, s-maxage=15, stale-while-revalidate=60";

function getEdgeCache(): Cache | null {
  try {
    if (typeof caches !== "undefined" && "default" in caches) {
      return (caches as unknown as { default: Cache }).default;
    }
  } catch {
    // Non-Workers runtime (Node.js dev/server)
  }
  return null;
}

export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  const bypassCache = url.searchParams.has("t") || url.searchParams.get("refresh") === "1";
  const edgeCache = getEdgeCache();
  const cacheKey = new Request(`${url.origin}/api/markets`, { method: "GET" });

  if (!bypassCache && edgeCache) {
    try {
      const hit = await edgeCache.match(cacheKey);
      if (hit) {
        const cloned = new NextResponse(hit.body, {
          status: hit.status,
          headers: hit.headers,
        });
        cloned.headers.set("X-YieldX-Cache", "EDGE-HIT");
        return cloned;
      }
    } catch {
      // Fallback to in-process loader
    }
  }

  const snapshot = await getMarketsSnapshot({ forceRefresh: bypassCache });
  if (!snapshot) {
    return NextResponse.json({ error: "Market feed unavailable" }, { status: 503 });
  }

  const response = NextResponse.json(snapshot.data, {
    headers: {
      "Cache-Control": CACHE_HEADER,
      "X-YieldX-Cache": snapshot.cacheStatus,
    },
  });

  if (edgeCache && snapshot.cacheStatus === "MISS") {
    edgeCache.put(cacheKey, response.clone()).catch(() => {});
  }

  return response;
}
