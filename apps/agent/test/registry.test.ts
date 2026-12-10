import { afterEach, describe, expect, it } from "vitest";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createGroup,
  getGroup,
  listGroups,
  recordSubmission,
  resetState,
  submissionsFor,
} from "../lib/rounds-store.js";
import { resetStateStoreForTests } from "../lib/state-store.js";
import { formUrlFor, groupIdFromSessionId, tasteHookToken } from "../lib/rounds.js";
import { toPeople } from "../lib/roster.js";

function freshState(): string {
  const dir = mkdtempSync(join(tmpdir(), "rp-agent-test-"));
  process.env.RP_STATE_DIR = dir;
  // The store memoizes its backend; a new directory needs a new file backend.
  resetStateStoreForTests();
  return dir;
}

afterEach(() => {
  delete process.env.RP_STATE_DIR;
  resetStateStoreForTests();
});

describe("rounds registry", () => {
  it("creates a round and finds it again", async () => {
    freshState();
    const plan = await createGroup({
      groupId: "grp_a",
      threadId: "console:thread-1",
      adapterName: "console",
      expected: 3,
      deadlineMinutes: 10,
    });
    expect(plan.closesAt).toBeGreaterThan(Date.now());
    expect((await getGroup("grp_a"))?.threadId).toBe("console:thread-1");
    expect(await listGroups()).toHaveLength(1);
    expect(await getGroup("grp_missing")).toBeUndefined();
  });

  it("counts distinct people and ignores a duplicate tap", async () => {
    freshState();
    await createGroup({
      groupId: "grp_b",
      threadId: "console:t",
      adapterName: "console",
      expected: 2,
      deadlineMinutes: 5,
    });
    const aisha = { name: "Aisha", diets: [], cuisines: {}, budget: 2 as const, vibes: [] };
    expect(await recordSubmission("grp_b", aisha)).toBe(1);
    expect(await recordSubmission("grp_b", { ...aisha })).toBe(1);
    expect(await recordSubmission("grp_b", { ...aisha, name: "dev" })).toBe(2);
    expect((await submissionsFor("grp_b")).map((s) => s.name)).toEqual(["Aisha", "dev"]);
  });

  it("writes through to disk, so a new process can read the round", async () => {
    const dir = freshState();
    await createGroup({
      groupId: "grp_c",
      threadId: "console:t",
      adapterName: "console",
      expected: 1,
      deadlineMinutes: 5,
    });
    const parsed = JSON.parse(readFileSync(join(dir, "rounds", "grp_c.json"), "utf8")) as {
      expected: number;
    };
    expect(parsed.expected).toBe(1);
  });

  it("can be reset between demo runs", async () => {
    freshState();
    await createGroup({
      groupId: "grp_d",
      threadId: "console:t",
      adapterName: "console",
      expected: 1,
      deadlineMinutes: 5,
    });
    await resetState();
    expect(await listGroups()).toEqual([]);
  });
});

describe("pure round helpers", () => {
  it("builds a deterministic hook token outside eve's reserved namespace", () => {
    expect(tasteHookToken("grp_1")).toBe("rp-taste-grp_1");
    expect(tasteHookToken("grp_1").startsWith("eve:")).toBe(false);
  });

  it("derives a stable group id from a session id", () => {
    const sessionId = "session_01M9BKDBTCG46HCZ25YPH04MGG";
    // Last 12 alphanumerics of the ULID, prefixed, so chat and form agree on one id.
    expect(groupIdFromSessionId(sessionId)).toBe("grp_CZ25YPH04MGG");
    expect(groupIdFromSessionId(sessionId)).toBe(groupIdFromSessionId(sessionId));
  });

  it("builds the tap-only form URL with the token", () => {
    expect(formUrlFor("http://localhost:3000/", "grp_1", "rp-taste-grp_1")).toBe(
      "http://localhost:3000/f/grp_1?t=rp-taste-grp_1",
    );
  });
});

describe("taste answers to ranker people", () => {
  it("splits love/nope out of the swipe deck and uses the roster for coordinates", () => {
    const { people, unknown } = toPeople([
      {
        name: "Priya",
        diets: ["pescatarian"],
        cuisines: { sushi: "love", mexican: "nope", thai: "fine" },
        budget: 3,
        vibes: ["lively"],
      },
    ]);
    expect(unknown).toEqual([]);
    expect(people[0]).toMatchObject({
      name: "Priya",
      diets: ["pescatarian"],
      cuisineLove: ["sushi"],
      cuisineNope: ["mexican"],
      budget: 3,
      maxMinutes: 35,
    });
    expect(people[0].lat).toBeCloseTo(38.96, 4);
  });

  it("reports a person the roster does not know instead of dropping them", () => {
    const { people, unknown } = toPeople([
      { name: "Zoe", diets: [], cuisines: {}, budget: 2, vibes: [] },
    ]);
    expect(unknown).toEqual(["Zoe"]);
    expect(people).toHaveLength(1);
    expect(people[0].lat).toBeCloseTo(38.9072, 4);
  });
});
