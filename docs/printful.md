# Printful: the dropship line

Every piece sold on /shirts is printed and shipped by Printful, the four colorway tees included (since 2026-12-07, `TEES_VIA_PRINTFUL` in `src/lib/products.ts`). The only thing still handed over by Kevin is a market booth sale. A sponsor reordering a shirt with the number they already hold prints at Printful too (since 2026-12-08, see "Reorders" below). Built 2026-09-14.

## What happens on an order

1. A buyer adds a seasonal piece on `/shirts` (the "fall drop" section, which only renders for products marked `available: true` in `src/lib/products.ts`) and pays through the normal cart checkout.
2. The Stripe webhook inserts a fulfillment row with `fulfillment_source = 'printful'`, then calls `submitPrintfulOrder` (`src/lib/printful/orders.ts`).
3. That assigns the shirt number: lowest free number in the Active batch, skipping numbers on other fulfillment rows, numbers claimed on sponsorships, numbers in the stocked list, and reserved canonical numbers. It runs inside a transaction under an advisory lock so two orders never get the same number.
4. It posts the order to Printful with two print files by URL: `/print/front/globe.png?ink=white` and `/print/back/47.png?ink=white`. Printful fetches each URL once and caches it. The row gets `printful_order_id` and `printful_status`.
5. With `PRINTFUL_AUTO_CONFIRM` unset the order is a **draft**: it appears in the Printful dashboard, Kevin looks at the mockup and confirms (which is when Printful charges the card on file). With it set to `true`, orders go straight to production.
6. Printful calls `/api/webhooks/printful?key=...` as the order moves. On `package_shipped` the row flips to Shipped with tracking, the buyer gets a shipped email with the tracking link, and the drip clock starts at ship plus 3 days (same as the in-house ship button). On failed, canceled, or on-hold, Kevin gets an alert email and the row shows the reason in the admin Printful tab with a Retry.

If the submit fails (Printful down, bad address, no active batch), nothing is lost: Stripe has the money, the row sits in the Printful tab with the error and a Retry button, and Kevin gets an email.

## Reorders

A monthly sponsor can order another shirt with their own number from the card on their kid's page (`ReorderShirtCard`, `/api/sponsor/portal-purchase`, `order_type: 'portal_repeat'`). It prints at Printful like any tee, with these differences:

- The number is one the sponsor holds, read by their email across all of their rows (`src/lib/reorder-number.ts`, `numberHolding` in `db/queries.ts`). A person can have a Holder row with the claim and a separate Active row with none, so one row is not enough. The kid's own number is used only when that email has claimed nothing anywhere and nobody else has claimed it. A co-sponsor of a kid whose number is someone else's gets no card and is refused by the route. The card sends the number it showed and the route refuses a mismatch before checkout.
- The route accepts the posted row when it is the session's own row or carries the session's email. Anyone with more than one sponsorship row was turned away before this (2026-12-08).
- The Stripe webhook writes the row with the number already on it, and `REORDER_NOTE` (`+reorder`) on the first line of its notes. `submitPrintfulOrder` never assigns a number to a row that already has one, and refuses a reorder row that has none.
- A reorder row shares its number with the first shirt's row, so migration 0026 leaves reorder rows out of the one-Printful-row-per-number index. Without 0026 the insert is refused; the webhook then emails Kevin ("Fulfillment write FAILED") instead of treating it as a Stripe retry.
- The packing slip and the shipped email are the short reorder versions: same number, same kid, no reveal steps, no letter, no monthly ask.
- The drip does not restart when it ships.
- A canceled reorder keeps its number on the row and the number never goes back to the pool. The canceled row is finished (no Retry): Kevin refunds in Stripe, and the sponsor can order again from the card, which makes a new row.
- The number's page stays open while the reorder prints.
- Meadow has no youth sizes at Printful. The card does not offer them and the route rejects them before checkout.

Free shipping on a reorder is unchanged, so Printful's shipping comes out of the $25.

## Setup (once)

1. Apply `drizzle/0019_printful_fulfillment.sql` in the Supabase SQL editor.
2. In Printful: create a store of type **API** (Settings > Stores > Add > API), then Settings > API > create a private token scoped to that store.
3. Vercel env (then redeploy):
   - `PRINTFUL_API_KEY` the token
   - `PRINTFUL_STORE_ID` only if the token can see more than one store
   - `PRINTFUL_WEBHOOK_SECRET` any long random string
   - `PRINTFUL_AUTO_CONFIRM` leave unset for drafts
   - `NEXT_PUBLIC_SITE_URL` must be `https://www.beanumber.org` (the print-file URLs are built from it)
4. Register the webhook: `POST /api/admin/printful/setup-webhook` (sign in to the admin first, then open it in the browser's console or use the X-Admin-Token header). `GET` on the same path shows what Printful has registered.
5. Enter the stocked numbers: admin > Fulfillment > Printful tab > Edit stocked numbers. Every number ever pressed on a tee, sold or not.
6. Open a batch as Active on `/admin/batches` if none is (the assigner refuses to issue numbers otherwise).
7. Place a test order: admin > Fulfillment > Printful tab > "Place a test order" (`/api/admin/printful/test-order`). It runs the real path to any address and lands as a draft. Confirm it in Printful to get one real piece in hand.
8. When the piece looks right: set prices, colors, and `available: true` in `src/lib/products.ts`, and decide on `PRINTFUL_AUTO_CONFIRM`.

## The print files

Rendered by `src/lib/printful/print-files.ts` with resvg at 300 DPI. Each file is a whole Printful print area, so Printful maps it 1:1 and the art prints at the inches set in code. The layout was measured from the hand-printed shirt (Gildan M, photos 2026-12-03) and matches the sample order placed in Printful's designer the same day:

- Back: CHANGE THE WORLD 9.5in wide, its top 3.62in below the top of the 12 x 16in back area, centered, with the logo, ORDER # and the four-digit number below in the shirt's proportions. The back area is the same on every garment and size, so one back file serves every size.
- Front: the globe 8.8in wide, centered. Front areas change with the size, so the front URL names its area (`?area=tee-lg`) and `frontAreaFor(garment, size)` in `print-files.ts` picks it per order line. Tee XS to M is 11.5 x 13.8in, L and up 15 x 18in (sent as `front_large`); long sleeve 12 x 16in; hoodie S 11in to 2XL 14in square.
- Christmas front: the long sleeve and hoodie carry `frontDesign: 'ornament'` in `products.ts` for the 2026 season, the same globe with an ornament cap and hanger loop (8.8 x 10.48in). The art starts where the globe would, so the globe sits 1.66in lower; on hoodie S and M it rises to fit the area. Set both back to `'globe'` after Christmas. URL: `/print/front/ornament.png?ink=&area=`.

All lettering is pre-outlined into `src/lib/printful/print-art.generated.ts` by `scripts/print-art/build-print-art.cjs` (reads Berlin Sans FB Demi, Tw Cen MT and Arial Bold from `C:/Windows/Fonts` on Kevin's PC), so no font file is read at render time and the render is identical on Vercel. Rerun the script only to change the art.

Not yet confirmed by a real piece: the tee XS to M globe height (assumed the same 2.585in below the top of the area as the large area), the hoodie front (placeholder, 1in down), and the long sleeve, which Printful scales by size on its side.

Look at them before shipping anything:

```bash
npx tsx scripts/print-preview.ts 47
```

writes every full-size file Printful would get (back for that number, every front area, both inks) and one contact sheet per ink, at true relative size, to `out/print-preview/`.

After changing any layout constant bump `PRINT_VERSION`, because Printful caches by URL.

## Variant ids

`src/lib/printful/catalog-variants.ts` is generated from the public catalog API. To add a color, fetch `https://api.printful.com/products/57` (long sleeve, Gildan 2400) or `/146` (hoodie), find the variant ids for the color across S to 2XL, add them to that file, then add the color to the product in `products.ts` with its ink (white on dark, black on light).

## Costs at build time

Long sleeve (Gildan 2400, switched from the Bella+Canvas 3501 on 2026-12-03 to save $3.57 a shirt): base $15.09, back placement $5.95, US shipping from $4.95, about $26 landed. Hoodie (Gildan 18500): base $22.63, back placement $5.95, shipping $7.19, about $36 landed. Prices checked 2026-12-03 at XL. Suggested retail $38 to $40 and $50. The number on the back neck label instead of a full back placement would drop the placement cost to roughly $2.20 to $3.95; that is a `type` change on the back file in `orders.ts` plus a smaller canvas.
