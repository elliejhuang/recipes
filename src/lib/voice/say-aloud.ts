/**
 * Recipe shorthand written out for Kokoro, which reads "1/2 cup" as "one slash two cup" and "2 tsp" letter by letter.
 * Apple's voice copes with these on its own, so only the text sent to Kokoro changes.
 */
const FRACTION: Record<string, string> = {
  "1/2": "half", "1/3": "a third", "2/3": "two thirds", "1/4": "a quarter", "3/4": "three quarters", "1/8": "an eighth",
};
const GLYPH: Record<string, string> = { "½": "1/2", "⅓": "1/3", "⅔": "2/3", "¼": "1/4", "¾": "3/4", "⅛": "1/8" };
const UNIT: Record<string, string> = {
  tbsp: "tablespoon", tbsps: "tablespoon", tsp: "teaspoon", tsps: "teaspoon", oz: "ounce", lb: "pound", lbs: "pound",
  g: "gram", kg: "kilogram", ml: "milliliter", l: "liter", min: "minute", mins: "minute", sec: "second", secs: "second",
  hr: "hour", hrs: "hour",
};

export function sayAloud(text: string): string {
  return (
    text
      .replace(/(\d)?\s*([½⅓⅔¼¾⅛])/g, (_, whole, g) => `${whole ? `${whole} ` : ""}${GLYPH[g]}`)
      // "20-25", "1/2-3/4": a range, unless it's a date or a code.
      .replace(/(\d)\s*[-–—]\s*(?=\d)/g, "$1 to ")
      .replace(/(\d)\s*°\s*([CF])?\b/g, (_, n, scale) => `${n} degrees${scale === "C" ? " Celsius" : scale === "F" ? " Fahrenheit" : ""}`)
      .replace(/°\s*/g, " degrees ")
      .replace(/(\d+(?:\.\d+)?(?:\/\d+)?)(\s*-\s*|\s*)(tbsps?|tsps?|oz|lbs?|kg|g|ml|l|mins?|secs?|hrs?)\b\.?/gi, (all, n: string, gap: string, u: string, at: number, whole: string) => {
        const word = UNIT[u.toLowerCase()];
        // "A 14-oz can" is a 14 ounce can.
        const one = n === "1" || gap.includes("-") || (n.includes("/") && !/\d\s+$/.test(whole.slice(0, at)));
        // A full stop that ends the sentence stays; the one in "20 min. more" goes.
        const stop = all.endsWith(".") && /^\s*$|^\s+[A-Z]/.test(whole.slice(at + all.length)) ? "." : "";
        return `${n} ${word}${one ? "" : "s"}${stop}`;
      })
      .replace(/(\d+)\s+(1\/2|1\/3|2\/3|1\/4|3\/4|1\/8)\b/g, (_, n, f) => `${n} and ${FRACTION[f] === "half" ? "a half" : FRACTION[f]}`)
      .replace(/\b(1\/2|1\/3|2\/3|1\/4|3\/4|1\/8)\b( (?:cup|tablespoon|teaspoon|pound|ounce)\b)?/g, (_, f, unit) =>
        !unit ? FRACTION[f] : `${FRACTION[f]}${f === "1/2" ? " a" : " of a"}${unit}`)
      .replace(/\s+/g, " ")
      .trim()
  );
}
