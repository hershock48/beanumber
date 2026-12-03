/**
 * Printful catalog variant ids, generated 2026-09-14 (long sleeve
 * regenerated 2026-12-03 for the Gildan 2400) from the public
 * catalog API (GET https://api.printful.com/products/{id}). One entry
 * per garment, keyed by color name then size. Regenerate with the
 * snippet in docs/printful.md when a color is added.
 *
 * Do not edit by hand.
 */

export const PRINTFUL_VARIANTS: Record<string, { productId: number; model: string; colors: Record<string, { hex: string; sizes: Record<string, number> }> }> = {
  hoodie: {
    productId: 146,
    model: "18500",
    colors: {
      "Black": { hex: "#0b0b0b", sizes: { "S": 5530, "M": 5531, "L": 5532, "XL": 5533, "2XL": 5534 } },
      "Navy": { hex: "#131928", sizes: { "S": 5594, "M": 5595, "L": 5596, "XL": 5597, "2XL": 5598 } },
      "Sport Grey": { hex: "#9b969c", sizes: { "S": 5610, "M": 5611, "L": 5612, "XL": 5613, "2XL": 5614 } },
      "Forest Green": { hex: "#222E1F", sizes: { "S": 20570, "M": 20571, "L": 20572, "XL": 20573, "2XL": 20574 } },
    },
  },
  longSleeve: {
    productId: 57,
    model: "2400",
    colors: {
      "Black": { hex: "#080808", sizes: { "S": 3456, "M": 3457, "L": 3458, "XL": 3459, "2XL": 3460 } },
      "Navy": { hex: "#152438", sizes: { "S": 3544, "M": 3545, "L": 3546, "XL": 3547, "2XL": 3548 } },
      "Forest Green": { hex: "#213b21", sizes: { "S": 3488, "M": 3489, "L": 3490, "XL": 3491, "2XL": 3492 } },
      "White": { hex: "#ffffff", sizes: { "S": 3448, "M": 3449, "L": 3450, "XL": 3451, "2XL": 3452 } },
    },
  },
};
