/**
 * /gift/card: a card to print and hand over while the gift is still
 * being made (2026-12-08).
 *
 * Every piece is printed to order and takes about two weeks. After the
 * Christmas cut-off (src/lib/arrive-by.ts) the shop says so, and a gift
 * buyer with nothing to hand over on the day has little reason to
 * order. This is the thing to hand over: one US Letter page that says
 * a Number is on its way and what to do when it arrives.
 *
 * The card never shows a number. The person it is for meets their kid
 * by typing the number in themselves, and nobody knows the number until
 * the piece is printed anyway.
 *
 * The names typed into "For" and "From" stay in the browser. They are
 * not sent anywhere and not put in the address bar.
 */

import type { Metadata } from 'next';
import { GiftCard } from './GiftCard';

export const metadata: Metadata = {
  title: 'A card for your gift',
  description: 'Print this card and hand it over while their Be A Number gift is being made.',
  robots: { index: false, follow: false },
};

export default function GiftCardPage() {
  return <GiftCard />;
}
