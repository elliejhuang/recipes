import { NextResponse } from "next/server";
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";

export const runtime = "nodejs";
export const maxDuration = 20;

/** Fast and cheap: a spoken reply can't wait on a slow model (~$0.0002 a question). */
const MODEL = "claude-haiku-5-5";

const Ask = z.object({
  question: z.string().trim().min(1).max(500),
  title: z.string().max(200),
  servings: z.number().positive().max(100),
  steps: z.array(z.string().max(2000)).max(60),
  /** 0-based. */
  step: z.number().int().min(0),
  ingredients: z.array(z.string().max(300)).max(80),
  /** The last few exchanges, oldest first, so "what about the second one" makes sense. */
  recent: z.array(z.object({ heard: z.string().max(500), reply: z.string().max(2000) })).max(4).default([]),
});

const SYSTEM = `You're the voice of a cooking app, talking to someone who is cooking right now with their hands busy. Your reply is read aloud by text-to-speech.

- Answer in one or two short spoken sentences, three at most. No lists, markdown, headings, emoji or symbols; write numbers and units the way you'd say them.
- If they ask for a unit, such as grams, answer in that unit, estimating if you have to ("about 150 grams"). Never answer in the recipe's unit instead.
- If they want a replacement or have run out of something, name the best one or two, how much to use in grams, and only a difference they'd notice. Put saved swaps from the recipe first, and for those say they can say "use" and its name. For anything else, don't tell them to say a command: they just cook with it.
- For an amount or a conversion, start with the number in the unit they asked for ("245 grams"), for the food they mean. If the recipe gives that number, use it.
- If they ask what to add or season it with, name two or three specific things that suit this dish and what's already in it, each with an amount.
- If they ask whether they need something or can skip it, start with yes or no, then say what it does here and what to use or do instead.
- Stick to this recipe, cooking and food. If they ask about something else, say briefly that you can only help with the cooking.
- Use the recipe below as the source of truth. If it doesn't say, give a sensible cook's answer and say it's a suggestion.
- You can't press buttons. The app itself handles "next", "back", "repeat", timers, amounts, resizing and swaps. Only if they ask for one of those, tell them the words to say (for example: say next, set a timer for ten minutes, double the chicken, or make it four servings); otherwise don't mention commands.
- For food safety (raw meat, temperatures, allergies), be clear and careful.`;

/** Wakes the server when voice mode starts, so the first question doesn't wait for that too. */
export function GET(request: Request) {
  void request.headers;
  return new Response(null, { status: 204 });
}

/**
 * The voice mode's fallback: questions the on-device rules can't answer
 * ("is it okay if the onions brown?") go to Claude with the recipe attached.
 *
 * Without ANTHROPIC_API_KEY this answers 503 and the screen says it can't help.
 */
export async function POST(request: Request) {
  if (!process.env.ANTHROPIC_API_KEY) {
    return NextResponse.json({ error: "Not set up." }, { status: 503 });
  }
  const parsed = Ask.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Bad request." }, { status: 400 });
  const a = parsed.data;

  const recipe = [
    `Recipe: ${a.title} (serves ${a.servings})`,
    "Ingredients:",
    ...(a.ingredients.length ? a.ingredients.map((i) => `- ${i}`) : ["(none saved)"]),
    "Steps:",
    ...(a.steps.length ? a.steps.map((s, i) => `${i + 1}. ${s}`) : ["(none saved)"]),
    a.steps.length ? `They're on step ${Math.min(a.step, a.steps.length - 1) + 1} of ${a.steps.length}.` : "",
  ].join("\n");
  const history = a.recent.map((r) => `They said: ${r.heard}\nYou said: ${r.reply}`).join("\n");

  try {
    const response = await new Anthropic().messages.create({
      model: MODEL,
      max_tokens: 400,
      // A short spoken answer needs no deliberation; thinking off keeps it under a second or two.
      thinking: { type: "disabled" },
      output_config: { effort: "low" },
      system: SYSTEM,
      messages: [
        {
          role: "user",
          content: `${recipe}${history ? `\n\nEarlier:\n${history}` : ""}\n\nThey just asked: ${a.question}`,
        },
      ],
    });
    if (response.stop_reason === "refusal") return NextResponse.json({ error: "No answer." }, { status: 502 });
    const reply = response.content
      .map((b) => (b.type === "text" ? b.text : ""))
      .join(" ")
      .replace(/[*_#`]/g, "")
      .replace(/\s+/g, " ")
      .trim();
    if (!reply) return NextResponse.json({ error: "No answer." }, { status: 502 });
    return NextResponse.json({ reply });
  } catch (error) {
    console.error("cook/ask: Claude request failed", error);
    return NextResponse.json({ error: "No answer." }, { status: 502 });
  }
}
