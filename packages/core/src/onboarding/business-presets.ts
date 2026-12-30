import type { BusinessType } from "@business-suite/types";

/**
 * Settings → Features: the switches a shop type can suggest (plans/research/shop-types.md). Each is a
 * yes/no column on the business; a later step adds its own name here and its row on the Features page.
 */
export const SHOP_FEATURES = ["trackBatches", "trackFormula"] as const;
export type ShopFeature = (typeof SHOP_FEATURES)[number];

export interface BusinessPreset {
  /** Starting item categories — renameable, nothing depends on them. */
  categories: string[];
  /** Starting units of sale (the first is the usual one). */
  units: string[];
  /** A couple of typical lines, used only to preview a receipt during onboarding. */
  sampleLines: { name: string; unit: string; price: number }[];
  /**
   * Tagged "Good for your shop" on Settings → Features. Not switched on at sign-up: a switch like batches
   * needs every till on a new enough app, which only turning it on there checks (plans/research/shop-types.md).
   */
  features: ShopFeature[];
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
    features: [],
  },
  pharmacy: {
    categories: ["Tablets", "Capsules", "Syrups", "Injections", "Creams & ointments", "Medical supplies"],
    units: ["Strip", "Box", "Bottle", "Tube", "Piece"],
    sampleLines: [
      { name: "Panadol 500mg", unit: "Strip", price: 35 },
      { name: "Cough syrup 120ml", unit: "Bottle", price: 220 },
    ],
    features: ["trackBatches", "trackFormula"],
  },
  garments: {
    categories: ["Men", "Women", "Kids", "Unstitched fabric", "Accessories"],
    units: ["Piece", "Suit", "Meter", "Gaz", "Yard"],
    sampleLines: [
      { name: "Lawn suit 3-piece", unit: "Suit", price: 4500 },
      { name: "Cotton shirt", unit: "Piece", price: 1800 },
    ],
    features: [],
  },
  electronics: {
    categories: ["TV & LED", "Fridges & ACs", "Washing machines", "Kitchen appliances", "Fans & coolers", "Accessories"],
    units: ["Piece", "Set", "Box"],
    sampleLines: [
      { name: "LED TV 43 inch", unit: "Piece", price: 85000 },
      { name: "Pedestal fan", unit: "Piece", price: 14500 },
    ],
    features: [],
  },
  mobile_shop: {
    categories: ["Mobile phones", "Used phones", "Chargers & cables", "Handsfree & audio", "Covers & protectors", "Repairs"],
    units: ["Piece", "Box"],
    sampleLines: [
      { name: "Fast charger 25W", unit: "Piece", price: 1500 },
      { name: "Screen protector", unit: "Piece", price: 300 },
    ],
    features: [],
  },
  hardware: {
    categories: ["Sanitary", "Paint", "Electrical", "Pipes & fittings", "Tools", "Locks & handles"],
    units: ["Piece", "Feet", "Meter", "Roll", "Box", "Litre", "Gallon", "Kg", "Set"],
    sampleLines: [
      { name: "PVC pipe 1 inch", unit: "Feet", price: 60 },
      { name: "Wall paint 1 gallon", unit: "Gallon", price: 3200 },
    ],
    features: [],
  },
  building_materials: {
    categories: ["Cement", "Steel (sarya)", "Bricks & blocks", "Sand & crush", "Tiles"],
    units: ["Bag", "Kg", "Ton", "Piece", "Feet", "Truck"],
    sampleLines: [
      { name: "Cement 50kg", unit: "Bag", price: 1450 },
      { name: "Steel bar 12mm", unit: "Kg", price: 260 },
    ],
    features: [],
  },
  auto_parts: {
    categories: ["Bike parts", "Car parts", "Oils & lubricants", "Tyres & tubes", "Batteries", "Accessories"],
    units: ["Piece", "Set", "Pair", "Litre", "Box"],
    sampleLines: [
      { name: "Engine oil 1L", unit: "Litre", price: 1350 },
      { name: "Brake shoe (bike)", unit: "Set", price: 650 },
    ],
    features: [],
  },
  shoes: {
    categories: ["Men", "Women", "Kids", "Sports", "Bags", "Accessories"],
    units: ["Pair", "Piece"],
    sampleLines: [
      { name: "Men's chappal", unit: "Pair", price: 2200 },
      { name: "School shoes", unit: "Pair", price: 2800 },
    ],
    features: [],
  },
  cosmetics: {
    categories: ["Makeup", "Skin care", "Hair care", "Perfumes", "Jewellery", "General items"],
    units: ["Piece", "Box", "Bottle", "Tube", "Dozen"],
    sampleLines: [
      { name: "Face wash 100ml", unit: "Tube", price: 650 },
      { name: "Lipstick", unit: "Piece", price: 900 },
    ],
    features: ["trackBatches"],
  },
  agri: {
    categories: ["Seeds", "Fertilizer", "Sprays (pesticides)", "Animal feed", "Tools"],
    units: ["Bag", "Kg", "Maund", "Bottle", "Litre", "Packet", "Piece"],
    sampleLines: [
      { name: "Urea 50kg", unit: "Bag", price: 4500 },
      { name: "Wheat seed 50kg", unit: "Bag", price: 9500 },
    ],
    features: ["trackBatches"],
  },
  bakery: {
    categories: ["Bread & rusk", "Cakes", "Sweets (mithai)", "Biscuits", "Snacks", "Drinks"],
    units: ["Piece", "Kg", "Packet", "Box", "Dozen"],
    sampleLines: [
      { name: "Bread large", unit: "Piece", price: 220 },
      { name: "Mixed mithai", unit: "Kg", price: 1600 },
    ],
    features: ["trackBatches"],
  },
  stationery: {
    categories: ["Books", "Notebooks & registers", "Pens & pencils", "School items", "Office items", "Printing & photocopy"],
    units: ["Piece", "Packet", "Dozen", "Box", "Ream"],
    sampleLines: [
      { name: "Register 200 pages", unit: "Piece", price: 350 },
      { name: "Ball pen (box)", unit: "Box", price: 400 },
    ],
    features: [],
  },
  wholesale: {
    categories: ["General goods"],
    units: ["Carton", "Box", "Bag", "Dozen", "Piece", "Kg", "Maund"],
    sampleLines: [
      { name: "Cooking oil 5L", unit: "Carton", price: 9800 },
      { name: "Rice 25kg", unit: "Bag", price: 7200 },
    ],
    features: [],
  },
  other: {
    categories: [],
    units: ["Piece"],
    sampleLines: [{ name: "Item", unit: "Piece", price: 500 }],
    features: [],
  },
  // Older types (before presets): same as a general store.
  retail: { categories: [], units: ["Piece"], sampleLines: [{ name: "Item", unit: "Piece", price: 500 }], features: [] },
  service: { categories: [], units: ["Piece"], sampleLines: [{ name: "Service", unit: "Piece", price: 1000 }], features: [] },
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
  "Gallon",
  "Gram",
  "Jar",
  "Kg",
  "Litre",
  "Meter",
  "Packet",
  "Pair",
  "Piece",
  "Ream",
  "Roll",
  "Set",
  "Strip",
  "Suit",
  "Ton",
  "Truck",
  "Tube",
  "Yard",
];
