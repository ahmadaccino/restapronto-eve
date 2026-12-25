import { forwardToAgent } from "@/lib/agent";

/** A search reads the web, a map and a router before the model answers. */
export const maxDuration = 120;

export async function POST(request: Request): Promise<Response> {
  return forwardToAgent(request, "/eve/v1/chat");
}
