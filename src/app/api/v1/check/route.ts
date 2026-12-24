import { z } from "zod";
import { CheckInput, check } from "@/lib/server/agent-api";
import { ApiError } from "@/lib/server/llm";
import { route } from "@/lib/server/http";

export const POST = route(async (request) => {
  const input = CheckInput.safeParse(await request.json());
  if (!input.success) throw new ApiError(400, z.prettifyError(input.error));
  return Response.json(await check(input.data));
});
