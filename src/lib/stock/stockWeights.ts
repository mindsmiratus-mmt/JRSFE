// Stock → New weight and purity rules (StockEntryForm.tsx: caratToGram, the net/pure effects, the purity maps and the
// Current Rate purity override) plus the owner purchase-amount rules, as one pure module.
// Used ONLY by Receive Stock (docs/Stock/PURCHASE_RECEIVING_DISCOVERY.md §0.2). StockEntryForm, BatchForm and SaleForm
// keep their inline copies. The server recomputes everything on save (JRS StockWeightCalculator /
// PurchaseAmountCalculator); this module only shows the same numbers live. Parity cases: JRS
// tests/JewelleryRetailShop.Tests/StockWeightCalculatorTests.cs.

export const GOLD_PURITY_MAP: Record<string, number> = { "24K": 99.9, "22K": 91.67, "18K": 75, "14K": 58.33 };
export const SILVER_PURITY_MAP: Record<string, number> = { "925": 92.5, "999": 99.9 };
export const PLATINUM_PURITY = 99.9;
export const PLATINUM_KT = "999";

const round3 = (x: number) => Number(x.toFixed(3));

/** Diamond weight in grams: carat × 0.2, 3 decimals; blank or 0 → 0. */
export const caratToGram = (carat: number): number => {
    if (!carat) return 0;
    return round3(carat * 0.2);
};

/** max(0, gross − stone − diamondWeight), 3 decimals. */
export const calcNetWeight = (gross: number, stone: number, diamondWeight: number): number =>
    round3(Math.max(0, (gross || 0) - (stone || 0) - (diamondWeight || 0)));

/** Metal Diamond: the diamond weight. Otherwise (purity% × net) / 100, 3 decimals. */
export const calcPureWeight = (metal: string, purityPercent: number, netWeight: number, diamondWeight: number): number =>
    metal === "Diamond" ? diamondWeight : round3(((purityPercent || 0) * (netWeight || 0)) / 100);

/**
 * Purity % as Stock → New ends up with it. Gold / Diamond: the Current Rate row's purity for the KT when the row exists,
 * else the gold map. Silver: the silver map. Platinum: 99.9. Others: 0. null = unknown (the server rejects the line).
 */
export const purityPercentFor = (metal: string, kt: string, currentRatePurity: string | null | undefined): number | null => {
    const k = (kt || "").trim();
    if (metal === "Gold" || metal === "Diamond") {
        if (currentRatePurity != null) return Number(currentRatePurity.trim()) || 0;
        if (k in GOLD_PURITY_MAP) return GOLD_PURITY_MAP[k];
        return metal === "Diamond" ? 0 : null;
    }
    if (metal === "Silver") return k in SILVER_PURITY_MAP ? SILVER_PURITY_MAP[k] : null;
    if (metal === "Platinum") return PLATINUM_PURITY;
    return 0;
};

/** Stock → New's blur rounding of a typed weight or carat: Number(x.toFixed(3)); blank → 0. */
export const roundWeightInput = (raw: string | number): number => {
    const n = raw === "" ? 0 : Number(raw);
    return Number.isFinite(n) && n !== 0 ? Number(n.toFixed(3)) : 0;
};

// ── Purchase amount (§0.8a) ─────────────────────────────────────────────────
// Exact decimal arithmetic (BigInt, 9 decimal places), so the preview equals the server's C# decimal result:
// weights carry 3 decimals and rates 2, so every product and the % division stay exact; only the line total is
// rounded, half away from zero, to 2 decimals.

const SCALE = 1_000_000_000n;

/** A finite number with at most `dp` decimals as a scaled BigInt. */
const toBig = (x: number, dp: number): bigint => {
    const s = (Number.isFinite(x) ? x : 0).toFixed(dp);
    const neg = s.startsWith("-");
    const [i, f = ""] = (neg ? s.slice(1) : s).split(".");
    const v = BigInt(i) * SCALE + BigInt((f + "000000000").slice(0, 9));
    return neg ? -v : v;
};
const mul = (a: bigint, b: bigint) => (a * b) / SCALE; // exact while the combined decimals stay ≤ 9
const toNum = (v: bigint) => Number(v) / 1e9;
/** Half away from zero at 2 decimals (C# MidpointRounding.AwayFromZero). */
const roundBig2 = (v: bigint): number => {
    const unit = 10_000_000n;
    const a = v < 0n ? -v : v;
    let q = a / unit;
    if ((a % unit) * 2n >= unit) q += 1n;
    return Number(v < 0n ? -q : q) / 100;
};

export const normalizeUnit = (unit?: string | null): "CT" | "gm" | null => {
    const u = (unit || "").trim().toLowerCase();
    if (u === "ct") return "CT";
    if (u === "gm") return "gm";
    return null;
};

export interface PurchaseAmountInput {
    netWeight: number;
    diamondCarat: number;
    diamondWeight: number;
    metalRate?: number | null;
    makingCharge?: number | null;
    makingChargeType?: string | null;
    diamondRate?: number | null;
    /** Unit of the diamond purity's Current Rate row; null when there is no row. */
    diamondRateUnit?: string | null;
    stonePrice?: number | null;
}

export interface PurchaseAmountResult {
    metal: number;
    making: number;
    diamond: number;
    stone: number;
    total: number;
    unit: "CT" | "gm" | null;
    error: string | null;
}

export const calcPurchaseAmount = (i: PurchaseAmountInput): PurchaseAmountResult => {
    // Rates and prices are entered with at most 2 decimals (their decimal(18,2) columns); weights have 3.
    const rate = toBig(i.metalRate || 0, 2);
    const makingValue = toBig(i.makingCharge || 0, 2);
    const diamondRate = toBig(i.diamondRate || 0, 2);
    const stone = toBig(i.stonePrice || 0, 2);
    const empty = { metal: 0, making: 0, diamond: 0, stone: 0, total: 0, unit: null };

    if (rate < 0n || makingValue < 0n || diamondRate < 0n || stone < 0n)
        return { ...empty, error: "Rates, making and stone price cannot be negative." };

    const metal = mul(toBig(i.netWeight || 0, 3), rate);

    let making = 0n;
    if (makingValue !== 0n) {
        const t = (i.makingChargeType || "").trim();
        if (t === "%") making = mul(makingValue, metal) / 100n;
        else if (t.toLowerCase() === "fixed") making = makingValue; // the whole line, never × quantity
        else return { ...empty, error: "Choose the making charge type (% or Fixed)." };
    }

    let diamond = 0n;
    const unit = normalizeUnit(i.diamondRateUnit);
    if (diamondRate !== 0n) {
        if (!unit)
            return {
                ...empty,
                error: i.diamondRateUnit
                    ? `Diamond rate unit '${i.diamondRateUnit}' is not supported (only CT or gm).`
                    : "The diamond purity has no Current Rate, so its rate unit is unknown.",
            };
        diamond = mul(unit === "CT" ? toBig(i.diamondCarat || 0, 3) : toBig(i.diamondWeight || 0, 3), diamondRate);
    }

    return {
        metal: toNum(metal), making: toNum(making), diamond: toNum(diamond), stone: toNum(stone),
        total: roundBig2(metal + making + diamond + stone),
        unit: diamondRate !== 0n ? unit : null,
        error: null,
    };
};

/** Half away from zero at 2 decimals for a typed amount (e.g. tax), as the server stores it. */
export const roundMoney = (x: number): number => roundBig2(toBig(x, 9));