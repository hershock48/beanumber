/**
 * The product list Facebook and Instagram read for the shop
 * (src/lib/social-catalog.ts). Built from the code with each deploy, so
 * it is never out of step with the shop page.
 */
import { catalogCsv } from '@/lib/social-catalog';

export const dynamic = 'force-static';

export function GET() {
  return new Response(catalogCsv(), {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'inline; filename="meta-products.csv"',
      'X-Robots-Tag': 'noindex',
    },
  });
}
