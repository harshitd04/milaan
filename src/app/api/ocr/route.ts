import { ApiError, ocr, requireAccess } from "@/lib/server/llm";
import { route } from "@/lib/server/http";

export const maxDuration = 200;

/** One page image in, positioned text out. */
export const POST = route(async (request) => {
  const access = requireAccess(request.headers);
  const file = await request.blob();
  if (!file.type.startsWith("image/")) throw new ApiError(415, "Send one page as an image");
  const { pages, cost } = await ocr(access, file, "page.jpg");
  return Response.json({ runs: pages[0] ?? [], cost });
});
