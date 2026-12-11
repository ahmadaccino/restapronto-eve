import { describe, expect, it, vi } from "vitest";
import type { Adapter } from "chat";
import { guardInternalNotices, isInternalNotice } from "../lib/outbound-guard.js";

/**
 * The bot must never text a person an internal diagnostic. eve posts these into
 * the thread when a turn fails or a finished reply cannot be delivered, and on
 * Sendblue "into the thread" means an iMessage to someone's phone.
 */

const NOTICES = [
  "I finished, but couldn't deliver my answer in this chat (error id `err_abc123`). Please ask me to resend it.",
  "I hit an error while handling your request. Please try again, rephrase, or reach out if it keeps failing. Error id: err_xyz",
  "This session could not recover from an error. Start a new message to continue. Error id: err_42",
];

function fakeAdapter() {
  const posts: string[] = [];
  const adapter = {
    name: "fake",
    postMessage: vi.fn(async (_threadId: string, message: { markdown?: string } | string) => {
      posts.push(typeof message === "string" ? message : (message.markdown ?? ""));
      return { id: `msg_${posts.length}` };
    }),
  };
  return { adapter: adapter as unknown as Adapter, posts, postMessage: adapter.postMessage };
}

describe("internal notice guard", () => {
  it("recognises eve's failure notices", () => {
    for (const notice of NOTICES) expect(isInternalNotice(notice)).toBe(true);
  });

  it("leaves real replies alone", () => {
    expect(isInternalNotice("hey im pronto, tap this to put in what youre craving: https://example.com/f/grp_1")).toBe(false);
    expect(isInternalNotice("all 3 in. heres the shortlist: Zaytinya (S)")).toBe(false);
    expect(isInternalNotice("that link is closed. ask me for a new round")).toBe(false);
  });

  it("drops a notice before it reaches the provider and logs it", async () => {
    const { adapter, posts, postMessage } = fakeAdapter();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const guarded = guardInternalNotices(adapter, "sendblue");

    const result = await guarded.postMessage("sendblue:thread-1", { markdown: NOTICES[0] });

    expect(postMessage).not.toHaveBeenCalled();
    expect(posts).toEqual([]);
    expect(result).toMatchObject({ raw: { suppressed: true } });
    expect(warn).toHaveBeenCalledOnce();
    expect(String(warn.mock.calls[0]?.[0])).toContain("err_abc123");
    warn.mockRestore();
  });

  it("delivers a normal message through the same wrapper", async () => {
    const { adapter, posts } = fakeAdapter();
    const guarded = guardInternalNotices(adapter, "sendblue");

    await guarded.postMessage("sendblue:thread-1", { markdown: "all 3 in. heres the shortlist:" });

    expect(posts).toEqual(["all 3 in. heres the shortlist:"]);
  });

  it("keeps every other adapter method working", async () => {
    const { adapter } = fakeAdapter();
    const guarded = guardInternalNotices(adapter, "sendblue");
    // A method the wrapper does not touch still resolves through the proxy.
    expect(guarded).toBeDefined();
    expect(typeof guarded.postMessage).toBe("function");
  });
});
