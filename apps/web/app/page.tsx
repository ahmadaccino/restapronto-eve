import type { Metadata } from "next";
import Link from "next/link";
import { Bricolage_Grotesque } from "next/font/google";

export const metadata: Metadata = {
  title: "Restapronto — dinner decided, one tap each",
  description:
    "Put one number in your group chat. Everyone taps a link, and it posts real restaurants with a reason for every person.",
};

const BOT_NUMBER = process.env.NEXT_PUBLIC_BOT_NUMBER ?? "+1 (929) 364-9402";
const SMS_HREF = `sms:${BOT_NUMBER.replace(/[^+\d]/g, "")}`;

const display = Bricolage_Grotesque({
  subsets: ["latin"],
  display: "swap",
  weight: ["700", "800"],
  variable: "--font-display",
});

export default function Home() {
  return (
    <main className={`${display.variable} bg-[#FFFDF6] text-[#0B0B0B]`}>
      <Header />
      <Hero />
      <Fix />
      <Shortlist />
      <FinalCta />
      <Footer />
    </main>
  );
}

function Header() {
  return (
    <header className="sticky top-0 z-50 border-b-[3px] border-[#0B0B0B] bg-[#FFFDF6]">
      <div className="mx-auto flex w-full max-w-6xl items-center px-5 py-4 md:px-8">
        <Link href="/" className="text-xl font-bold tracking-tight lowercase sm:text-2xl md:text-[1.75rem]">
          restapronto<span className="text-[#FF2E93]">.</span>
        </Link>
      </div>
    </header>
  );
}

function Hero() {
  return (
    <section className="border-b-[3px] border-[#0B0B0B] bg-[#FFE14D]">
      <div className="mx-auto grid w-full max-w-6xl gap-10 px-5 py-10 md:grid-cols-[1.02fr_0.98fr] md:items-center md:gap-12 md:px-8 md:py-14">
        <div>
          <h1 className="text-[clamp(3.3rem,6.8vw,6.1rem)] leading-[0.88] font-extrabold tracking-[-0.045em] [font-family:var(--font-display)]">
            <span className="block">Dinner</span>
            <span className="block">decided.</span>
            <span className="mt-4 inline-block -rotate-[1.5deg] bg-[#FF2E93] px-[0.14em] pb-[0.06em] text-[0.62em] leading-[1.05]">
              One tap each.
            </span>
          </h1>
          <a
            href={SMS_HREF}
            className="mt-8 flex h-16 w-full items-center justify-center rounded-full border-[3px] border-[#0B0B0B] bg-[#FF2E93] px-6 text-lg font-bold tracking-tight whitespace-nowrap transition-transform focus-visible:outline-[3px] focus-visible:outline-offset-[3px] focus-visible:outline-[#0B0B0B] motion-safe:hover:-translate-y-1 motion-safe:active:translate-y-0 sm:w-auto sm:px-9 md:mt-10 md:h-[4.5rem] lg:text-2xl"
          >
            Text {BOT_NUMBER}
          </a>
        </div>
        <ProblemChat />
      </div>
    </section>
  );
}

function ProblemChat() {
  return (
    <div className="relative mx-auto w-full max-w-[22.5rem] md:max-w-[25rem]">
      <div className="rounded-[2.4rem] bg-[#0B0B0B] p-2.5 shadow-[12px_12px_0_0_#0B0B0B] md:rotate-[1.2deg]">
        <div className="overflow-hidden rounded-[1.95rem] bg-[#F6F3EC]">
          <div className="flex items-center justify-between bg-[#EFEBE2] px-4 pt-3 pb-2">
            <span className="text-[11px] font-bold">7:02</span>
            <span className="text-[11px] font-bold">dinner crew · 3</span>
            <span className="text-[11px] font-bold">5G</span>
          </div>
          <div className="space-y-2 px-3 py-4 text-[13px] leading-snug font-medium md:text-[15px]">
            <In>where do u wanna eat</In>
            <Out>idc</Out>
            <In>not sushi again</In>
            <In>somewhere halal pls</In>
            <Out>im broke lol</Out>
            <In>guys??</In>
            <div className="flex justify-center pt-1">
              <span className="rounded-full bg-[#0B0B0B]/8 px-3 py-1 text-[11px] font-bold">
                2 hours later
              </span>
            </div>
            <In>ok im ordering a pizza</In>
          </div>
          <div className="flex items-center gap-2 border-t border-[#0B0B0B]/10 bg-white px-3 py-2.5">
            <span className="flex-1 rounded-full border border-[#0B0B0B]/15 px-3 py-1.5 text-[11px] font-medium text-[#0B0B0B]/50">
              iMessage
            </span>
            <span className="grid size-6 place-items-center rounded-full bg-[#FF2E93] text-[11px] font-black">
              ↑
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

function Fix() {
  return (
    <section className="border-b-[3px] border-[#0B0B0B] bg-[#FF2E93]">
      <div className="mx-auto grid w-full max-w-6xl gap-10 px-5 py-14 md:grid-cols-[0.92fr_1.08fr] md:items-center md:gap-14 md:px-8 md:py-24">
        <div>
          <h2 className="text-[clamp(2.6rem,5vw,4.5rem)] leading-[0.9] font-extrabold tracking-[-0.04em] [font-family:var(--font-display)]">
            <span className="block">Add the</span>
            <span className="block">number.</span>
            <span className="mt-4 inline-block bg-[#0B0B0B] px-[0.12em] pb-[0.06em] text-[0.78em] leading-[1.05] text-[#FFE14D]">
              It handles it.
            </span>
          </h2>
        </div>
        <FixChat />
      </div>
    </section>
  );
}

function FixChat() {
  return (
    <div className="mx-auto w-full max-w-[26rem] rounded-[1.8rem] border-[3px] border-[#0B0B0B] bg-[#F6F3EC] p-3 shadow-[10px_10px_0_0_#0B0B0B] md:max-w-[32rem] md:p-4">
      <div className="space-y-2 text-[13px] leading-snug font-medium md:space-y-2.5 md:text-[15px]">
        <div className="flex justify-center">
          <span className="rounded-full bg-[#0B0B0B]/8 px-3 py-1 text-[11px] font-bold">
            restapronto joined the group
          </span>
        </div>
        <div className="rounded-2xl border-[2px] border-[#0B0B0B] bg-white p-3 shadow-[3px_3px_0_0_#0B0B0B]">
          <p className="font-bold">Dinner round. One tap each, no typing:</p>
          <p className="mt-1.5 font-mono text-[12px] font-bold text-[#2440FF]">
            restapronto.com/f/grp_7k2m
          </p>
          <p className="mt-1.5 text-[#0B0B0B]/65">
            Tastes, diet rules, budget, travel. I close it in 10 min.
          </p>
        </div>
        <div className="flex justify-center">
          <span className="rounded-full bg-[#C7FF4A] px-3 py-1 text-[11px] font-bold">
            Aisha, Dev and Priya tapped
          </span>
        </div>
        <div className="rounded-2xl border-[2px] border-[#0B0B0B] bg-white p-3 shadow-[3px_3px_0_0_#0B0B0B]">
          <p className="font-bold">All in. Shortlist 👇</p>
          <p className="mt-2 text-[13px]">
            <span className="font-bold">S</span> · Mama Ayesha&rsquo;s
          </p>
          <p className="text-[13px]">
            <span className="font-bold">A</span> · Compass Rose
          </p>
          <p className="text-[13px]">
            <span className="font-bold">B</span> · Ben&rsquo;s Chili Bowl
          </p>
        </div>
        <div className="flex justify-end">
          <span className="rounded-2xl rounded-br-md bg-[#FFE14D] px-3 py-2 font-bold">
            say less 🏃
          </span>
        </div>
      </div>
    </div>
  );
}

function Shortlist() {
  return (
    <section className="border-b-[3px] border-[#0B0B0B] bg-[#FFFDF6]">
      <div className="mx-auto w-full max-w-6xl px-5 py-14 md:px-8 md:py-24">
        <h2 className="max-w-2xl text-[clamp(2.4rem,4.6vw,4rem)] leading-[0.92] font-extrabold tracking-[-0.035em] [font-family:var(--font-display)]">
          Every pick comes with a reason.
        </h2>
        <div className="mt-9 space-y-4 md:mt-12">
          <Tier
            letter="S"
            letterClass="bg-[#FF2E93] text-[#0B0B0B]"
            headerClass="bg-[#C7FF4A]"
            name="Mama Ayesha's"
            meta="Middle Eastern · $$ · 5–15 min"
            why="Halal, vegetarian and pescatarian dishes verified. Nobody travels more than 15 minutes."
            people={[
              ["Aisha", "halal verified: chicken skewers"],
              ["Dev", "vegetarian verified: hummus"],
              ["Priya", "pescatarian verified: branzino"],
            ]}
          />
          <Tier
            letter="A"
            letterClass="bg-[#2440FF] text-white"
            name="Compass Rose"
            meta="Mediterranean · $$$ · 6–12 min"
            why="One person is $6 over their budget. Everything else lines up."
            people={[
              ["Aisha", "halal verified: lamb kofta"],
              ["Dev", "12 min, $6 over his cap"],
              ["Priya", "12 min, under her cap"],
            ]}
          />
          <Tier
            letter="B"
            letterClass="bg-[#FFE14D] text-[#0B0B0B]"
            name="Ben's Chili Bowl"
            meta="American · $ · 5–16 min"
            why="Fine for three, thin for Aisha: one verified dish."
            people={[
              ["Aisha", "one veggie dish"],
              ["Dev", "9 min, cheapest"],
              ["Priya", "16 min, at her limit"],
            ]}
          />
        </div>
      </div>
    </section>
  );
}

function Tier({
  letter,
  letterClass,
  headerClass = "bg-white",
  name,
  meta,
  why,
  people,
}: {
  letter: string;
  letterClass: string;
  headerClass?: string;
  name: string;
  meta: string;
  why: string;
  people: [string, string][];
}) {
  return (
    <article className="overflow-hidden rounded-[1.6rem] border-[3px] border-[#0B0B0B] bg-white shadow-[6px_6px_0_0_#0B0B0B] transition-transform motion-safe:hover:-translate-y-1">
      <div className={`flex items-start gap-4 p-4 md:p-6 ${headerClass}`}>
        <span
          className={`grid size-14 shrink-0 place-items-center rounded-[0.9rem] border-[3px] border-[#0B0B0B] text-2xl font-black md:size-16 md:text-3xl ${letterClass}`}
        >
          {letter}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-x-3">
            <h3 className="text-xl leading-none font-extrabold tracking-tight [font-family:var(--font-display)] md:text-2xl">
              {name}
            </h3>
            <p className="text-xs font-bold text-[#0B0B0B]/60 md:text-sm">{meta}</p>
          </div>
          <p className="mt-2 text-sm leading-snug font-semibold md:text-base">{why}</p>
        </div>
      </div>
      <ul className="divide-y-[2px] divide-[#0B0B0B]/10 border-t-[3px] border-[#0B0B0B] bg-[#FFFDF6] px-4 md:px-6">
        {people.map(([person, note]) => (
          <li key={person} className="flex gap-3 py-2.5 text-sm">
            <span className="w-14 shrink-0 font-extrabold">{person}</span>
            <span className="text-[#0B0B0B]/70">{note}</span>
          </li>
        ))}
      </ul>
    </article>
  );
}

function FinalCta() {
  return (
    <section className="border-b-[3px] border-[#0B0B0B] bg-[#2440FF] text-white">
      <div className="mx-auto w-full max-w-6xl px-5 py-16 md:px-8 md:py-28">
        <h2 className="text-[clamp(2.9rem,7vw,6.6rem)] leading-[0.86] font-extrabold tracking-[-0.045em] [font-family:var(--font-display)]">
          Go get
          <br />
          dinner.
        </h2>
        <a
          href={SMS_HREF}
          className="mt-9 flex h-20 w-full max-w-2xl items-center justify-center rounded-full border-[3px] border-[#0B0B0B] bg-[#C7FF4A] px-6 text-xl font-extrabold tracking-tight text-[#0B0B0B] transition-transform focus-visible:outline-[3px] focus-visible:outline-offset-[3px] focus-visible:outline-white motion-safe:hover:-translate-y-1 motion-safe:active:translate-y-0 sm:text-2xl md:mt-12 md:h-28 md:text-4xl"
        >
          Text {BOT_NUMBER}
        </a>
      </div>
    </section>
  );
}

function Footer() {
  return (
    <footer className="bg-[#FFFDF6]">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-3 px-5 py-8 text-sm font-semibold sm:flex-row sm:items-center sm:justify-between md:px-8">
        <span className="text-lg font-bold tracking-tight lowercase">
          restapronto<span className="text-[#FF2E93]">.</span>
        </span>
        <Link
          href="/r/grp_FF9EDQ2BA8PC"
          className="rounded-sm underline decoration-[3px] underline-offset-4 focus-visible:outline-[3px] focus-visible:outline-offset-[3px] focus-visible:outline-[#0B0B0B]"
        >
          See a real board
        </Link>
      </div>
    </footer>
  );
}

function In({ children }: { children: React.ReactNode }) {
  return (
    <div className="w-fit max-w-[82%] rounded-2xl rounded-bl-md bg-white px-3 py-2 shadow-sm">
      {children}
    </div>
  );
}

function Out({ children }: { children: React.ReactNode }) {
  return (
    <div className="ml-auto w-fit max-w-[82%] rounded-2xl rounded-br-md bg-[#FF2E93] px-3 py-2 font-semibold">
      {children}
    </div>
  );
}
