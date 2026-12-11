import { describe, expect, it } from "vitest";
import {
  closeRound,
  dataFooter,
  openerText,
  resultsBoardLine,
  resultsHeader,
  travelFooter,
} from "../lib/chat-copy.js";
import { formUrlFor, resultsUrlFor, tasteHookToken } from "../lib/rounds.js";
import roundTool from "../agent/tools/start_taste_round.js";

/**
 * Pronto's words, and the rule behind them: the bot only speaks when someone
 * speaks to it. These assertions are the copy contract the product owner wrote,
 * so they are literal on purpose.
 */

const BASE = "https://restapronto.com";
const GROUP = "grp_FF9EDQ2BA8PC";
const FORM_URL = formUrlFor(BASE, GROUP, tasteHookToken(GROUP));
const RESULTS_URL = resultsUrlFor(BASE, GROUP);

function withVoice(text: string): void {
  expect(text).not.toMatch(/[—–]/); // no em or en dashes
  expect(text).not.toMatch(/['’]/); // no apostrophes in contractions
}

describe("opener", () => {
  const opener = openerText({ url: FORM_URL, deadlineMinutes: 10 });

  it("is the approved copy, with one link", () => {
    expect(opener).toBe(
      [
        "hey im pronto, i pick dinner spots the whole group can agree on. tap this to put in what youre craving, diets, and where youre coming from (10 min):",
        FORM_URL,
      ].join("\n"),
    );
    expect(opener.match(/https?:\/\//g)).toHaveLength(1);
    expect(opener).not.toContain("/r/");
  });

  it("fits the Sendblue sandbox cap", () => {
    expect(opener.length).toBeLessThan(300);
  });

  it("follows the voice rules", () => {
    withVoice(opener);
    expect(opener.startsWith("hey ")).toBe(true);
  });
});

describe("results copy", () => {
  it("says who is in, then what follows", () => {
    expect(resultsHeader(3, "complete")).toBe("all 3 in. heres the shortlist:");
    expect(resultsHeader(2, "deadline")).toBe("times up with 2 in. heres the shortlist:");
    expect(resultsBoardLine(RESULTS_URL)).toBe(`full board with the reasons: ${RESULTS_URL}`);
  });

  it("keeps the provenance lines in voice", () => {
    const lines = [
      travelFooter("haversine"),
      travelFooter("openrouteservice"),
      dataFooter({ fixtureFallback: true, live: null }),
      dataFooter({ fixtureFallback: false, live: { candidates: 12, menus: 5 } }),
    ];
    for (const line of lines) withVoice(line);
    expect(lines[2]).toContain("demo fixture");
    expect(lines[3]).toContain("12 near the midpoint");
  });
});

describe("closing a round", () => {
  it("sends nothing at all when nobody answered", async () => {
    const posted: string[] = [];
    const closed = await closeRound({
      submissions: 0,
      outcome: "deadline",
      summary: "",
      footer: "",
      resultsUrl: RESULTS_URL,
      chunk: 260,
      post: async (text) => {
        posted.push(text);
      },
    });

    expect(closed).toBe("empty");
    expect(posted).toEqual([]);
  });

  it("posts the shortlist and the full board, in chunks the adapter accepts", async () => {
    const posted: string[] = [];
    await closeRound({
      submissions: 3,
      outcome: "complete",
      summary: "midpoint set at 38.9097, -77.0434, worst trip 12 min.\nS: Zaytinya ($, 82), Compass Rose ($$, 79)",
      footer: "travel times: openrouteservice driving (openrouteservice).",
      resultsUrl: RESULTS_URL,
      chunk: 260,
      post: async (text) => {
        posted.push(text);
      },
    });

    expect(posted.length).toBeGreaterThan(0);
    expect(posted[0]).toContain("all 3 in. heres the shortlist:");
    expect(posted.at(-1)).toContain(`full board with the reasons: ${RESULTS_URL}`);
    for (const message of posted) {
      expect(message.length).toBeLessThanOrEqual(260);
      withVoice(message);
    }
  });
});

describe("ending the turn", () => {
  /**
   * The delivery mechanism: the Chat SDK channel posts whatever reply text the
   * model writes. `endsTurn` stops the model from writing any after the call,
   * which is what kills the "round closed with zero submissions" follow-up.
   */
  it("ends the turn after a round that ran, and not after one that refused", async () => {
    const endsTurn = roundTool.endsTurn as (output: unknown) => boolean | Promise<boolean>;
    expect(typeof endsTurn).toBe("function");
    expect(await endsTurn({ ok: true, closed: "empty", submissions: 0 })).toBe(true);
    expect(await endsTurn({ ok: true, closed: "complete", submissions: 3 })).toBe(true);
    expect(await endsTurn({ ok: false, reason: "a taste round for this group is already waiting" })).toBe(
      false,
    );
  });
});
