import { accessFrom } from "@/lib/server/llm";

export const dynamic = "force-dynamic";

/** Tells the page which provider would serve it without a key of its own. */
export const GET = () => Response.json({ serverProvider: accessFrom(new Headers())?.provider ?? null });
