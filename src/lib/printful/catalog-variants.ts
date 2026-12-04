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
  // Tees (added 2026-12-03). Keyed by Printful's color name; products.ts
  // maps each colorway onto one: Onyx Black, Meadow Military Green,
  // Blossom Light Pink, Sky Light Blue.
  tee: {
    productId: 438,
    model: "5000",
    colors: {
      "Black": { hex: "#141313", sizes: { "S": 11546, "M": 11547, "L": 11548, "XL": 11549, "2XL": 11550 } },
      "Military Green": { hex: "#737a5f", sizes: { "S": 15867, "M": 15868, "L": 15869, "XL": 15870, "2XL": 15871 } },
      "Light Pink": { hex: "#ffd4d5", sizes: { "S": 11551, "M": 11552, "L": 11553, "XL": 11554, "2XL": 11555 } },
      "Light Blue": { hex: "#d9efff", sizes: { "S": 15861, "M": 15862, "L": 15863, "XL": 15864, "2XL": 15865 } },
    },
  },
  // Youth tee. No green in this line, so Meadow has no youth sizes on Printful.
  youthTee: {
    productId: 732,
    model: "5000B",
    colors: {
      "Black": { hex: "#090909", sizes: { "S": 18686, "M": 18687, "L": 18688, "XL": 18689 } },
      "Light Pink": { hex: "#FFD4D5", sizes: { "S": 22364, "M": 22365, "L": 22366, "XL": 22367 } },
      "Light Blue": { hex: "#C1D5E6", sizes: { "S": 22369, "M": 22370, "L": 22371, "XL": 22372 } },
    },
  },
  // Crewneck sweatshirt (added 2026-12-04), the hoodie's four colors.
  crewneck: {
    productId: 145,
    model: "18000",
    colors: {
      "Black": { hex: "#0b0b0b", sizes: { "S": 5434, "M": 5435, "L": 5436, "XL": 5437, "2XL": 5438 } },
      "Navy": { hex: "#050c1d", sizes: { "S": 5498, "M": 5499, "L": 5500, "XL": 5501, "2XL": 5502 } },
      "Forest Green": { hex: "#1A3626", sizes: { "S": 18763, "M": 18764, "L": 18765, "XL": 18766, "2XL": 18767 } },
      "Sport Grey": { hex: "#ccccce", sizes: { "S": 5514, "M": 5515, "L": 5516, "XL": 5517, "2XL": 5518 } },
    },
  },
};
