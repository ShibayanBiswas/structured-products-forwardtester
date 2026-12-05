import { handle, json } from "@/lib/api";
import { getMaster } from "@/lib/data/products";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The product master. A request naming the current version with v= is cached on the CDN
 * for good, since a version never changes; an upload makes a new version.
 */
export async function GET(req: Request) {
  return handle(async () => {
    const asked = new URL(req.url).searchParams.get("v");
    let master = await getMaster();
    if (asked && asked !== master.version) master = await getMaster({ fresh: true });
    return json(
      { version: master.version, source: master.source, updatedAt: master.updatedAt, sources: master.sources, products: master.products },
      { cache: asked === master.version ? "public, max-age=0, s-maxage=31536000, immutable" : "no-store" },
    );
  });
}
