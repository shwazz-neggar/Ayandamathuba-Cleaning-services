/**
 * ZOE's data sources. Discovery uses the Google Places API (New) — a licensed, official
 * source. Facebook/Instagram business search is not offered through any public API, so it
 * is not attempted (no scraping). Website checks read only the public homepage/contact page.
 */
import { recordUsage, type Ctx } from "./ctx.server";

export type PlaceResult = {
  placeId: string;
  name: string;
  address: string | null;
  phone: string | null;
  website: string | null;
  rating: number | null;
  reviews: number | null;
  category: string | null;
  businessStatus: string | null;
  mapsUrl: string | null;
};

const FIELDS = [
  "places.id",
  "places.displayName",
  "places.formattedAddress",
  "places.internationalPhoneNumber",
  "places.nationalPhoneNumber",
  "places.websiteUri",
  "places.rating",
  "places.userRatingCount",
  "places.primaryTypeDisplayName",
  "places.businessStatus",
  "places.googleMapsUri",
].join(",");

export async function searchPlaces(ctx: Ctx, query: string, limit: number): Promise<PlaceResult[]> {
  const key = ctx.env["GOOGLE_PLACES_API_KEY"];
  if (!key) throw new Error("Google Places is not connected — set GOOGLE_PLACES_API_KEY");
  const res = await ctx.fetch("https://places.googleapis.com/v1/places:searchText", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "X-Goog-Api-Key": key,
      "X-Goog-FieldMask": FIELDS,
    },
    body: JSON.stringify({ textQuery: query, pageSize: Math.min(20, Math.max(1, limit)) }),
  });
  if (!res.ok) {
    const t = (await res.text()).slice(0, 300);
    await recordUsage(ctx, {
      provider: "google_places",
      operation: "searchText",
      agent: "ZOE",
      ok: false,
      error: `${res.status} ${t}`,
    });
    throw new Error(`Google Places search failed: ${res.status} ${t}`);
  }
  await recordUsage(ctx, { provider: "google_places", operation: "searchText", agent: "ZOE" });
  const j = (await res.json()) as { places?: RawPlace[] };
  return (j.places ?? []).map((p) => ({
    placeId: p.id,
    name: p.displayName?.text ?? "Unnamed business",
    address: p.formattedAddress ?? null,
    phone: p.internationalPhoneNumber ?? p.nationalPhoneNumber ?? null,
    website: p.websiteUri ?? null,
    rating: p.rating ?? null,
    reviews: p.userRatingCount ?? null,
    category: p.primaryTypeDisplayName?.text ?? null,
    businessStatus: p.businessStatus ?? null,
    mapsUrl: p.googleMapsUri ?? null,
  }));
}
type RawPlace = {
  id: string;
  displayName?: { text: string };
  formattedAddress?: string;
  internationalPhoneNumber?: string;
  nationalPhoneNumber?: string;
  websiteUri?: string;
  rating?: number;
  userRatingCount?: number;
  primaryTypeDisplayName?: { text: string };
  businessStatus?: string;
  googleMapsUri?: string;
};

export type WebsiteFindings = {
  status: "none" | "outdated" | "basic" | "good" | "unknown";
  emails: string[];
  facebook: string | null;
  instagram: string | null;
  notes: string[];
};

const SOCIAL_ONLY = /(facebook\.com|instagram\.com|wa\.me|linktr\.ee|business\.site)/i;

async function getPage(
  ctx: Ctx,
  url: string,
): Promise<{ ok: boolean; html: string; finalUrl: string } | null> {
  try {
    const res = await ctx.fetch(url, {
      headers: { "user-agent": "WisdomCorpResearch/1.0 (+website review)", accept: "text/html" },
      redirect: "follow",
      signal: AbortSignal.timeout(8000),
    });
    const html = res.ok ? (await res.text()).slice(0, 400_000) : "";
    return { ok: res.ok, html, finalUrl: res.url || url };
  } catch {
    return null;
  }
}

export function extractEmails(html: string): string[] {
  const found = new Set<string>();
  for (const m of html.matchAll(/mailto:([^"'?\s>]+)/gi))
    found.add(decodeURIComponent(m[1]!).toLowerCase());
  for (const m of html.matchAll(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi))
    found.add(m[0].toLowerCase());
  return [...found]
    .filter(
      (e) =>
        !/\.(png|jpe?g|gif|svg|webp)$/.test(e) &&
        !/(sentry|wixpress|example\.|domain\.com|email\.com|yourdomain)/.test(e),
    )
    .slice(0, 5);
}

/** Looks at a business's public website and grades how much a new site would help. */
export async function analyzeWebsite(
  ctx: Ctx,
  url: string | null,
  now: Date,
): Promise<WebsiteFindings> {
  const notes: string[] = [];
  if (!url)
    return {
      status: "none",
      emails: [],
      facebook: null,
      instagram: null,
      notes: ["No website listed on Google"],
    };
  if (SOCIAL_ONLY.test(url))
    return {
      status: "none",
      emails: [],
      facebook: /facebook/.test(url) ? url : null,
      instagram: /instagram/.test(url) ? url : null,
      notes: [`Only a social/link page is listed (${new URL(url).hostname})`],
    };
  const page = await getPage(ctx, url);
  if (!page || !page.ok)
    return {
      status: "outdated",
      emails: [],
      facebook: null,
      instagram: null,
      notes: ["Listed website did not load"],
    };
  const html = page.html;
  let score = 0;
  if (page.finalUrl.startsWith("https://")) score++;
  else notes.push("No HTTPS");
  if (/<meta[^>]+name=["']viewport["']/i.test(html)) score++;
  else notes.push("Not mobile-friendly (no viewport tag)");
  const years = [...html.matchAll(/(?:©|&copy;|copyright)\s*(?:\d{4}\s*[-–]\s*)?(\d{4})/gi)].map(
    (m) => Number(m[1]),
  );
  const year = years.length ? Math.max(...years) : null;
  if (year && now.getUTCFullYear() - year >= 3) notes.push(`Copyright year ${year}`);
  else if (year) score++;
  if (/<table[^>]+(width|bgcolor)=|<font\b|<marquee|<frameset/i.test(html))
    notes.push("Uses very old HTML layout techniques");
  else score++;
  if (/wp-content|wix|squarespace|shopify|webflow|framer/i.test(html))
    notes.push("Built on a site builder/CMS");

  let emails = extractEmails(html);
  if (!emails.length) {
    for (const path of ["/contact", "/contact-us"]) {
      const c = await getPage(ctx, new URL(path, page.finalUrl).toString());
      if (c?.ok) emails = extractEmails(c.html);
      if (emails.length) break;
    }
  }
  const facebook = /https?:\/\/(www\.)?facebook\.com\/[A-Za-z0-9_.\-/]+/i.exec(html)?.[0] ?? null;
  const instagram = /https?:\/\/(www\.)?instagram\.com\/[A-Za-z0-9_.\-/]+/i.exec(html)?.[0] ?? null;
  const status = score >= 4 ? "good" : score >= 3 ? "basic" : "outdated";
  return { status, emails, facebook, instagram, notes };
}
