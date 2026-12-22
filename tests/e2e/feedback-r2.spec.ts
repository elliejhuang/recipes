/**
 * Feedback round 2 (2026-12-21): the "Your week" check-in page that replaces /plan/import.
 * Design: design-loop/feedback-r1/mockup-shots-r5/r5-all.png (mockups-r5.html).
 *
 * ACCESSIBLE-NAME CONTRACT (the implementer must use these exact names; the tests find things only this way):
 *  - h1 "Your week". Each section header is an h2: "Last week", "How last week went", "Leftovers", "This week", "Media".
 *  - Last-week meal card: <article aria-label="Dinner: Chicken and broccoli"> (period label, colon, title),
 *    only meals with status done. Its star rating: an element inside the article with role="img" and
 *    aria-label="4 out of 5 stars" (the rating she gave; N out of 5 stars).
 *  - Swiping a card left with the mouse/pointer reveals a button named "Remove" INSIDE that article; it stays revealed
 *    after release. Clicking it leaves the meal out of the copied text.
 *  - textbox "How last week went", textbox "Leftovers" (free text; auto-saved within 1 s, prefilled next visit).
 *  - button "About you" with aria-expanded (false on load). Its text includes the summary line, e.g.
 *    "About you Lose fat, Build muscle · 138 lb · Active". When expanded:
 *      group "Goals" of buttons with aria-pressed: "Lose fat", "Build muscle", "More energy", "Maintain"
 *      radiogroup "Activity level" of radios: "Light", "Moderate", "Active", "Intense"
 *      spinbutton "Weight" with the visible text "lb" beside it
 *      visible text "Season: Winter" (read from the date; the tests pin the clock to 2026-12-16)
 *  - Cycle phase: a native <select> with accessible name "Cycle phase" and options Period, Follicular, Ovulation,
 *    Luteal, Not tracking. Visible without expanding About you, right under it, before the Media header.
 *  - Media: a button "Add photos".
 *  - button "Copy for Claude" (the only Copy button; it calls navigator.clipboard.writeText once with ONE string).
 *  - button "Paste Claude's reply" (below Copy for Claude) reveals textbox "Claude's reply" and a button "Import week".
 *  - button "Edit sections" opens edit mode (inline or sheet) with, per section, a checkbox "Show <name>" (e.g.
 *    "Show Leftovers"), buttons "Move <name> up" / "Move <name> down", plus a button "Add section" which opens
 *    textbox "Section name", radios "Free text" and "Choices", textbox "Choices" (comma separated) and a
 *    button "Save section". A button "Done" leaves edit mode. A custom free-text section renders as a textbox named
 *    by its name; a custom choices section as group "<name>" of aria-pressed buttons.
 *  - Copy text must include the visible field values; custom and built-in sections appear by their header name.
 */
import { expect, test, type Locator, type Page } from "@playwright/test";
import { DS, pinClock, reseed, sandboxQuery } from "./helpers";

test.beforeEach(() => reseed());

/** Last week's made meals, with the ratings she gave. (The seed's week is all queued, so mark some done.) */
function markMade() {
  sandboxQuery("update plan_meals set status = 'done', rating = 5, acted_at = now() where plan_key = 'mon-dinner'");
  sandboxQuery("update plan_meals set status = 'done', rating = 4, acted_at = now() where plan_key = 'tue-dinner'");
  sandboxQuery("update plan_meals set status = 'done', rating = 3, acted_at = now() where plan_key = 'wed-snack'");
}
const MADE = [
  { label: "Dinner: Black bean and sweet potato tacos", title: "Black bean and sweet potato tacos", rating: 5 },
  { label: "Dinner: Chicken and broccoli", title: "Chicken and broccoli", rating: 4 },
  { label: "Snack: Cottage cheese and pear", title: "Cottage cheese and pear", rating: 3 },
];

async function open(page: Page) {
  await pinClock(page);
  // Capture what the page copies, whatever the browser's clipboard permissions are.
  await page.addInitScript(() => {
    const w = window as unknown as { __copied?: string; __copies: number };
    w.__copies = 0;
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: async (t: string) => { w.__copied = String(t); w.__copies++; }, readText: async () => w.__copied ?? "" },
    });
  });
  await page.goto(`/plan/import?${DS}`);
  await expect(page.getByRole("heading", { level: 1, name: "Your week" })).toBeVisible();
}

/** Click "Copy for Claude" and return the single text it copied. */
async function copyText(page: Page) {
  await page.evaluate(() => { (window as unknown as { __copied?: string; __copies: number }).__copied = undefined; });
  await page.getByRole("button", { name: "Copy for Claude" }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __copied?: string }).__copied ?? ""), { message: "text copied" }).not.toBe("");
  return page.evaluate(() => (window as unknown as { __copied: string }).__copied);
}

const settle = (page: Page) => page.waitForTimeout(1200); // auto-save must land within 1 s
const aboutYou = (page: Page) => page.getByRole("button", { name: /^About you/ });
const h2 = (page: Page, name: string) => page.getByRole("heading", { level: 2, name, exact: true });
const goal = (page: Page, name: RegExp) => page.getByRole("group", { name: "Goals" }).getByRole("button", { name });

async function expandAbout(page: Page) {
  if ((await aboutYou(page).getAttribute("aria-expanded")) !== "true") await aboutYou(page).click();
  await expect(aboutYou(page)).toHaveAttribute("aria-expanded", "true");
}

/** Fill every field; returns the values used. */
async function fillAll(page: Page) {
  await page.getByRole("textbox", { name: "How last week went" }).fill("Hungry by 3pm most days, want a bigger lunch");
  await page.getByRole("textbox", { name: "Leftovers" }).fill("Half a pot of chili and cooked rice");
  await expandAbout(page);
  await goal(page, /lose fat/i).click();
  await goal(page, /muscle/i).click();
  await page.getByRole("radio", { name: "Active" }).click();
  await page.getByRole("spinbutton", { name: "Weight" }).fill("138");
  await page.getByRole("combobox", { name: "Cycle phase" }).selectOption({ label: "Luteal" });
  await settle(page);
}

const y = async (l: Locator) => (await l.boundingBox())!.y;

/** Colour helpers run in the page so any CSS colour syntax (oklch, lab...) resolves to sRGB. */
async function paint(page: Page, el: Locator) {
  return el.evaluate((node) => {
    const cx = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
    const rgba = (c: string) => { cx.clearRect(0, 0, 1, 1); cx.fillStyle = "#000"; cx.fillStyle = c; cx.fillRect(0, 0, 1, 1); const d = cx.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
    // Background: composite ancestors' fills over white.
    const chain: number[][] = [];
    for (let e: Element | null = node; e; e = e.parentElement) { const c = rgba(getComputedStyle(e).backgroundColor); if (c[3] > 0) chain.push(c); }
    let bg = [255, 255, 255];
    for (const c of chain.reverse()) bg = bg.map((v, i) => c[i] * c[3] + v * (1 - c[3]));
    const fg = rgba(getComputedStyle(node).color);
    const fgc = fg.slice(0, 3).map((v, i) => v * fg[3] + bg[i] * (1 - fg[3]));
    const L = (c: number[]) => { const [r, g, b] = c.map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
    const [a, b] = [L(fgc), L(bg)];
    return { fg: fgc.map(Math.round), bg: bg.map(Math.round), ratio: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) };
  });
}

test("R2-1 'Your week': the page title, sections in order under grey text headers, one Copy button and Paste below it", async ({ page }) => {
  // "Page title 'Your week'. Sections in this order, each under a grey text header: Last week, How last week went, Leftovers, This week, Media, then one primary Copy for Claude, with Paste Claude's reply below it."
  markMade();
  await open(page);
  const names = ["Last week", "How last week went", "Leftovers", "This week", "Media"];
  const ys: number[] = [];
  for (const n of names) {
    await expect(h2(page, n)).toBeVisible();
    ys.push(await y(h2(page, n)));
  }
  expect(ys, "headers run top to bottom in order").toEqual([...ys].sort((a, b) => a - b));
  const copy = page.getByRole("button", { name: "Copy for Claude" });
  await expect(copy).toHaveCount(1);
  expect(await y(copy)).toBeGreaterThan(ys[4]);
  const paste = page.getByRole("button", { name: "Paste Claude's reply" });
  await expect(paste).toBeVisible();
  expect(await y(paste)).toBeGreaterThan(await y(copy));
  // One primary button: nothing else on the page is named Copy ...
  await expect(page.getByRole("button", { name: /^Copy/ })).toHaveCount(1);
  // ... and every header is grey text: no hue (channels within 24) and not black.
  for (const n of names) {
    const { fg } = await paint(page, h2(page, n));
    expect(Math.max(...fg) - Math.min(...fg), `${n} header is grey`).toBeLessThanOrEqual(24);
    expect(Math.min(...fg), `${n} header is not black`).toBeGreaterThan(60);
  }
});

test("R2-2 Last week: made meals as compact cards, each with the star rating she gave, filled in automatically", async ({ page }) => {
  // "Last week: last week's made meals as compact cards like the front-page meal cards, each showing its star rating, filled in automatically from the ratings she gave"
  markMade();
  await open(page);
  for (const m of MADE) {
    const card = page.getByRole("article", { name: m.label });
    await expect(card).toBeVisible();
    await expect(card.getByRole("img", { name: `${m.rating} out of 5 stars` })).toBeVisible();
    const box = (await card.boundingBox())!;
    expect(box.height, `${m.title} is compact`).toBeLessThanOrEqual(110);
    // A solid coloured card like the front page, not a white box.
    const { bg } = await paint(page, card);
    expect(bg.join(","), `${m.title} card has a colour fill`).not.toBe("255,255,255");
  }
  // Only made meals: queued meals (and their ratings) are not listed.
  await expect(page.getByRole("article", { name: /Miso salmon/ })).toHaveCount(0);
  await expect(page.getByRole("article")).toHaveCount(MADE.length);
});

test("R2-3 'How last week went' and 'Leftovers' are free text that auto-saves and is prefilled next visit", async ({ page }) => {
  // "Everything auto-saves and is prefilled next visit: text fields ... survive a reload."
  await open(page);
  await page.getByRole("textbox", { name: "How last week went" }).fill("Hungry by 3pm most days");
  await page.getByRole("textbox", { name: "Leftovers" }).fill("Half a pot of chili");
  await settle(page);
  await page.reload();
  await expect(page.getByRole("textbox", { name: "How last week went" })).toHaveValue("Hungry by 3pm most days");
  await expect(page.getByRole("textbox", { name: "Leftovers" })).toHaveValue("Half a pot of chili");
});

test("R2-4 'About you' is collapsed by default with a summary line; expanded it shows goals, activity, inline weight in lb and the season", async ({ page }) => {
  // "an 'About you' row, collapsed by default, with a summary line; expanded it shows Goals ..., an activity level segmented control, an inline weight number with 'lb', and a season line read automatically from the date."
  await open(page);
  await expect(aboutYou(page)).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByRole("group", { name: "Goals" })).toBeHidden();
  await expect(page.getByRole("spinbutton", { name: "Weight" })).toBeHidden();
  // Summary line is on the collapsed row (text beyond the title).
  expect(((await aboutYou(page).innerText()).replace(/\s+/g, " ").trim()).length).toBeGreaterThan("About you".length);
  await aboutYou(page).click();
  await expect(aboutYou(page)).toHaveAttribute("aria-expanded", "true");
  for (const n of [/lose fat/i, /build muscle/i, /more energy/i, /maintain/i]) await expect(goal(page, n)).toBeVisible();
  const radios = page.getByRole("radiogroup", { name: "Activity level" }).getByRole("radio");
  await expect(radios).toHaveText(["Light", "Moderate", "Active", "Intense"]);
  const weight = page.getByRole("spinbutton", { name: "Weight" });
  await expect(weight).toBeVisible();
  // "lb" sits inline, on the same row as the number.
  const lb = page.getByText("lb", { exact: true }).first();
  await expect(lb).toBeVisible();
  expect(Math.abs((await y(lb)) - (await y(weight)))).toBeLessThanOrEqual(24);
  await expect(page.getByText(/Season:\s*Winter/)).toBeVisible(); // clock is pinned to 16 Dec
  await aboutYou(page).click();
  await expect(aboutYou(page)).toHaveAttribute("aria-expanded", "false");
});

test("R2-5 Goals are a multi-select chip row that survives a reload", async ({ page }) => {
  // "Goals as a multi-select chip row (e.g. Lose fat, Build muscle, More energy, Maintain)"
  await open(page);
  await expandAbout(page);
  await goal(page, /lose fat/i).click();
  await goal(page, /muscle/i).click();
  await expect(goal(page, /lose fat/i)).toHaveAttribute("aria-pressed", "true");
  await expect(goal(page, /muscle/i)).toHaveAttribute("aria-pressed", "true"); // more than one at once
  await expect(goal(page, /energy/i)).toHaveAttribute("aria-pressed", "false");
  await goal(page, /lose fat/i).click(); // toggles off
  await expect(goal(page, /lose fat/i)).toHaveAttribute("aria-pressed", "false");
  await goal(page, /lose fat/i).click();
  await settle(page);
  await page.reload();
  await expandAbout(page);
  await expect(goal(page, /lose fat/i)).toHaveAttribute("aria-pressed", "true");
  await expect(goal(page, /muscle/i)).toHaveAttribute("aria-pressed", "true");
  await expect(goal(page, /energy/i)).toHaveAttribute("aria-pressed", "false");
  await expect(goal(page, /maintain/i)).toHaveAttribute("aria-pressed", "false");
});

test("R2-6 Activity level (one of four) and weight in lb survive a reload and show in the collapsed summary", async ({ page }) => {
  // "Everything auto-saves and is prefilled next visit: ... goals, activity, weight and cycle survive a reload." + "a summary line"
  await open(page);
  await expandAbout(page);
  await goal(page, /lose fat/i).click();
  await page.getByRole("radio", { name: "Active" }).click();
  await expect(page.getByRole("radio", { name: "Active" })).toBeChecked();
  await page.getByRole("radio", { name: "Intense" }).click();
  await expect(page.getByRole("radio", { name: "Active" })).not.toBeChecked(); // single choice
  await page.getByRole("radio", { name: "Active" }).click();
  await page.getByRole("spinbutton", { name: "Weight" }).fill("138");
  await settle(page);
  await page.reload();
  await expect(aboutYou(page)).toHaveAttribute("aria-expanded", "false");
  const summary = (await aboutYou(page).innerText()).replace(/\s+/g, " ");
  expect(summary).toMatch(/Lose fat/i);
  expect(summary).toMatch(/138\s*lb/);
  expect(summary).toMatch(/Active/);
  await expandAbout(page);
  await expect(page.getByRole("radio", { name: "Active" })).toBeChecked();
  await expect(page.getByRole("spinbutton", { name: "Weight" })).toHaveValue("138");
});

test("R2-7 Cycle phase is a select in the same list as About you (right under it), and it survives a reload", async ({ page }) => {
  // "Then a 'Cycle phase' row (a select: Period / Follicular / Ovulation / Luteal / Not tracking)." (Round 4 feedback: it looked random where it was.)
  await open(page);
  const cycle = page.getByRole("combobox", { name: "Cycle phase" });
  await expect(cycle).toBeVisible(); // visible with About you collapsed
  await expect(cycle.locator("option")).toHaveText(["Period", "Follicular", "Ovulation", "Luteal", "Not tracking"]);
  const [ay, cy, thisWeek, media] = [await y(aboutYou(page)), await y(cycle), await y(h2(page, "This week")), await y(h2(page, "Media"))];
  expect(cy).toBeGreaterThan(ay);
  expect(cy).toBeGreaterThan(thisWeek);
  expect(cy).toBeLessThan(media);
  expect(cy - ay, "cycle row sits directly under About you").toBeLessThanOrEqual(110);
  await cycle.selectOption({ label: "Luteal" });
  await settle(page);
  await page.reload();
  await expect(page.getByRole("combobox", { name: "Cycle phase" })).toHaveValue(/luteal/i);
});

test("R2-8 Media: an 'Add photos' control under the Media header, between This week and Copy for Claude", async ({ page }) => {
  // "Media (an 'Add photos' control)"
  await open(page);
  const add = page.getByRole("button", { name: /Add photos/ });
  await expect(add).toBeVisible();
  const ay = await y(add);
  expect(ay).toBeGreaterThan(await y(h2(page, "Media")));
  expect(ay).toBeLessThan(await y(page.getByRole("button", { name: "Copy for Claude" })));
});

test("R2-9 Swiping a last-week meal left reveals Remove; removing it leaves that meal out of the copy", async ({ page }) => {
  // "Swiping a last-week meal card left reveals a 'Remove' action; removing it leaves that meal out of the copied text."
  markMade();
  await open(page);
  const card = page.getByRole("article", { name: "Dinner: Chicken and broccoli" });
  await expect(card.getByRole("button", { name: "Remove" })).toBeHidden(); // not there until swiped
  const b = (await card.boundingBox())!;
  const yy = b.y + b.height / 2;
  const x0 = b.x + b.width - 24;
  await page.mouse.move(x0, yy);
  await page.mouse.down();
  for (let i = 1; i <= 12; i++) await page.mouse.move(x0 - (130 * i) / 12, yy);
  await page.mouse.up();
  const remove = card.getByRole("button", { name: "Remove" });
  await expect(remove).toBeVisible(); // stays revealed after release
  await remove.click();
  await expect(page.getByRole("article", { name: "Dinner: Chicken and broccoli" })).toHaveCount(0);
  await expect(page.getByRole("article", { name: MADE[0].label })).toBeVisible(); // the others stay
  const text = await copyText(page);
  expect(text).not.toContain("Chicken and broccoli");
  expect(text).toContain("Black bean and sweet potato tacos");
  expect(text).toContain("Cottage cheese and pear");
});

test("R2-10 Copy for Claude copies ONE text with every field value, the included ratings and the reply format", async ({ page }) => {
  // "'Copy for Claude' copies ONE text that contains every visible field value, the included meal ratings, and the reply-format instructions (the recipe-box/week@1 format text)."
  markMade();
  await open(page);
  await fillAll(page);
  const text = await copyText(page);
  expect(await page.evaluate(() => (window as unknown as { __copies: number }).__copies), "one write").toBe(1);
  for (const v of ["Hungry by 3pm most days, want a bigger lunch", "Half a pot of chili and cooked rice", "Lose fat", "Build muscle", "Active", "138", "Luteal", "Winter"]) {
    expect(text, `copy has: ${v}`).toContain(v);
  }
  expect(text, "unselected goal is left out").not.toContain("More energy");
  // Each made meal with its own rating on its line.
  for (const m of MADE) {
    const line = text.split("\n").find((l) => l.includes(m.title));
    expect(line, `line for ${m.title}`).toBeTruthy();
    expect(line!, `${m.title} rating`).toMatch(new RegExp(`(^|[^\\d])${m.rating}(/5|\\s*(out of 5|stars?|★))?`));
  }
  // The reply-format instructions, the same text the old "Copy prompt" gave.
  expect(text).toContain("recipe-box/week@1");
  expect(text).toContain("```json");
  expect(text).toContain("You plan my meals for the week");
  // Fields come before nothing in particular, but the whole thing is one message, not just the prompt.
  expect(text.length).toBeGreaterThan(2500);
});

test("R2-11 Edit sections: hide a section; it disappears, stays hidden after reload, and is left out of the copy", async ({ page }) => {
  // "'Edit sections' lets her hide a section ... These persist across reload, and hidden sections are left out of the copy."
  await open(page);
  await page.getByRole("textbox", { name: "Leftovers" }).fill("Half a pot of chili and cooked rice");
  await page.getByRole("textbox", { name: "How last week went" }).fill("Hungry by 3pm most days");
  await settle(page);
  await page.getByRole("button", { name: "Edit sections" }).click();
  await page.getByRole("checkbox", { name: "Show Leftovers" }).uncheck();
  await page.getByRole("button", { name: "Done" }).click();
  await expect(h2(page, "Leftovers")).toHaveCount(0);
  await expect(page.getByRole("textbox", { name: "Leftovers" })).toHaveCount(0);
  await expect(h2(page, "How last week went")).toBeVisible();
  await page.reload();
  await expect(h2(page, "Leftovers")).toHaveCount(0);
  const text = await copyText(page);
  expect(text).not.toContain("Half a pot of chili");
  expect(text).toContain("Hungry by 3pm most days");
  // Bring it back: the text she wrote is still there.
  await page.getByRole("button", { name: "Edit sections" }).click();
  await page.getByRole("checkbox", { name: "Show Leftovers" }).check();
  await page.getByRole("button", { name: "Done" }).click();
  await expect(page.getByRole("textbox", { name: "Leftovers" })).toHaveValue("Half a pot of chili and cooked rice");
});

test("R2-12 Edit sections: add a custom section (free text or choices); it persists and is included in the copy", async ({ page }) => {
  // "'Edit sections' lets her ... add a custom section (free text or choices) ... These persist across reload"
  await open(page);
  await page.getByRole("button", { name: "Edit sections" }).click();
  await page.getByRole("button", { name: "Add section" }).click();
  await page.getByRole("textbox", { name: "Section name" }).fill("Sleep");
  await page.getByRole("radio", { name: "Free text" }).check();
  await page.getByRole("button", { name: "Save section" }).click();
  await page.getByRole("button", { name: "Add section" }).click();
  await page.getByRole("textbox", { name: "Section name" }).fill("Mood");
  await page.getByRole("radio", { name: "Choices" }).check();
  await page.getByRole("textbox", { name: "Choices" }).fill("Great, Okay, Low");
  await page.getByRole("button", { name: "Save section" }).click();
  await page.getByRole("button", { name: "Done" }).click();
  await page.getByRole("textbox", { name: "Sleep" }).fill("Woke up twice most nights");
  await page.getByRole("group", { name: "Mood" }).getByRole("button", { name: "Okay" }).click();
  await expect(page.getByRole("group", { name: "Mood" }).getByRole("button", { name: "Okay" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("group", { name: "Mood" }).getByRole("button")).toHaveText(["Great", "Okay", "Low"]);
  await settle(page);
  await page.reload();
  await expect(page.getByRole("textbox", { name: "Sleep" })).toHaveValue("Woke up twice most nights");
  await expect(page.getByRole("group", { name: "Mood" }).getByRole("button", { name: "Okay" })).toHaveAttribute("aria-pressed", "true");
  const text = await copyText(page);
  expect(text).toContain("Sleep");
  expect(text).toContain("Woke up twice most nights");
  expect(text).toContain("Mood");
  expect(text).toContain("Okay");
  expect(text).not.toMatch(/Mood[^\n]*Great/); // only the chosen one is written
});

test("R2-13 Edit sections: reorder a section; the new order persists across reload", async ({ page }) => {
  // "'Edit sections' lets her ... reorder. These persist across reload"
  await open(page);
  expect(await y(h2(page, "How last week went"))).toBeLessThan(await y(h2(page, "Leftovers")));
  await page.getByRole("button", { name: "Edit sections" }).click();
  await page.getByRole("button", { name: "Move Leftovers up" }).click();
  await page.getByRole("button", { name: "Done" }).click();
  expect(await y(h2(page, "Leftovers"))).toBeLessThan(await y(h2(page, "How last week went")));
  await page.reload();
  expect(await y(h2(page, "Leftovers"))).toBeLessThan(await y(h2(page, "How last week went")));
});

test("R2-14 Fewer boxes: text fields have no visible border, and nothing on the page is an outlined box", async ({ page }) => {
  // "Fewer boxes: the text fields must have no visible border (border width 0 or transparent)." / "Maybe let's limit the amount of boxes in general. Lines and stuff."
  markMade();
  await open(page);
  await expandAbout(page);
  const fields = [page.getByRole("textbox", { name: "How last week went" }), page.getByRole("textbox", { name: "Leftovers" }), page.getByRole("spinbutton", { name: "Weight" })];
  for (const f of fields) {
    const sides = await f.evaluate((el) => {
      const cx = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
      const alpha = (c: string) => { cx.clearRect(0, 0, 1, 1); cx.fillStyle = "#000"; cx.fillStyle = c; cx.fillRect(0, 0, 1, 1); return cx.getImageData(0, 0, 1, 1).data[3]; };
      const s = getComputedStyle(el);
      return (["Top", "Right", "Bottom", "Left"] as const).map((k) => ({ w: parseFloat(s[`border${k}Width` as "borderTopWidth"]), style: s[`border${k}Style` as "borderTopStyle"], a: alpha(s[`border${k}Color` as "borderTopColor"]) }));
    });
    for (const s of sides) expect(s.w === 0 || s.style === "none" || s.a === 0, `field border ${JSON.stringify(s)}`).toBe(true);
  }
  // No element is drawn as a fully outlined box (all four sides visibly bordered).
  const boxed = await page.evaluate(() => {
    const cx = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
    const alpha = (c: string) => { cx.clearRect(0, 0, 1, 1); cx.fillStyle = "#000"; cx.fillStyle = c; cx.fillRect(0, 0, 1, 1); return cx.getImageData(0, 0, 1, 1).data[3]; };
    return [...document.querySelectorAll<HTMLElement>("main *, body > * *")].filter((el) => {
      const s = getComputedStyle(el);
      if (s.display === "none" || el.getBoundingClientRect().width === 0) return false;
      // A dashed border on every side is a drop zone ("Add photos"), not an outlined box.
      if ((["Top", "Right", "Bottom", "Left"] as const).every((k) => s[`border${k}Style` as "borderTopStyle"] === "dashed")) return false;
      return (["Top", "Right", "Bottom", "Left"] as const).every((k) => parseFloat(s[`border${k}Width` as "borderTopWidth"]) > 0 && s[`border${k}Style` as "borderTopStyle"] !== "none" && alpha(s[`border${k}Color` as "borderTopColor"]) > 0);
    }).map((el) => `${el.tagName.toLowerCase()}${el.getAttribute("aria-label") ? `[${el.getAttribute("aria-label")}]` : ""}.${String(el.className).slice(0, 40)}`);
  });
  expect(boxed, "elements drawn as outlined boxes").toEqual([]);
});

test("R2-15 Text contrast: every piece of text on the page is at least 4.5:1", async ({ page }) => {
  // "Text contrast ≥ 4.5:1."
  markMade();
  await open(page);
  await fillAll(page);
  await page.getByRole("button", { name: "Edit sections" }).waitFor();
  const targets: [string, Locator][] = [
    ["h1", page.getByRole("heading", { level: 1, name: "Your week" })],
    ["Last week header", h2(page, "Last week")],
    ["How last week went header", h2(page, "How last week went")],
    ["Leftovers header", h2(page, "Leftovers")],
    ["This week header", h2(page, "This week")],
    ["Media header", h2(page, "Media")],
    ["How textbox", page.getByRole("textbox", { name: "How last week went" })],
    ["Leftovers textbox", page.getByRole("textbox", { name: "Leftovers" })],
    ["About you row", aboutYou(page)],
    ["Weight", page.getByRole("spinbutton", { name: "Weight" })],
    ["Cycle phase", page.getByRole("combobox", { name: "Cycle phase" })],
    ["Add photos", page.getByRole("button", { name: /Add photos/ })],
    ["Copy for Claude", page.getByRole("button", { name: "Copy for Claude" })],
    ["Paste reply", page.getByRole("button", { name: "Paste Claude's reply" })],
    ["Edit sections", page.getByRole("button", { name: "Edit sections" })],
    ...MADE.map((m): [string, Locator] => [m.label, page.getByRole("article", { name: m.label })]),
  ];
  for (const [name, loc] of targets) {
    await loc.scrollIntoViewIfNeeded();
    const { ratio, fg, bg } = await paint(page, loc);
    expect(ratio, `${name}: ${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
  }
});

test("R2-16 The paste flow still works: paste a reply with the JSON block, press Import week, the meals are saved", async ({ page }) => {
  // "The existing paste flow (paste a reply with the JSON block, then Import) must still import meals."
  const week = {
    format: "recipe-box/week@1", week_of: "2026-12-21", targets: { calories: 1900, protein_g: 140, fat_g: 60, fiber_g: 30 }, notes: "R2 import test.",
    meals: ["mon", "tue"].map((n, i) => ({
      id: `${n}-dinner`, date: `2026-12-${21 + i}`, period: "dinner", title: `R2 paprika lentil stew ${i + 1}`, servings: 1, minutes: 25,
      ingredients: ["150 g red lentils", "200 g canned tomatoes"], steps: ["Simmer 20 min."], macros: { calories: 600, protein_g: 40, carbs_g: 60, fat_g: 15, fiber_g: 12 },
    })),
    groceries: [{ aisle: "Pantry", item: "red lentils", amount: "300 g" }],
  };
  const reply = "Here is your week.\n```json\n" + JSON.stringify(week, null, 2) + "\n```\nPaste this whole reply into Recipe Box → Import week.";
  await open(page);
  await page.getByRole("button", { name: "Paste Claude's reply" }).click();
  await page.getByRole("textbox", { name: /Claude's reply/ }).fill(reply);
  await page.getByRole("button", { name: "Import week" }).click();
  await expect.poll(() => sandboxQuery("select count(*) from plan_meals where title like 'R2 paprika lentil stew%'"), { timeout: 15_000 }).toBe("2");
});
