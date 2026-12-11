import { eveChannel } from "eve/channels/eve";
import { localDev, none, placeholderAuth, vercelOidc } from "eve/channels/auth";
import { env } from "../../lib/env.js";

/**
 * Route auth for the agent's own HTTP surface.
 *
 * The POC's server-to-server calls (`eve start` in the proof script, and the taste
 * form posting to `/eve/v1/taste/submit`) authenticate with nothing, because this
 * is a local demo. Set `RP_POC_ALLOW_ANONYMOUS=1` to allow that — and only ever in
 * a throwaway environment. Without it, eve fails closed, which is what you want
 * the moment this is reachable from a network.
 */
const allowAnonymous = env.RP_POC_ALLOW_ANONYMOUS;

export default eveChannel({
  auth: [
    vercelOidc(),
    localDev(),
    ...(allowAnonymous ? [none()] : [placeholderAuth()]),
  ],
});
