import { z } from "zod";
import { ApiError, extract, requireAccess } from "@/lib/server/llm";
import { route } from "@/lib/server/http";

export const maxDuration = 300;

const Body = z.object({
  pages: z.array(z.object({ page: z.number().int(), text: z.string().max(100_000).optional(), image: z.string().startsWith("data:image/").optional() })).min(1).max(100),
});

export const POST = route(async (request) => {
  const access = requireAccess(request.headers);
  const body = Body.safeParse(await request.json());
  if (!body.success) throw new ApiError(400, z.prettifyError(body.error));
  return Response.json(await extract(access, body.data.pages));
});
