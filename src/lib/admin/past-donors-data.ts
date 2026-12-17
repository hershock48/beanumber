/** Reads what `past-donors.ts` needs and returns the list. */
import { ilike, isNotNull } from 'drizzle-orm';
import { db } from '@/lib/db/client';
import { communications, donations, donors, sponsorships } from '@/lib/db/schema';
import { donorTotals, type GiftRow } from './donor-totals';
import { todayInMichigan } from './format-day';
import { findPastDonors, importedGiftCount, type PastDonorList } from './past-donors';

export async function getPastDonors(): Promise<PastDonorList> {
  const [donorRows, giftRows, sponsorshipRows, contactRows] = await Promise.all([
    db
      .select({
        id: donors.id,
        name: donors.name,
        email: donors.email,
        status: donors.donorStatus,
        total: donors.totalLifetimeGiving,
        firstGift: donors.firstDonationDate,
        lastGift: donors.mostRecentDonation,
        notes: donors.notes,
      })
      .from(donors),
    db
      .select({
        donorId: donations.donorId,
        date: donations.donationDate,
        amount: donations.donationAmount,
        status: donations.paymentStatus,
      })
      .from(donations)
      .where(isNotNull(donations.donorId)),
    db
      .select({
        email: sponsorships.sponsorEmail,
        name: sponsorships.sponsorName,
        status: sponsorships.status,
        monthlyAmount: sponsorships.monthlyAmount,
        updatedAt: sponsorships.updatedAt,
      })
      .from(sponsorships),
    // Only contact somebody logged by hand or sent from a donor's page.
    // Newsletters and receipts don't count as reaching out.
    db
      .select({
        donorId: communications.relatedDonorId,
        email: communications.recipientEmail,
        sendDate: communications.sendDate,
        createdAt: communications.createdAt,
        subject: communications.subject,
      })
      .from(communications)
      .where(ilike(communications.emailType, 'Interaction%')),
  ]);

  const giftsByDonor = new Map<string, GiftRow[]>();
  for (const { donorId, ...gift } of giftRows) {
    if (!donorId) continue;
    giftsByDonor.set(donorId, [...(giftsByDonor.get(donorId) ?? []), gift]);
  }

  return findPastDonors(
    donorRows.map(d => {
      const gifts = giftsByDonor.get(d.id) ?? [];
      const totals = donorTotals({ total: d.total, firstGift: d.firstGift, lastGift: d.lastGift }, gifts);
      return {
        id: d.id,
        name: d.name,
        email: d.email,
        status: d.status,
        lifetimeGiving: totals.lifetimeGiving,
        lastGift: totals.lastGift,
        giftCount:
          importedGiftCount(d.notes) + gifts.filter(g => (g.status ?? '').toLowerCase() === 'succeeded').length,
      };
    }),
    sponsorshipRows.map(s => ({
      email: s.email,
      name: s.name,
      status: s.status,
      monthlyAmount: Number(s.monthlyAmount ?? 0),
      changedOn: s.updatedAt ? todayInMichigan(new Date(s.updatedAt)) : null,
    })),
    contactRows.map(c => ({
      donorId: c.donorId,
      email: c.email,
      at: c.sendDate ?? new Date(c.createdAt).toISOString().slice(0, 10),
      logged: c.subject ?? '',
    })),
    todayInMichigan()
  );
}
