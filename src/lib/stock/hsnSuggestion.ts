// HSN suggestion for Receive Stock (JRS docs/Stock/PURCHASE_RECEIVING_DISCOVERY.md §0.10.13).
//
// Source: the owner's business-approved HSN reference (2026-11-25), applied ONLY to the stock categories that clearly
// match it. The category names are the 23 in use on TEST (CATEGORY_TAG_NUMBER_REDESIGN.md §8.1/§9). A child
// category (e.g. "Ladies Ring" under RING) uses its parent's mapping.
//
// A suggestion only: the HSN stays editable, a typed HSN is never overwritten, nothing here sets a GST rate, and the
// server stores whatever HSN is sent. No configuration table (owner decision).
import type { Category } from "@/hooks/useCategory";

/** Finished precious jewellery (gold, silver, platinum ornaments). */
const HSN_PRECIOUS_JEWELLERY = "7113";
/** Silverware and pooja articles. */
const HSN_POOJA_ARTICLES = "7114";
/** Gold bullion, bars and coins. */
const HSN_GOLD_BULLION_COINS = "7108";

const PRECIOUS_METALS = new Set(["GOLD", "SILVER", "PLATINUM", "DIAMOND"]); // "Diamond" = diamond-studded gold jewellery

/** Ornament categories: 7113 when the metal is precious. */
const ORNAMENTS = new Set([
    "RING", "EARRING", "EAR RING", "NOSE PIN", "PENDENT", "TORING", "BRACELET", "CHAIN", "PAYAL", "BANGLE",
    "KADA", "NECKLACE", "BABY KADA", "NAJARIYA", "MS PENDENT", "MS CHAIN", "NATH", "C.PENDENT",
]);

/**
 * Not mapped (left blank, reported in the doc): M SUTRA and M TIKA (abbreviations, not expanded by guesswork),
 * PENCH (meaning unclear: an ornament or a part/finding 7115), COIN in silver or other metal (the reference lists
 * only gold coins under 7108; silver is "bullion and bars" 7106), anything in metal "Others" (precious or imitation
 * 7117 can't be told apart), and any category not listed here.
 */
const norm = (s: string | null | undefined) => (s ?? "").trim().replace(/\s+/g, " ").toUpperCase();

const suggestForName = (category: string, metal: string): string => {
    const c = norm(category);
    const m = norm(metal);
    if (!PRECIOUS_METALS.has(m)) return "";
    if (ORNAMENTS.has(c)) return HSN_PRECIOUS_JEWELLERY;
    if (c === "MURTI" && m !== "DIAMOND") return HSN_POOJA_ARTICLES;
    if (c === "COIN" && m === "GOLD") return HSN_GOLD_BULLION_COINS;
    return "";
};

/** The suggested HSN for a category + metal, or "" when there is no clear match. */
export const suggestHsn = (categoryName: string, metal: string, categories: Category[]): string => {
    if (!categoryName) return "";
    const own = suggestForName(categoryName, metal);
    if (own) return own;
    // A child category falls back to its parent's mapping (e.g. "Ladies Ring" → RING).
    const cat = categories.find((c) => c.categoryName === categoryName);
    const parent = cat?.parentId != null ? categories.find((c) => c.id === cat.parentId) : undefined;
    return parent ? suggestForName(parent.categoryName, metal) : "";
};
