/**
 * What the campus login may open (2026-12-17).
 *
 * The admin area has two logins: Kevin's ('admin') and the campus one
 * ('simon'). The menu only ever showed the campus login its own pages,
 * but nothing stopped it opening the rest by address, or calling the
 * endpoints that send the newsletter and the Christmas email.
 *
 * This is the one list, and it names what is allowed: a new admin page
 * or endpoint is Kevin-only until it is added here. Read by
 * `middleware.ts` (pages) and `verifyAdminToken` in `lib/auth.ts`
 * (endpoints). Kevin-only actions inside the shared endpoints (approve
 * an edit, approve a departure) keep their own role checks.
 *
 * Runs on the Edge, so no Node imports.
 */

export const CAMPUS_HOME = '/admin/roster';

const CAMPUS_PATHS = [
  // Pages
  '/admin/login',
  '/admin/roster',
  '/admin/sotm',
  '/admin/messages',
  '/admin/campus-update',
  // Endpoints those pages call
  '/api/admin/auth',
  '/api/admin/logout',
  '/api/admin/roster',
  '/api/admin/sotm',
  '/api/admin/messages',
  '/api/admin/campus-update',
];

/** True when the campus login may open this page or call this endpoint. */
export function campusMayOpen(pathname: string): boolean {
  return CAMPUS_PATHS.some(p => pathname === p || pathname.startsWith(`${p}/`));
}
