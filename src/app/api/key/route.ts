import { requireAccess, testKey } from "@/lib/server/llm";
import { route } from "@/lib/server/http";

/** Confirms that a key works before Settings keeps it. */
export const POST = route(async (request) => {
  await testKey(requireAccess(request.headers));
  return Response.json({ ok: true });
});
