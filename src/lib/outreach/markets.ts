/**
 * The markets WisdomCorp sells into: South Africa, the United Arab Emirates and the USA.
 * Each market has its own currency, local time zone (for quiet hours) and metro areas
 * (used by JONES's pricing). Leads from other countries fall back to the base currency.
 */
export const CURRENCIES = ["ZAR", "USD", "AED"] as const;
export type Currency = (typeof CURRENCIES)[number];

export type Market = {
  country: string;
  label: string;
  currency: Currency;
  timezone: string;
  metros: string[];
};

export const MARKETS: Record<string, Market> = {
  ZA: {
    country: "ZA",
    label: "South Africa",
    currency: "ZAR",
    timezone: "Africa/Johannesburg",
    metros: [
      "johannesburg",
      "cape town",
      "pretoria",
      "durban",
      "sandton",
      "centurion",
      "umhlanga",
      "stellenbosch",
    ],
  },
  AE: {
    country: "AE",
    label: "United Arab Emirates",
    currency: "AED",
    timezone: "Asia/Dubai",
    metros: ["dubai", "abu dhabi", "sharjah"],
  },
  US: {
    country: "US",
    label: "United States",
    currency: "USD",
    timezone: "America/New_York",
    metros: [
      "new york",
      "los angeles",
      "chicago",
      "houston",
      "miami",
      "dallas",
      "atlanta",
      "san francisco",
      "seattle",
      "boston",
      "austin",
      "phoenix",
      "washington",
    ],
  },
};

// US states west of the Eastern time zone, so quiet hours follow the client's own clock.
const US_ZONES: [string[], string][] = [
  [
    ["los angeles", "san francisco", "san diego", "seattle", "portland", "las vegas"],
    "America/Los_Angeles",
  ],
  [["denver", "phoenix", "salt lake"], "America/Denver"],
  [
    ["chicago", "houston", "dallas", "austin", "san antonio", "minneapolis", "nashville"],
    "America/Chicago",
  ],
];

export function marketFor(country: string | null | undefined): Market | null {
  return MARKETS[(country ?? "").toUpperCase()] ?? null;
}

export function currencyFor(country: string | null | undefined, base: string): Currency {
  const m = marketFor(country);
  if (m) return m.currency;
  return (CURRENCIES as readonly string[]).includes(base) ? (base as Currency) : "ZAR";
}

/** The client's local time zone for quiet hours; falls back to the owner's time zone. */
export function timezoneFor(
  country: string | null | undefined,
  city: string | null | undefined,
  fallback: string,
): string {
  const m = marketFor(country);
  if (!m) return fallback;
  if (m.country === "US") {
    const c = (city ?? "").toLowerCase();
    for (const [cities, tz] of US_ZONES) if (cities.some((x) => c.includes(x))) return tz;
  }
  return m.timezone;
}

/** "R16 100", "$3,500", "AED 12,000". */
export function money(
  amount: number | string | null | undefined,
  currency: string = "ZAR",
): string {
  if (amount == null || amount === "") return "—";
  const n = Number(amount);
  if (currency === "USD") return `$${n.toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
  if (currency === "AED") return `AED ${n.toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
  if (currency === "ZAR") return `R${n.toLocaleString("en-ZA", { maximumFractionDigits: 0 })}`;
  return `${currency} ${n.toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
}

export type FxRates = Record<string, number>;

/** How many base-currency units one unit of `currency` is worth (1 for the base itself). */
export function fxRate(fx: FxRates | null | undefined, currency: string, base: string): number {
  if (currency === base) return 1;
  const toBase = Number(fx?.[currency]);
  const baseRate = Number(fx?.[base] ?? 1);
  if (!Number.isFinite(toBase) || toBase <= 0) return 1;
  return toBase / (Number.isFinite(baseRate) && baseRate > 0 ? baseRate : 1);
}

export function convert(
  amount: number,
  from: string,
  to: string,
  fx: FxRates | null | undefined,
  base: string,
): number {
  if (from === to) return amount;
  return (amount * fxRate(fx, from, base)) / fxRate(fx, to, base);
}

export function parseFx(v: unknown): FxRates {
  const out: FxRates = {};
  if (v && typeof v === "object")
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
      const n = Number(x);
      if (Number.isFinite(n) && n > 0) out[k] = n;
    }
  return out;
}
