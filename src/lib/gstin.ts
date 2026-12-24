/** GSTIN structure, check digit and state codes. Pure functions, no I/O. */

export const STATES: Record<string, string> = {
  "01": "Jammu and Kashmir", "02": "Himachal Pradesh", "03": "Punjab", "04": "Chandigarh", "05": "Uttarakhand",
  "06": "Haryana", "07": "Delhi", "08": "Rajasthan", "09": "Uttar Pradesh", "10": "Bihar", "11": "Sikkim",
  "12": "Arunachal Pradesh", "13": "Nagaland", "14": "Manipur", "15": "Mizoram", "16": "Tripura", "17": "Meghalaya",
  "18": "Assam", "19": "West Bengal", "20": "Jharkhand", "21": "Odisha", "22": "Chhattisgarh", "23": "Madhya Pradesh",
  "24": "Gujarat", "25": "Daman and Diu", "26": "Dadra and Nagar Haveli and Daman and Diu", "27": "Maharashtra",
  "28": "Andhra Pradesh (old)", "29": "Karnataka", "30": "Goa", "31": "Lakshadweep", "32": "Kerala", "33": "Tamil Nadu",
  "34": "Puducherry", "35": "Andaman and Nicobar Islands", "36": "Telangana", "37": "Andhra Pradesh", "38": "Ladakh",
  "96": "Outside India", "97": "Other Territory", "99": "Centre Jurisdiction",
};

const ALIASES: Record<string, string> = {
  orissa: "21", uttaranchal: "05", pondicherry: "34", "new delhi": "07", "nct of delhi": "07", "jammu & kashmir": "01",
  "andaman & nicobar islands": "35", "andhra pradesh": "37", "dadra & nagar haveli": "26", "daman & diu": "26",
};

const CHARS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const PATTERN = /^\d{2}[A-Z]{5}\d{4}[A-Z][0-9A-Z]{3}$/;

export const cleanGstin = (value: string) => value.toUpperCase().replace(/[^0-9A-Z]/g, "");

export function gstinCheckDigit(first14: string): string {
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const product = CHARS.indexOf(first14[i]!) * (i % 2 === 0 ? 1 : 2);
    sum += Math.floor(product / 36) + (product % 36);
  }
  return CHARS[(36 - (sum % 36)) % 36]!;
}

export function gstinProblem(value: string): string | null {
  const gstin = cleanGstin(value);
  if (gstin.length !== 15) return `has ${gstin.length} characters, not 15`;
  if (!PATTERN.test(gstin)) return "is not in GSTIN format";
  if (!STATES[gstin.slice(0, 2)]) return `starts with ${gstin.slice(0, 2)}, which is not a state code`;
  if (gstinCheckDigit(gstin) !== gstin[14]) return "fails its check digit, so a character is wrong";
  return null;
}

/** State code from free text such as "Karnataka (29)", "29-Karnataka" or "Karnataka". */
export function stateCode(text: string | null | undefined): string | null {
  if (!text) return null;
  const lower = text.toLowerCase();
  for (const [name, code] of Object.entries(ALIASES)) if (lower.includes(name)) return code;
  for (const [code, name] of Object.entries(STATES)) if (lower.includes(name.toLowerCase())) return code;
  const digits = lower.match(/(?:^|\D)(\d{2})(?:\D|$)/)?.[1];
  return digits && STATES[digits] ? digits : null;
}
