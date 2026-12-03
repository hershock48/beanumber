/**
 * BANNavigation — server wrapper around BANNavigationClient.
 *
 * Reads the sponsor_session cookie on the server and passes a
 * `signedIn` boolean down to the client component so the auth slot
 * in the nav can render the correct CTA. Signed in → "Sign out"
 * form that POSTs to /api/sponsor/logout. Signed out → "Sign in"
 * link to /signin.
 *
 * Doing this server-side avoids a flicker between "no auth" and
 * "auth detected" on initial render, and avoids exposing whether
 * the user is signed in via a non-httpOnly client cookie.
 *
 * ┌─────────────────────────────────────────────────────────────┐
 * │ DO NOT IMPORT THIS FILE FROM A CLIENT COMPONENT.            │
 * │                                                             │
 * │ This is an async server component. Async server components  │
 * │ rendered from inside a 'use client' tree throw at runtime   │
 * │ — "Async components are only allowed in server components." │
 * │                                                             │
 * │ Client pages (HomePageContent, ShirtsPageContent, the rep   │
 * │ pages, the sponsorship page) should import:                 │
 * │                                                             │
 * │   import { BANNavigationClient as BANNavigation }           │
 * │     from '@/components/BANNavigationClient';                │
 * │                                                             │
 * │ The client component falls back to a one-shot fetch against │
 * │ /api/session/status to populate signedIn after mount.       │
 * └─────────────────────────────────────────────────────────────┘
 */

import { readSponsorSession } from '@/lib/sponsor-session';
import { BANNavigationClient } from './BANNavigationClient';

interface BANNavigationProps {
  currentPath?: string;
  transparent?: boolean;
}

async function readSignedIn(): Promise<boolean> {
  return (await readSponsorSession()) !== null;
}

export async function BANNavigation(props: BANNavigationProps) {
  const signedIn = await readSignedIn();
  return <BANNavigationClient {...props} signedIn={signedIn} />;
}
