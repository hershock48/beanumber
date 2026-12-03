/**
 * What the person opening the box reads on the packing slip. Printful
 * prints no insert cards for us (Kevin, 2026-12-03: no pack-ins), so the
 * slip points to the emails, and carries the one step a gift recipient
 * needs, since they never see the buyer's email. Kept short; it prints small.
 *
 * Lives apart from orders.ts so tests can read it without the database.
 */
export const PACKING_SLIP_MESSAGE =
  'This Number has a name. Your next steps are in your email from Be A Number. Got this as a gift? Go to beanumber.org, enter the number on the back, and meet them.';

/** Logo Printful prints on the packing slip (converted to black and white). */
export const PACKING_SLIP_LOGO = 'https://www.beanumber.org/logo-be-a-number-primary-black.jpg';
