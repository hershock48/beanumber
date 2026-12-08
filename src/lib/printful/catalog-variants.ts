/**
 * Printful catalog variant ids, generated 2026-09-14 (long sleeve
 * regenerated 2026-12-03 for the Gildan 2400; Light Pink, Light Blue
 * and Sand added to the hoodie, crewneck and long sleeve 2026-12-08) from the public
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
      "Light Pink": { hex: "#f3d4e3", sizes: { "S": 10849, "M": 10850, "L": 10851, "XL": 10852, "2XL": 10853 } },
      "Light Blue": { hex: "#a1c5e1", sizes: { "S": 10841, "M": 10842, "L": 10843, "XL": 10844, "2XL": 10845 } },
      "Sand": { hex: "#e7d3b3", sizes: { "S": 12997, "M": 12998, "L": 12999, "XL": 13000, "2XL": 13001 } },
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
      "Light Pink": { hex: "#f7b4ce", sizes: { "S": 3512, "M": 3513, "L": 3514, "XL": 3515, "2XL": 3516 } },
      "Light Blue": { hex: "#9dbfe2", sizes: { "S": 3504, "M": 3505, "L": 3506, "XL": 3507, "2XL": 3508 } },
      "Sand": { hex: "#d1bfa4", sizes: { "S": 3584, "M": 3585, "L": 3586, "XL": 3587, "2XL": 3588 } },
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
      "Light Pink": { hex: "#f3d4e3", sizes: { "S": 7868, "M": 7869, "L": 7870, "XL": 7871, "2XL": 7872 } },
      "Light Blue": { hex: "#a1c5e1", sizes: { "S": 7860, "M": 7861, "L": 7862, "XL": 7863, "2XL": 7864 } },
      "Sand": { hex: "#e7d3b3", sizes: { "S": 16876, "M": 16877, "L": 16878, "XL": 16879, "2XL": 16880 } },
    },
  },
  // Kids pieces and gifts (added 2026-12-04, same public catalog API).
  // Keyed by Printful color and Printful size; products.ts renames the
  // sizes for the shop ("Youth XS", "One size").
  youthHoodie: {
    productId: 689,
    model: "18500B",
    colors: {
      "Black": { hex: "#0b0b0b", sizes: { "XS": 17261, "S": 17260, "M": 17262, "L": 17263, "XL": 17264 } },
      "Navy": { hex: "#050c1d", sizes: { "XS": 17266, "S": 17265, "M": 17267, "L": 17268, "XL": 17269 } },
      "Sport Grey": { hex: "#F4F7F7", sizes: { "XS": 17281, "S": 17280, "M": 17282, "L": 17283, "XL": 17284 } },
      "Light Pink": { hex: "#FFD6DC", sizes: { "XS": 17290, "S": 17292, "M": 17291, "L": 17293, "XL": 17294 } },
      "Carolina Blue": { hex: "#9ABEF5", sizes: { "XS": 22312, "S": 22314, "M": 22316, "L": 22318, "XL": 22320 } },
    },
  },
  youthCrewneck: {
    productId: 677,
    model: "18000B",
    colors: {
      "Black": { hex: "#0b0b0b", sizes: { "XS": 16787, "S": 16788, "M": 16789, "L": 16790, "XL": 16791 } },
      "Navy": { hex: "#050c1d", sizes: { "XS": 16814, "S": 16815, "M": 16816, "L": 16817, "XL": 16818 } },
      "Sport Grey": { hex: "#cacacd", sizes: { "XS": 16829, "S": 16830, "M": 16831, "L": 16832, "XL": 16833 } },
    },
  },
  toddlerTee: {
    productId: 306,
    model: "3001T",
    colors: {
      "Black": { hex: "#060606", sizes: { "2T": 9422, "3T": 9423, "4T": 9424, "5T": 9425 } },
      "Pink": { hex: "#ffcfd9", sizes: { "2T": 10304, "3T": 10305, "4T": 10306, "5T": 10307 } },
      "Heather Columbia Blue": { hex: "#6495ff", sizes: { "2T": 10300, "3T": 10301, "4T": 10302, "5T": 10303 } },
      "White": { hex: "#FFFFFF", sizes: { "2T": 9418, "3T": 9419, "4T": 9420, "5T": 9421 } },
    },
  },
  babyBodysuit: {
    productId: 308,
    model: "100B",
    colors: {
      "Black": { hex: "#111111", sizes: { "3-6m": 9446, "6-12m": 9447, "12-18m": 9448 } },
      "Pink": { hex: "#ffd6df", sizes: { "3-6m": 9442, "6-12m": 9443, "12-18m": 9444 } },
      "Heather Columbia Blue": { hex: "#6495ff", sizes: { "3-6m": 9454, "6-12m": 9455, "12-18m": 9456 } },
      "White": { hex: "#ffffff", sizes: { "3-6m": 9438, "6-12m": 9439, "12-18m": 9440 } },
    },
  },
  tote: {
    productId: 367,
    model: "EC8000",
    colors: {
      "Black": { hex: "#101010", sizes: { "One size": 10457 } },
      "Oyster": { hex: "#edcea5", sizes: { "One size": 10458 } },
    },
  },
  mug: {
    productId: 19,
    model: "White Glossy Mug",
    colors: {
      "White": { hex: "#ffffff", sizes: { "11 oz": 1320 } },
    },
  },
  ornament: {
    productId: 901,
    model: "Metal Christmas Ornament",
    colors: {
      "White aluminum": { hex: "#ffffff", sizes: { "Round": 23136 } },
    },
  },
  sticker: {
    productId: 358,
    model: "Kiss-Cut Stickers",
    colors: {
      "White": { hex: "#ffffff", sizes: { "3″×3″": 10163 } },
    },
  },
};
