// Short ticket title for lists: the AI-written title stored with the ticket,
// or (older tickets / AI unavailable) the subtype as a phrase plus the area —
// the same rule as vema_orchestrator.fallback_title and migration 022.
export function ticketTitle(t: { title?: string | null; subtype?: string | null; area?: string | null }): string {
  if (t.title && t.title.trim()) return t.title.trim();
  const phrase = (t.subtype || "Complaint").trim().replace(/\//g, " or ");
  const title = phrase.charAt(0).toUpperCase() + phrase.slice(1);
  return t.area && t.area.trim() ? `${title} in ${t.area.trim()}` : title;
}
