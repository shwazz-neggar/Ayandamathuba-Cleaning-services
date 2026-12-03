/** Normalisers used for duplicate prevention and the do-not-contact list. */

export function normalizeEmail(email: string | null | undefined): string | null {
  if (!email) return null;
  const e = email.trim().toLowerCase();
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e) ? e : null;
}

const COUNTRY_DIAL: Record<string, string> = {
  ZA: "27",
  NG: "234",
  KE: "254",
  GH: "233",
  BW: "267",
  NA: "264",
  GB: "44",
  US: "1",
  AE: "971",
  AU: "61",
  ZW: "263",
};

/** Best-effort E.164 digits (no "+"). Returns null when the number is clearly unusable. */
export function normalizePhone(
  phone: string | null | undefined,
  country?: string | null,
): string | null {
  if (!phone) return null;
  let digits = phone.replace(/[^\d+]/g, "");
  const cc = (country ?? "").toUpperCase();
  if (digits.startsWith("+")) digits = digits.slice(1);
  else if (cc === "US" && /^\d{10}$/.test(digits))
    digits = `1${digits}`; // (212) 555-0147
  else if (digits.startsWith("00")) digits = digits.slice(2);
  else if (digits.startsWith("0")) {
    const dial = COUNTRY_DIAL[cc];
    if (!dial) return null;
    digits = dial + digits.slice(1);
  }
  digits = digits.replace(/\D/g, "");
  return digits.length >= 8 && digits.length <= 15 ? digits : null;
}

export function slug(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "") // strip accents
    .replace(/['\u2019`]/g, "") // "Thabo's" and "Thabos" are the same name
    .replace(/\b(pty|ltd|cc|inc|llc|the)\b/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * One stable key per real-world business: phone wins (most unique), then email,
 * then name + city. Two discoveries of the same shop collapse into one lead.
 */
export function leadDedupeKey(lead: {
  business_name: string;
  city?: string | null;
  phone?: string | null;
  email?: string | null;
  country?: string | null;
}): string {
  const phone = normalizePhone(lead.phone, lead.country);
  if (phone) return `tel:${phone}`;
  const email = normalizeEmail(lead.email);
  if (email) return `email:${email}`;
  return `name:${slug(lead.business_name)}|${slug(lead.city ?? "")}`;
}

/** Address form stored on the suppression list for a given channel. */
export function suppressionAddress(
  channel: string,
  address: string,
  country?: string | null,
): string {
  if (channel === "email") return normalizeEmail(address) ?? address.trim().toLowerCase();
  if (channel === "whatsapp") return normalizePhone(address, country) ?? address.trim();
  return `${channel}:${address.trim()}`;
}
