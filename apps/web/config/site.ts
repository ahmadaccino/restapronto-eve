/**
 * All brand and copy lives here. Swap the name, links and text without
 * touching a component.
 */

/**
 * The number people add to their group chat. It comes from the deployment's
 * `NEXT_PUBLIC_BOT_NUMBER` (declared in `.env.schema`); the literal is the
 * fallback so a bare `next dev` with no env still renders a real page.
 */
const BOT_NUMBER = process.env.NEXT_PUBLIC_BOT_NUMBER?.trim() || "+1 (929) 364-9402";

export const site = {
  name: "Restapronto",
  wordmark: "restapronto",
  /**
   * The origin used for canonical and share links. A page can be reached
   * through the tunnel or a preview alias; this is the one address we want
   * crawlers and link previews to remember.
   */
  url: "https://restapronto.com",
  title: "Restapronto · Group dinner, finally decided",
  description:
    "Add restapronto to your group chat. Everyone taps one link with their cravings, diet and budget, and it posts real restaurants that work for every single person.",
  /** The number people add to their group chat. */
  number: BOT_NUMBER,
  cta: "Add to your group chat",
  /**
   * The tap-to-save contact card in `public/pronto.vcf`. The sandbox number
   * cannot set an iMessage display name, so the card is how the bot arrives
   * as Pronto instead of a bare phone number.
   */
  contactCard: "/pronto.vcf",
  /** The board on this same site, so the footer link stays in the product. */
  boardUrl: "/r/grp_FF9EDQ2BA8PC",
  /**
   * The share card for every page. `1200×630` is what every crawler crops to,
   * and the file is rendered from the real brand type by `scripts/og-image.ts`.
   */
  ogImage: {
    path: "/og.png",
    width: 1200,
    height: 630,
    alt: "restapronto — group dinner, finally decided",
  },
  formLink: "restapronto.com/f/grp_7k2m",
} as const

/* ------------------------------------------------------------------ */
/* The group chat that runs through the page                           */
/* ------------------------------------------------------------------ */

export type ChatMessage =
  | { kind: "them" | "me"; text: string }
  /** `later` marks the note where the clock in the status bar jumps ahead. */
  | { kind: "note"; text: string; later?: boolean }
  | { kind: "link"; text: string; link: string }
  | { kind: "shortlist"; text: string; picks: readonly Pick[] }

export type Pick = { tier: "S" | "A" | "B"; name: string }

export const chat = {
  title: "dinner crew · 4",
  /** The status-bar clock before and after "2 hours later…". */
  clock: { before: "7", after: "9", minutes: "41" },
  picks: [
    { tier: "S", name: "Mama Ayesha’s" },
    { tier: "A", name: "Compass Rose" },
    { tier: "B", name: "Ben’s Chili Bowl" },
  ],
} as const

const debate: ChatMessage[] = [
  { kind: "them", text: "where do u wanna eat" },
  { kind: "me", text: "idc" },
  { kind: "them", text: "not sushi again" },
  { kind: "them", text: "somewhere halal pls" },
  { kind: "me", text: "im broke lol" },
  { kind: "them", text: "guys??" },
]

const giveUp: ChatMessage[] = [
  { kind: "note", text: "2 hours later…", later: true },
  { kind: "them", text: "ok im ordering a pizza" },
]

const botJoins: ChatMessage[] = [
  { kind: "note", text: "restapronto was added to the group" },
  {
    kind: "link",
    text: "Dinner round. One tap each, no typing:",
    link: site.formLink,
  },
]

const botDelivers: ChatMessage[] = [
  { kind: "shortlist", text: "All in. Shortlist 👇", picks: chat.picks },
  { kind: "me", text: "say less 🏃" },
]

/* ------------------------------------------------------------------ */
/* Sections                                                            */
/* ------------------------------------------------------------------ */

export const hero = {
  title: ["Group dinner.", "Finally decided."],
  words: ["add to", "group", "chat"],
  /** The whole story. It plays as the hero scrolls. */
  thread: [...debate, ...giveUp, ...botJoins, ...botDelivers],
  /** How many messages are already on screen before any scrolling. */
  threadStart: debate.length,
} as const

export const intro = {
  /** How it works, in three steps. Each has its own drawing in intro.tsx. */
  steps: [
    { word: "Add", line: "Add the number to your group chat, like you’d add a friend." },
    { word: "Tap", line: "Everyone taps one link. No app, no typing." },
    { word: "Eat", line: "The picks land back in the chat." },
  ],
  copyNumber: "Copy the number",
  /** Who is in the chat, and what each of them answers. */
  crew: [
    { initial: "A", answer: "🕌 Halal" },
    { initial: "D", answer: "🥕 Veggie" },
    { initial: "P", answer: "🐟 Fish" },
  ],
  added: `${site.wordmark} was added to the group`,
  link: "Dinner round. One tap each:",
  shortlist: "All in. Shortlist 👇",
  reply: "say less 🏃",
} as const

export const problem = {
  eyebrow: "The problem",
  title: "Two hours of “idc”, and the group chat still hasn’t picked a place.",
  titleAccent: "Let’s fix that.",
  /** The same question, asked twice. The two chats play side by side. */
  without: {
    label: `Without ${site.wordmark}`,
    thread: [...debate, ...giveUp],
    stat: "2 hrs",
    result: "Two hours. Pizza again.",
  },
  with: {
    label: `With ${site.wordmark}`,
    stat: "1 tap",
    result: "One tap each. Dinner’s decided.",
  },
} as const

export const decides = {
  eyebrow: "How it decides",
  title: "Got a picky group? Sorted.",
  lead: "Everyone taps their own answers, and restapronto finds the spot that works for all of them.",
  /** One rule each. The drawings are in decides.tsx, in this order. */
  rules: [
    {
      title: "Diets are hard limits.",
      line: "A place only ranks if its menu has a dish for every diet in the group.",
    },
    {
      title: "Cravings count.",
      line: "Loves pull a cuisine up. One nope takes it off the table.",
    },
    {
      title: "Budgets are respected.",
      line: "Nothing above what the tightest budget can do.",
    },
    {
      title: "Travel is kept fair.",
      line: "Picks sit near a fair midpoint, so nobody crosses town.",
    },
  ],
  /** What the drawings show. */
  diets: ["🕌", "🥕", "🐟"],
  places: [
    { name: chat.picks[0].name, fails: -1 },
    { name: "The Rib Shack", fails: 1 },
    { name: chat.picks[1].name, fails: -1 },
  ],
  cuisines: [
    { name: "🍣 Sushi", loves: 0, nope: true },
    { name: "🌮 Tacos", loves: 1, nope: false },
    { name: "🥙 Mezze", loves: 3, nope: false },
  ],
  prices: ["$", "$$", "$$$", "$$$$"],
  /** The most each person will spend, as an index into `prices`. */
  budgets: [1, 2, 1],
  cap: "up to $$",
  trip: "12 min",
} as const

/* ------------------------------------------------------------------ */
/* FAQ and footer                                                      */
/* ------------------------------------------------------------------ */

export const faq = {
  eyebrow: "Questions",
  title: "Ask it anything.",
  hint: "Tap a question.",
  items: [
    {
      question: "How do I add restapronto to my group chat?",
      answer: `Save ${site.number} as a contact, open your group chat, and add it like you’d add a friend. It works in iMessage group chats.`,
    },
    {
      question: "Does anyone need to download an app or sign up?",
      answer:
        "No. Everyone taps the link the bot posts and answers in the browser. No app, no account.",
    },
    {
      question: "How does it handle diets and picky eaters?",
      answer:
        "Diet rules are hard limits. A restaurant only ranks if its real menu has a dish that works, and every pick shows a reason for each person.",
    },
  ],
} as const

export const footer = {
  eyebrow: site.cta,
  hint: "Tap the number to copy it",
  copied: "Copied. Now add it to the chat.",
  /** Shown when the browser will not let the page copy. */
  byHand: "Save it as a contact, then add it to the chat.",
  /** The page's closing line. The last word carries the accent. */
  line: ["Add it once. Dinner’s", "decided."],
  boardLabel: "See a real board",
  contactLabel: "Save Pronto's contact card",
  note: `© 2026 ${site.name}`,
} as const
