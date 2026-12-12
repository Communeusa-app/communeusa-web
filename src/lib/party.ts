/** What to show when an official has no party on record. Many local offices are nonpartisan or appointed,
 *  and for the rest we simply do not have one, so the wording stays neutral. */
export const NO_PARTY_LABEL = "No party listed";

export function partyLabel(party: string | null | undefined): string {
  const trimmed = party?.trim();
  return trimmed ? trimmed : NO_PARTY_LABEL;
}

/** Text color for a party name. The data spells it "Democratic" (Open States and Congress style) in most places
 *  and "Democrat" in a few, so both are accepted. Every other party, and no party, stays neutral. */
export function partyClass(party: string | null | undefined): string {
  const p = party?.trim().toLowerCase();
  if (p === "democratic" || p === "democrat") return "text-brand-primary dark:text-brand-light-blue";
  if (p === "republican") return "text-brand-red";
  return "text-muted";
}
