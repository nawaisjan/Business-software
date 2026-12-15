import type { BusinessType } from "@business-suite/types";

export interface BusinessPreset {
  /** Starting item categories — renameable, nothing depends on them. */
  categories: string[];
  /** Starting units of sale (the first is the usual one). */
  units: string[];
  /** A couple of typical lines, used only to preview a receipt during onboarding. */
  sampleLines: { name: string; unit: string; price: number }[];
}

/**
 * What each shop type starts with, so a new shop doesn't have to configure anything before
 * its first sale (plan §5.10, "business-type presets"). English names, editable later.
 */
export const BUSINESS_PRESETS: Record<BusinessType, BusinessPreset> = {
  general_store: {
    categories: ["Grocery", "Beverages", "Snacks", "Household", "Personal care"],
    units: ["Piece", "Packet", "Kg", "Gram", "Litre", "Dozen"],
    sampleLines: [
      { name: "Tapal Danedar 190g", unit: "Packet", price: 450 },
      { name: "Sugar", unit: "Kg", price: 160 },
    ],
  },
  pharmacy: {
    categories: ["Tablets", "Capsules", "Syrups", "Injections", "Creams & ointments", "Medical supplies"],
    units: ["Strip", "Box", "Bottle", "Tube", "Piece"],
    sampleLines: [
      { name: "Panadol 500mg", unit: "Strip", price: 35 },
      { name: "Cough syrup 120ml", unit: "Bottle", price: 220 },
    ],
  },
  garments: {
    categories: ["Men", "Women", "Kids", "Unstitched fabric", "Accessories"],
    units: ["Piece", "Suit", "Meter", "Yard"],
    sampleLines: [
      { name: "Lawn suit 3-piece", unit: "Suit", price: 4500 },
      { name: "Cotton shirt", unit: "Piece", price: 1800 },
    ],
  },
  electronics: {
    categories: ["Mobile phones", "Accessories", "Chargers & cables", "Audio", "Repairs"],
    units: ["Piece", "Box"],
    sampleLines: [
      { name: "Fast charger 25W", unit: "Piece", price: 1500 },
      { name: "Earphones", unit: "Piece", price: 900 },
    ],
  },
  wholesale: {
    categories: ["General goods"],
    units: ["Carton", "Box", "Bag", "Dozen", "Piece", "Kg"],
    sampleLines: [
      { name: "Cooking oil 5L", unit: "Carton", price: 9800 },
      { name: "Rice 25kg", unit: "Bag", price: 7200 },
    ],
  },
  other: {
    categories: [],
    units: ["Piece"],
    sampleLines: [{ name: "Item", unit: "Piece", price: 500 }],
  },
  // Older types (before presets): same as a general store.
  retail: { categories: [], units: ["Piece"], sampleLines: [{ name: "Item", unit: "Piece", price: 500 }] },
  service: { categories: [], units: ["Piece"], sampleLines: [{ name: "Service", unit: "Piece", price: 1000 }] },
};

/** Units most shops use, offered while picking one even if the shop's own list doesn't have them yet. */
export const COMMON_UNITS = [
  "Bag",
  "Bottle",
  "Box",
  "Bundle",
  "Can",
  "Carton",
  "Dozen",
  "Feet",
  "Gram",
  "Jar",
  "Kg",
  "Litre",
  "Meter",
  "Packet",
  "Pair",
  "Piece",
  "Roll",
  "Set",
  "Strip",
  "Suit",
  "Tube",
  "Yard",
];
