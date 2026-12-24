import { requireAccess } from "@/lib/server/llm";
import { readFile } from "@/lib/server/read-file";
import { route } from "@/lib/server/http";

export const maxDuration = 300;

/** The request body is the file itself. */
export const POST = route(async (request) => {
  const access = requireAccess(request.headers);
  return Response.json(await readFile(access, new Uint8Array(await request.arrayBuffer()), "document"));
});
