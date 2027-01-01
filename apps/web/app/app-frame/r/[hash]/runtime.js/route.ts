import { scriptHeaders } from "@opendash/apps/frame";
import { RUNTIME_HASH, RUNTIME_JS } from "@opendash/apps/runtime-bundle";
import { onFramesOrigin } from "@/lib/frames";

export const dynamic = "force-dynamic";

/**
 * The runtime every dashboard's frame loads, by its hash (immutable), on the frames origin only. It's sent as it is:
 * Next.js compresses what leaves it and drops a `content-encoding` set here, so one compressed here arrives compressed
 * twice, which no browser reads.
 */
export async function GET(request: Request, { params }: { params: Promise<{ hash: string }> }) {
  const { hash } = await params;
  if (!onFramesOrigin(request) || hash !== RUNTIME_HASH) return new Response("Not found", { status: 404 });
  return new Response(RUNTIME_JS, { status: 200, headers: scriptHeaders });
}
