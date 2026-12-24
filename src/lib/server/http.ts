import { ApiError } from "./llm";

/** Wraps a route so every failure reaches the caller as { error } with a sensible status. */
export const route = (handler: (request: Request) => Promise<Response>) => async (request: Request) => {
  try {
    return await handler(request);
  } catch (error) {
    if (error instanceof ApiError) return Response.json({ error: error.message }, { status: error.status });
    if (error instanceof SyntaxError) return Response.json({ error: "The request is not valid JSON" }, { status: 400 });
    console.error(error);
    return Response.json({ error: "Something broke on the server" }, { status: 500 });
  }
};
