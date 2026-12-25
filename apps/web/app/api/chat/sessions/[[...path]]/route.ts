import { forwardToAgent } from "@/lib/agent";

/** Starting, reading, joining, naming and stopping a shared chat. */
async function forward(request: Request, { params }: { params: Promise<{ path?: string[] }> }): Promise<Response> {
  const { path = [] } = await params;
  const target = ["/eve/v1/chat/sessions", ...path.map(encodeURIComponent)].join("/");
  return forwardToAgent(request, target + new URL(request.url).search);
}

export { forward as GET, forward as PATCH, forward as POST };
