export function money(value: number | null | undefined, currency: string | null = "INR", whole = false): string {
  if (value == null) return "";
  const digits = whole ? 0 : 2;
  const options = { minimumFractionDigits: digits, maximumFractionDigits: digits };
  try {
    return new Intl.NumberFormat("en-IN", { style: "currency", currency: currency || "INR", ...options }).format(value).replace("₹", "₹\u200a\u2060"); // hair space that cannot wrap: the sign sits too tight against digits
  } catch {
    return `${currency} ${value.toLocaleString("en-IN", options)}`;
  }
}

export const count = (value: number) => value.toLocaleString("en-IN", { maximumFractionDigits: 3 });

export function day(iso: string | null | undefined): string {
  if (!iso) return "";
  const date = new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

export const addDays = (iso: string, days: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + days * 864e5).toISOString().slice(0, 10);

/** Today in India, where filing and payment deadlines are counted. */
export const todayInIndia = () => new Date(Date.now() + 5.5 * 36e5).toISOString().slice(0, 10);

const SMALL: Record<string, number> = Object.fromEntries(
  "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ").map((w, i) => [w, i]),
);
"twenty thirty forty fifty sixty seventy eighty ninety".split(" ").forEach((w, i) => (SMALL[w] = (i + 2) * 10));
SMALL.fourty = 40;
const SCALE: Record<string, number> = { thousand: 1e3, lakh: 1e5, lakhs: 1e5, lac: 1e5, lacs: 1e5, million: 1e6, crore: 1e7, crores: 1e7, billion: 1e9 };
const NOISE = new Set("rupees rupee rs inr usd dollars dollar only and paise paisa cents cent in words amount indian us total euro euros pounds".split(" "));

/** "Sixty Five Thousand Two Hundred Fifty Four Rupees Only" → 65254. Null when any word is not understood. */
export function wordsToNumber(text: string): number | null {
  const read = (words: string[]): number | null => {
    let total = 0, group = 0, seen = false;
    for (const word of words) {
      if (word in SMALL) group += SMALL[word]!;
      else if (word === "hundred") group = (group || 1) * 100;
      else if (word in SCALE) { total += (group || 1) * SCALE[word]!; group = 0; }
      else if (NOISE.has(word)) continue;
      else return null;
      seen = true;
    }
    return seen ? total + group : null;
  };
  const words = text.toLowerCase().replace(/[^a-z]+/g, " ").trim().split(" ");
  const paise = words.findIndex((w) => /^(paise|paisa|cents?)$/.test(w));
  if (paise < 0) return read(words);
  // "... and Fifty Paise" and "... Rupees and Paise Fifty" are both common.
  const split = words.findLastIndex((w, i) => (i < paise || paise === words.findIndex((x) => x === w)) && /^(and|rupees?)$/.test(w) && i < paise);
  if (split < 0) return null;
  const whole = read(words.slice(0, split)), part = read(words.slice(split + 1));
  return whole == null || part == null || part > 99 ? null : whole + part / 100;
}
