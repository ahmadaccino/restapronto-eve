import { z } from "zod";

export const DietSchema = z.enum([
  "halal",
  "vegetarian",
  "vegan",
  "pescatarian",
  "kosher",
  "gluten-free",
]);

export const CuisineVerdictSchema = z.enum(["love", "fine", "nope"]);

/** Where this person is coming from. One tap in the browser, or a saved home area. */
export const OriginSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  label: z.string().max(120).optional(),
});

export const TasteSubmissionSchema = z.object({
  /** Who filled the form. In the demo this is a tap; a real deployment maps it to a phone number. */
  name: z.string().min(1),
  diets: z.array(DietSchema).default([]),
  /** cuisine -> verdict, from the swipe deck. */
  cuisines: z.record(z.string(), CuisineVerdictSchema).default({}),
  budget: z.number().int().min(1).max(4),
  vibes: z.array(z.string()).default([]),
  /** Origin coordinates. Optional so old links and the fixture roster still work. */
  origin: OriginSchema.optional(),
  /** Hard cap on one-way travel, in minutes. */
  maxMinutes: z.coerce.number().int().min(5).max(120).optional(),
  submittedAt: z.string().optional(),
});

export type TasteSubmission = z.infer<typeof TasteSubmissionSchema>;

export interface TasteFormAnswers {
  /** Group id (the chat thread). */
  groupId: string;
  answers: TasteSubmission;
}
