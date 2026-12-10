// Where a notification's action button ("Approve or dispute", "Review", ...)
// takes the user, as an in-app path for react-router.
//
// The backend stores action_url as a full URL (FRONTEND_URL + role prefix +
// path). navigate() treats a full URL as a relative path and lands on the 404
// page, and older rows carry an old frontend host, so only the path is used.
// It is also re-based onto the current user's own section, and pages a role
// doesn't have are mapped to the nearest one it does.
import type { Notification } from "@/services/api";
import { ROLE_HOME } from "@/components/ProtectedRoute";

const SECTIONS: Record<string, string[]> = {
  "/admin": [
    "", "inventory", "demand-prediction", "procurement", "approvals", "vendor-applications",
    "vendor-catalogue", "place-order", "tracking", "payments", "outage-prediction", "complaints",
    "categories", "notifications",
  ],
  "/procurement": [
    "", "approvals", "vendors", "vendor-applications", "vendor-catalogue", "place-order", "tracking",
    "notifications",
  ],
  "/cr": ["", "tickets", "categories", "notifications"],
  "/portal": [""],
};

function stripSection(path: string): string {
  const m = path.match(/^\/(admin|procurement|cr|portal)(?=\/|$|\?|#)(.*)$/);
  return m ? m[2] || "" : path;
}

export function notificationTarget(n: Notification, role: string | undefined): string | null {
  if (!n.action_url) return null;
  const base = ROLE_HOME[role ?? "admin"] ?? "/admin";

  let path = n.action_url;
  try {
    const u = new URL(n.action_url, window.location.origin);
    path = u.pathname + u.search + u.hash;
  } catch {
    /* already a path */
  }

  let rest = stripSection(path);
  const meta = (n.metadata ?? {}) as Record<string, unknown>;
  const orderId = (meta.order_id as string | undefined) ?? (n.entity_type === "vendor_order" ? n.entity_id : null);
  const ticket = (meta.ticket_code as string | undefined) ?? null;

  // The ticket list is /admin/complaints for admins and /cr/tickets for reps.
  if (base === "/cr") rest = rest.replace(/^\/complaints(?=\/|$|\?)/, "/tickets");
  if (base === "/admin") rest = rest.replace(/^\/tickets(?=\/|$|\?)/, "/complaints");
  if (ticket && /^\/(complaints|tickets)$/.test(rest)) rest += `?ticket=${encodeURIComponent(ticket)}`;

  const first = rest.replace(/^\//, "").split(/[/?#]/)[0];
  if (!(SECTIONS[base] ?? [""]).includes(first)) {
    // e.g. procurement has no Payments page: open the order instead
    if (orderId && SECTIONS[base]?.includes("tracking")) rest = `/tracking/${orderId}`;
    else rest = SECTIONS[base]?.includes("notifications") ? "/notifications" : "";
  }
  return base + rest;
}
