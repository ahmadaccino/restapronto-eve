import { DC_PEOPLE, DC_RESTAURANTS } from "@rp/ranker/fixtures";
import type { Candidate, Person } from "@rp/ranker";
import type { TasteSubmission } from "./taste-form.js";

/**
 * Where everyone starts from.
 *
 * A tap-only taste form does not collect coordinates, and asking people to type
 * an address in an iMessage group kills the whole point. In a real product the
 * bot would geocode each member's saved home area once, on first join. For this
 * POC the roster is the DC fixture: four people with real DC coordinates, matched
 * to submissions by first name.
 */
export interface RosterMember {
  name: string;
  lat: number;
  lng: number;
  maxMinutes: number;
}

export const ROSTER: RosterMember[] = DC_PEOPLE.map((person) => ({
  name: person.name,
  lat: person.lat,
  lng: person.lng,
  maxMinutes: person.maxMinutes,
}));

export const CANDIDATES: Candidate[] = DC_RESTAURANTS;

export function findMember(name: string): RosterMember | undefined {
  const needle = name.trim().toLowerCase();
  return ROSTER.find((member) => member.name.toLowerCase() === needle);
}

/**
 * Turns raw form submissions into ranker `Person` rows.
 *
 * Precedence for the origin: the coordinates the form captured (browser
 * geolocation, or a saved home area) → the demo roster → downtown DC. A
 * submission from someone the roster does not know still counts as a person; the
 * assumption is reported rather than silently dropped.
 */
export function toPeople(submissions: TasteSubmission[]): {
  people: Person[];
  unknown: string[];
} {
  const unknown: string[] = [];
  const people = submissions.map((submission) => {
    const member = findMember(submission.name);
    if (!member) unknown.push(submission.name);
    const cuisineLove = Object.entries(submission.cuisines)
      .filter(([, verdict]) => verdict === "love")
      .map(([cuisine]) => cuisine);
    const cuisineNope = Object.entries(submission.cuisines)
      .filter(([, verdict]) => verdict === "nope")
      .map(([cuisine]) => cuisine);
    const origin = submission.origin;
    return {
      name: submission.name,
      lat: origin?.lat ?? member?.lat ?? 38.9072,
      lng: origin?.lng ?? member?.lng ?? -77.0369,
      diets: submission.diets,
      cuisineLove,
      cuisineNope,
      budget: submission.budget as 1 | 2 | 3 | 4,
      vibe: submission.vibes,
      maxMinutes: submission.maxMinutes ?? member?.maxMinutes ?? 40,
    } satisfies Person;
  });
  return { people, unknown };
}
