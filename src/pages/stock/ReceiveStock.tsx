// Stock → Receive Stock: a supplier purchase receipt (docs/Stock/PURCHASE_RECEIVING_DISCOVERY.md §0.4).
// One header, one reusable item-entry panel, an item list, a summary/reconciliation and one save call.
// Stock → New/Edit and Excel import are not touched; the weight rules come from src/lib/stock/stockWeights.ts and the
// server recomputes every derived value on save.
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { isAxiosError } from "axios";
import { Copy, Loader2, PackagePlus, Pencil, Printer, Save, Trash2, Undo2 } from "lucide-react";
import { VendorQuickAddDialog } from "@/components/forms/QuickAdd/VendorQuickAddDialog";
import { CategoryQuickAddDialog } from "@/components/forms/QuickAdd/CategoryQuickAddDialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SearchableSelect } from "@/components/ui/SearchableSelect";
import { DateInput } from "@/components/ui/DatePicker";
import { PageHeader } from "@/components/ui/PageHeader";
import { toast } from "@/components/ui/toast";
import { useAuth } from "@/contexts/AuthContext";
import { useAllVendors } from "@/hooks/useVendor";
import { useShops, useShopLookup } from "@/hooks/useShop";
import { useAllLookUp, useAllBrand, useAllSockItems, useCategoryItemNames } from "@/hooks/useLookup";
import { useAllCategory, getStockCategoryOptions } from "@/hooks/useCategory";
import { useCurrentRates, useCurrentRatePurities, type CurrentRate } from "@/hooks/useCurruntrate";
import {
    useCreatePurchaseReceipt,
    usePurchaseReceiptInvoiceCheck,
    printTags,
    type CreatePurchaseReceiptRequest,
    type PurchaseReceiptLineError,
    type PurchaseReceiptLineRequest,
    type PurchaseReceiptSaveResult,
} from "@/hooks/usePurchaseReceipt";
import {
    calcNetWeight,
    calcPureWeight,
    calcPurchaseAmount,
    caratToGram,
    roundMoney,
    roundWeightInput,
    purityPercentFor,
    PLATINUM_KT,
    type PurchaseAmountResult,
} from "@/lib/stock/stockWeights";
import { suggestHsn } from "@/lib/stock/hsnSuggestion";

// ── Types ────────────────────────────────────────────────────────────────────

interface LineDraft {
    uid: string;
    category: string;
    itemName: string;
    metal: string;
    caratOrKT: string;
    huid: string;
    grossWeight: string;
    stoneWeight: string;
    diamondCarat: string;
    dPurityId: string;
    clarity: string;
    color: string;
    cut: string;
    shape: string;
    stoneName: string;
    stonePrice: string;
    purchaseGoldRate: string;
    purchaseMakingCharge: string;
    purchaseMakingChargeType: string;
    purchaseDiamondRate: string;
    purchaseStonePrice: string;
    pricingModel: string;
    salePrice: string;
    saleMakingCharge: string;
    saleMakingChargeType: string;
    saleDiscountOnMaking: string;
    saleDiscountType: string;
    brand: string;
    hsnCode: string;
    remarks: string;
    showOnWebsite: boolean;
    isBulkItem: boolean;
    quantity: string;
    // UI only: which optional sections are open.
    showDiamond: boolean;
    showStone: boolean;
    /** UI only: the HSN last filled in automatically. While hsnCode still equals it (or is empty) it may be refreshed;
     *  once the operator types a different value it is never overwritten. Optional so older browser drafts still load. */
    hsnSuggested?: string;
}

interface HeaderDraft {
    vendorId: number | null;
    shopId: number | null;
    supplierInvoiceNo: string;
    supplierInvoiceDate: string | null;
    /** Day the goods were received (yyyy-MM-dd). null = today: a restored draft never back-dates a receipt by itself. */
    receivedDate: string | null;
    /** Tax as printed on the supplier invoice (entered; no purchase tax rule exists). Everything else is calculated. */
    invoiceTaxAmount: string;
    remarks: string;
}

interface Draft {
    header: HeaderDraft;
    lines: LineDraft[];
    clientRequestId: string;
}

interface Computed {
    /** Stone weight as saved (0 when no stone is chosen). */
    stone: number;
    diamondWeight: number;
    net: number;
    pure: number;
    purity: number | null;
    amount: PurchaseAmountResult;
    errors: string[];
}

const CLARITY = ["IF", "VVS1", "VVS2", "VS1", "VS2", "SI1", "SI2", "I1", "I2"];
const COLORS = ["D", "E", "F", "G"];
const CUTS = ["EXCELLENT", "VERY_GOOD", "GOOD"];
const SHAPES = ["ROUND", "OVAL", "PEAR", "MARQUISE"];

const uid = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`);
const num = (s: string | number | null | undefined) => {
    const n = Number(s);
    return Number.isFinite(n) ? n : 0;
};
const optNum = (s: string) => (s.trim() === "" ? null : num(s));
const isMrp = (m: string) => m.trim().toUpperCase() === "MRP";
// Never render "NaN": a non-finite value shows as a dash.
const fmt3 = (n: number) => (Number.isFinite(n) ? n.toFixed(3) : "–");
const money = (n: number) =>
    Number.isFinite(n) ? `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : "–";
/** A picker value as a positive id, or null (a free-text pick such as "abc" must not become NaN). */
const toId = (v: string | number | undefined) => {
    const n = Number(v);
    return Number.isInteger(n) && n > 0 ? n : null;
};
const decimalInput = (value: string, decimals: number) => {
    const cleaned = value.replace(/[^0-9.]/g, "");
    const [int, ...rest] = cleaned.split(".");
    if (rest.length === 0) return int.slice(0, 10);
    return `${int.slice(0, 10)}.${rest.join("").slice(0, decimals)}`;
};

const emptyLine = (): LineDraft => ({
    uid: uid(),
    category: "", itemName: "", metal: "Gold", caratOrKT: "", huid: "",
    grossWeight: "", stoneWeight: "", diamondCarat: "",
    dPurityId: "", clarity: "", color: "", cut: "", shape: "",
    stoneName: "", stonePrice: "",
    purchaseGoldRate: "", purchaseMakingCharge: "", purchaseMakingChargeType: "",
    purchaseDiamondRate: "", purchaseStonePrice: "",
    pricingModel: "", salePrice: "",
    saleMakingCharge: "", saleMakingChargeType: "", saleDiscountOnMaking: "", saleDiscountType: "",
    brand: "", hsnCode: "", remarks: "",
    // Receive Stock default is OFF (owner, 2026-11-25): the operator switches it on per item. Stock → New keeps its own default.
    showOnWebsite: false,
    isBulkItem: false, quantity: "1",
    showDiamond: false, showStone: false,
});

const emptyHeader = (vendorId: number | null = null, shopId: number | null = null): HeaderDraft => ({
    vendorId, shopId,
    supplierInvoiceNo: "", supplierInvoiceDate: null, receivedDate: null,
    invoiceTaxAmount: "",
    remarks: "",
});

/** Add & Copy: keep what similar pieces share (incl. HSN and Show on website), clear what is per piece (§0.4.3). */
const copyForNext = (l: LineDraft): LineDraft => ({
    ...l,
    uid: uid(),
    grossWeight: "", stoneWeight: "", diamondCarat: "", huid: "", remarks: "", salePrice: "",
    quantity: l.isBulkItem ? "" : "1",
});

const readDraft = (key: string): Draft | null => {
    try {
        const raw = localStorage.getItem(key);
        if (!raw) return null;
        const d = JSON.parse(raw) as Draft;
        return d?.lines?.length || d?.header?.supplierInvoiceNo ? d : null;
    } catch {
        localStorage.removeItem(key);
        return null;
    }
};

const rateFor = (rates: Map<string, CurrentRate>, id: string) => rates.get(id.trim().toLowerCase()) ?? null;

/** Live values and client-side checks; the server repeats all of them on save. */
const computeLine = (l: LineDraft, rates: Map<string, CurrentRate>): Computed => {
    const errors: string[] = [];
    const others = l.metal === "Others";
    const kt = others ? "" : l.metal === "Platinum" ? PLATINUM_KT : l.caratOrKT;
    // Typed weights are taken as Stock → New takes them on leaving the field: Number(x.toFixed(3)).
    const gross = roundWeightInput(l.grossWeight);
    const stone = l.stoneName ? roundWeightInput(l.stoneWeight) : 0;
    const carat = others ? 0 : roundWeightInput(l.diamondCarat);
    const diamondWeight = caratToGram(carat);
    const ktRow = kt ? rateFor(rates, kt) : null;
    const purity = others ? 0 : purityPercentFor(l.metal, kt, ktRow?.purity ?? null);
    const net = calcNetWeight(gross, stone, diamondWeight);
    const pure = calcPureWeight(l.metal, purity ?? 0, net, diamondWeight);
    const dRow = l.dPurityId ? rateFor(rates, l.dPurityId) : null;
    const amount = calcPurchaseAmount({
        netWeight: net,
        diamondCarat: carat,
        diamondWeight,
        metalRate: num(l.purchaseGoldRate),
        makingCharge: num(l.purchaseMakingCharge),
        makingChargeType: l.purchaseMakingChargeType,
        diamondRate: l.dPurityId ? num(l.purchaseDiamondRate) : 0,
        diamondRateUnit: dRow?.unit ?? null,
        stonePrice: l.stoneName ? num(l.purchaseStonePrice) : 0,
    });

    if (!l.category) errors.push("Category");
    if (!l.itemName.trim()) errors.push("Item name");
    if (!l.metal) errors.push("Metal");
    if (!others && l.metal && !kt) errors.push("Purity (KT)");
    if (!others && kt && purity == null) errors.push(`No purity % known for ${l.metal} ${kt}`);
    if (gross < 0 || stone < 0 || carat < 0) errors.push("Weights cannot be negative");
    // Stock → New rules: gross at least 0.001 (MRP excepted), stone weight not above gross.
    if (!isMrp(l.pricingModel) && gross < 0.001) errors.push("Gross weight");
    if (stone > gross) errors.push("Stone weight cannot be more than gross");
    // Without a stone the weight counts as 0 (and is saved as 0): tell the operator instead of dropping it.
    if (!l.stoneName && roundWeightInput(l.stoneWeight) > 0) errors.push("Pick the stone for the stone weight");
    if ((carat > 0 || l.metal === "Diamond") && !l.dPurityId) errors.push("Diamond purity");
    if (isMrp(l.pricingModel)) {
        if (l.isBulkItem) errors.push("An MRP item cannot be bulk");
        if (num(l.salePrice) <= 0) errors.push("MRP");
    }
    if (l.isBulkItem && num(l.quantity) < 1) errors.push("Bulk quantity");
    if (amount.error) errors.push(amount.error);
    return { stone, diamondWeight, net, pure, purity, amount, errors };
};

const toRequestLine = (l: LineDraft): PurchaseReceiptLineRequest => ({
    category: l.category,
    itemName: l.itemName.trim(),
    metal: l.metal,
    caratOrKT: l.metal === "Others" ? "" : l.caratOrKT,
    huid: l.isBulkItem ? undefined : l.huid.trim() || undefined, // a bulk batch has no HUID
    grossWeight: roundWeightInput(l.grossWeight),
    stoneWeight: l.stoneName ? roundWeightInput(l.stoneWeight) : 0,
    diamondCarat: l.metal === "Others" ? 0 : roundWeightInput(l.diamondCarat),
    dPurityId: l.dPurityId || undefined,
    clarity: l.clarity || undefined,
    color: l.color || undefined,
    cut: l.cut || undefined,
    shape: l.shape || undefined,
    stoneName: l.stoneName || undefined,
    stonePrice: l.stoneName ? num(l.stonePrice) : 0,
    purchaseGoldRate: num(l.purchaseGoldRate),
    purchaseMakingCharge: num(l.purchaseMakingCharge),
    purchaseMakingChargeType: l.purchaseMakingChargeType || undefined,
    purchaseDiamondRate: l.dPurityId ? num(l.purchaseDiamondRate) : 0,
    purchaseStonePrice: l.stoneName ? num(l.purchaseStonePrice) : 0,
    pricingModel: l.pricingModel || undefined,
    salePrice: isMrp(l.pricingModel) ? num(l.salePrice) : undefined,
    saleMakingCharge: optNum(l.saleMakingCharge),
    saleMakingChargeType: l.saleMakingChargeType || null,
    saleDiscountOnMaking: optNum(l.saleDiscountOnMaking),
    saleDiscountType: l.saleDiscountType || null,
    brand: l.brand || undefined,
    hsnCode: l.hsnCode.trim() || undefined,
    remarks: l.remarks.trim() || undefined,
    // Always sent as an explicit boolean: the API default (true) applies only when the field is missing.
    showOnWebsite: l.showOnWebsite === true,
    isBulkItem: l.isBulkItem,
    quantity: l.isBulkItem ? num(l.quantity) : 1,
});

// ── Small field helpers ──────────────────────────────────────────────────────

const Field = ({ label, children, hint, className }: {
    label: React.ReactNode; children: React.ReactNode; hint?: React.ReactNode; className?: string;
}) => (
    <div className={`space-y-1 ${className ?? ""}`}>
        <Label className="text-xs text-muted-foreground whitespace-nowrap">{label}</Label>
        {children}
        {hint}
    </div>
);

const ReadOnly = ({ value }: { value: string }) => (
    <div className="h-10 px-3 flex items-center rounded-md border bg-gray-50 text-sm font-medium">{value}</div>
);

/** Weight / carat input exactly like Stock → New: free typing, rounded with Number(x.toFixed(3)) when the field is left. */
const WeightInput = ({ value, onChange, inputRef }: {
    value: string; onChange: (v: string) => void; inputRef?: React.Ref<HTMLInputElement>;
}) => (
    <Input
        ref={inputRef}
        type="number"
        step="0.001"
        min={0}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onBlur={(e) => {
            const v = roundWeightInput(e.target.value);
            onChange(v === 0 ? "" : String(v));
        }}
    />
);

const SimpleSelect = ({ value, onChange, options, placeholder }: {
    value: string; onChange: (v: string) => void; options: string[]; placeholder: string;
}) => (
    <Select value={value || undefined} onValueChange={onChange}>
        <SelectTrigger><SelectValue placeholder={placeholder} /></SelectTrigger>
        <SelectContent>
            {options.map((o) => <SelectItem key={o} value={o}>{o}</SelectItem>)}
        </SelectContent>
    </Select>
);

const Section = ({ title, open, onToggle, children }: { title: string; open: boolean; onToggle: () => void; children: React.ReactNode }) => (
    <div className="border rounded-md">
        <button type="button" onClick={onToggle} className="w-full text-left px-3 py-2 text-sm font-medium text-gray-700 flex justify-between">
            <span>{open ? "▾" : "▸"} {title}</span>
        </button>
        {open && <div className="px-3 pb-3">{children}</div>}
    </div>
);

// ── Page ─────────────────────────────────────────────────────────────────────

export const ReceiveStock = () => {
    const navigate = useNavigate();
    const { user } = useAuth();
    const draftKey = `jrs.receiveStock.draft.${user?.username ?? "anon"}`;

    const { data: vendorsResponse = [] } = useAllVendors();
    const vendors = (Array.isArray(vendorsResponse) ? vendorsResponse : []).filter((v) => v.isActive !== false);
    const { data: shopsResponse } = useShops({ pageSize: 1000 });
    const shops = shopsResponse?.data || [];
    const { data: lookupData } = useAllLookUp();
    const { data: shopLookup } = useShopLookup();
    const { data: categories = [] } = useAllCategory();
    const { data: brands = [] } = useAllBrand();
    const { data: stockItems = [] } = useAllSockItems();
    const { data: purities } = useCurrentRatePurities();
    const { data: allRates = [] } = useCurrentRates();
    const rates = useMemo(() => {
        const m = new Map<string, CurrentRate>();
        for (const r of allRates) if (r?.id) m.set(String(r.id).trim().toLowerCase(), r);
        return m;
    }, [allRates]);

    const metalTypes: string[] = lookupData?.metalTypes ?? ["Gold", "Silver", "Platinum", "Diamond", "Others"];
    const makingTypes: string[] = shopLookup?.makingChargeTypes ?? lookupData?.makingChargeTypes ?? ["%", "Fixed"];
    const discountTypes: string[] = shopLookup?.discountTypes ?? lookupData?.discountTypes ?? ["%", "Fixed"];
    const pricingModels: string[] = lookupData?.pricingModel ?? shopLookup?.pricingModel ?? [];
    const stoneTypes: string[] = shopLookup?.stoneTypes ?? lookupData?.stoneTypes ?? [];
    const silverPurities: string[] = shopLookup?.silverPurity ?? lookupData?.silverPurity ?? ["925", "999"];
    const goldPurities: string[] = purities?.goldPurity ?? [];
    const diamondPurities: string[] = purities?.diamondPurity ?? [];
    // Leaf, active categories that have a code: tag numbering by category needs the code, and the server refuses a
    // category without one. Leaves are found on the full list, so a parent never turns into a "leaf" here.
    const { categoryOptions, categoriesWithoutCode } = useMemo(() => {
        const all = getStockCategoryOptions(categories);
        const withCode = new Set(categories.filter((c) => c.code?.trim()).map((c) => c.categoryName));
        const options = all.filter((o) => withCode.has(o.value));
        return { categoryOptions: options, categoriesWithoutCode: all.length - options.length };
    }, [categories]);

    // ── State ───────────────────────────────────────────────────────────────
    // Draft: browser-local, per user, cleared on save (OD-11). Read once, before the first render.
    const [restoredDraft] = useState<Draft | null>(() => readDraft(draftKey));
    const [header, setHeader] = useState<HeaderDraft>(() => ({ ...emptyHeader(), ...restoredDraft?.header }));
    const [lines, setLines] = useState<LineDraft[]>(() => restoredDraft?.lines ?? []);
    const [clientRequestId, setClientRequestId] = useState<string>(() => restoredDraft?.clientRequestId || uid());
    const [panel, setPanel] = useState<LineDraft>(emptyLine());
    const [editingUid, setEditingUid] = useState<string | null>(null);
    const [openRates, setOpenRates] = useState(false);
    const [openSale, setOpenSale] = useState(false);
    const [openMore, setOpenMore] = useState(false);
    const [removed, setRemoved] = useState<{ line: LineDraft; index: number } | null>(null);
    const [reviewing, setReviewing] = useState(false);
    const [serverErrors, setServerErrors] = useState<PurchaseReceiptLineError[]>([]);
    const [saved, setSaved] = useState<PurchaseReceiptSaveResult | null>(null);
    const [printing, setPrinting] = useState(false);
    const [vendorDialogOpen, setVendorDialogOpen] = useState(false);
    const [categoryDialogOpen, setCategoryDialogOpen] = useState(false);
    const grossRef = useRef<HTMLInputElement>(null);

    const createMutation = useCreatePurchaseReceipt();
    const invoiceCheck = usePurchaseReceiptInvoiceCheck(header.vendorId, header.supplierInvoiceNo);

    useEffect(() => {
        if (restoredDraft) toast.success("Unsaved receipt draft restored");
    }, [restoredDraft]);

    useEffect(() => {
        if (saved) return;
        const t = setTimeout(() => {
            if (lines.length === 0 && !header.supplierInvoiceNo) localStorage.removeItem(draftKey);
            else localStorage.setItem(draftKey, JSON.stringify({ header, lines, clientRequestId } satisfies Draft));
        }, 400);
        return () => clearTimeout(t);
    }, [header, lines, clientRequestId, draftKey, saved]);

    // ── Panel field changes (with the Stock → New prefills) ─────────────────
    const setP = <K extends keyof LineDraft>(key: K, value: LineDraft[K]) => setPanel((p) => ({ ...p, [key]: value }));

    const prefillMetalRate = (p: LineDraft, kt: string): LineDraft => {
        const row = kt ? rateFor(rates, kt) : null;
        return { ...p, purchaseGoldRate: row ? String(row.rate ?? "") : "" };
    };

    /** Category-based HSN suggestion (src/lib/stock/hsnSuggestion.ts): applied only while the HSN is empty or still the
     *  automatic value, so a typed HSN is never overwritten. */
    const withHsn = (p: LineDraft): LineDraft => {
        const auto = p.hsnCode.trim() === "" || p.hsnCode === (p.hsnSuggested ?? "");
        if (!auto) return p;
        const s = suggestHsn(p.category, p.metal, categories);
        return { ...p, hsnCode: s, hsnSuggested: s };
    };

    const onCategoryChange = (category: string) => setPanel((p) => withHsn({ ...p, category }));

    const onMetalChange = (metal: string) => {
        setPanel((p) => withHsn((() => {
            let next: LineDraft = { ...p, metal };
            if (metal === "Others") {
                next = { ...next, caratOrKT: "", diamondCarat: "", dPurityId: "", purchaseDiamondRate: "", clarity: "", color: "", cut: "", shape: "",
                    stoneName: "", stoneWeight: "", stonePrice: "", purchaseStonePrice: "", purchaseGoldRate: "", showDiamond: false, showStone: false };
            } else if (metal === "Platinum") {
                next = prefillMetalRate({ ...next, caratOrKT: PLATINUM_KT }, PLATINUM_KT);
            } else if (metal === "Silver") {
                const kt = silverPurities.includes(p.caratOrKT) ? p.caratOrKT : "999";
                next = prefillMetalRate({ ...next, caratOrKT: kt }, kt);
            } else if (metal === "Gold" || metal === "Diamond") {
                const kt = goldPurities.includes(p.caratOrKT) ? p.caratOrKT : "";
                next = prefillMetalRate({ ...next, caratOrKT: kt }, kt);
                if (metal === "Diamond") next.showDiamond = true;
            }
            return next;
        })()));
    };

    const onKtChange = (kt: string) => setPanel((p) => prefillMetalRate({ ...p, caratOrKT: kt }, kt));

    const onDiamondPurityChange = (id: string) => setPanel((p) => {
        const row = rateFor(rates, id);
        return { ...p, dPurityId: id, purchaseDiamondRate: row ? String(row.rate ?? "") : "" };
    });

    /** Individual piece: quantity 1, HUID allowed. Bulk item: quantity shown, weights are batch totals, no HUID. */
    const setItemType = (bulk: boolean) => setPanel((x) => (x.isBulkItem === bulk ? x : {
        ...x,
        isBulkItem: bulk,
        quantity: bulk ? "" : "1",
        huid: bulk ? "" : x.huid,
        // MRP items cannot be bulk (MrpPricing.ValidateEntry); leave the pricing model for the operator to change.
    }));

    const toggleStone = () => setPanel((p) => p.showStone
        // Closing the stone section clears the stone (as the form does when the stone is cleared).
        ? { ...p, showStone: false, stoneName: "", stoneWeight: "", stonePrice: "", purchaseStonePrice: "" }
        : { ...p, showStone: true });

    const toggleDiamond = () => setPanel((p) => p.metal === "Diamond" ? p : p.showDiamond
        ? { ...p, showDiamond: false, diamondCarat: "", dPurityId: "", purchaseDiamondRate: "", clarity: "", color: "", cut: "", shape: "" }
        : { ...p, showDiamond: true });

    // Item names: those used in the chosen category (and its parent); every name until a category is chosen.
    const { data: categoryItemNames = [] } = useCategoryItemNames(panel.category);
    const itemOptions = useMemo(() => {
        const names: string[] = panel.category ? categoryItemNames : stockItems.filter(Boolean);
        return names.map((n) => ({ value: n, label: n }));
    }, [panel.category, categoryItemNames, stockItems]);

    const panelComputed = useMemo(() => computeLine(panel, rates), [panel, rates]);
    // A line whose category can no longer take new stock (e.g. it just became a parent through Add Category, or was
    // deactivated) is flagged before saving; the server rejects it too. Skipped until the category list has loaded.
    const selectableCategories = useMemo(() => new Set(categoryOptions.map((o) => o.value)), [categoryOptions]);
    const computed = useMemo(() => lines.map((l) => {
        const c = computeLine(l, rates);
        if (categories.length > 0 && l.category && !selectableCategories.has(l.category)) {
            return { ...c, errors: [...c.errors, `Category "${l.category}" can't take new stock; choose another`] };
        }
        return c;
    }), [lines, rates, categories.length, selectableCategories]);

    // ── Add / edit / copy / remove ──────────────────────────────────────────
    const addLine = (copy: boolean) => {
        if (num(panel.grossWeight) <= 0 && !isMrp(panel.pricingModel)) {
            toast.error("Enter the gross weight");
            grossRef.current?.focus();
            return;
        }
        if (panelComputed.errors.length > 0) {
            toast.error(`Fix the item: ${panelComputed.errors.join(", ")}`);
            return;
        }
        if (editingUid) {
            setLines((ls) => ls.map((l) => (l.uid === editingUid ? { ...panel, uid: editingUid } : l)));
            setEditingUid(null);
        } else {
            setLines((ls) => [...ls, panel]);
        }
        setServerErrors([]);
        // Add & Copy keeps the HSN (typed or suggested); plain Add starts a new item, so its HSN is suggested afresh.
        setPanel(copy ? copyForNext(panel) : withHsn({ ...emptyLine(), category: panel.category, metal: panel.metal, caratOrKT: panel.caratOrKT, purchaseGoldRate: panel.purchaseGoldRate }));
        setTimeout(() => grossRef.current?.focus(), 0);
    };

    const onPanelKeyDown = (e: React.KeyboardEvent) => {
        if (e.key !== "Enter") return;
        e.preventDefault();
        addLine(e.ctrlKey || e.metaKey);
    };

    const editLine = (l: LineDraft) => {
        setPanel(l);
        setEditingUid(l.uid);
        setTimeout(() => grossRef.current?.focus(), 0);
    };

    const duplicateLine = (l: LineDraft) => {
        setPanel(copyForNext(l));
        setEditingUid(null);
        setTimeout(() => grossRef.current?.focus(), 0);
    };

    const removeLine = (index: number) => {
        setRemoved({ line: lines[index], index });
        setLines((ls) => ls.filter((_, i) => i !== index));
        if (editingUid === lines[index].uid) { setEditingUid(null); setPanel(emptyLine()); }
    };

    const undoRemove = () => {
        if (!removed) return;
        setLines((ls) => [...ls.slice(0, removed.index), removed.line, ...ls.slice(removed.index)]);
        setRemoved(null);
    };

    // ── Totals: the whole invoice summary is calculated from the items, except the tax ──────
    // Sums are rounded back to the values' own precision so floating-point noise never shows.
    const totals = useMemo(() => {
        const taxable = roundMoney(computed.reduce((s, c) => s + c.amount.total, 0));
        const tax = roundMoney(num(header.invoiceTaxAmount));
        return {
            pieces: lines.reduce((s, l) => s + (l.isBulkItem ? num(l.quantity) : 1), 0),
            gross: Number(lines.reduce((s, l) => s + roundWeightInput(l.grossWeight), 0).toFixed(3)),
            net: Number(computed.reduce((s, c) => s + c.net, 0).toFixed(3)),
            pure: Number(computed.reduce((s, c) => s + c.pure, 0).toFixed(3)),
            carat: Number(lines.reduce((s, l) => s + (l.metal === "Others" ? 0 : roundWeightInput(l.diamondCarat)), 0).toFixed(3)),
            stone: Number(computed.reduce((s, c) => s + c.stone, 0).toFixed(3)),
            amount: taxable,
            tax,
            total: roundMoney(taxable + tax),
        };
    }, [lines, computed, header.invoiceTaxAmount]);
    const todayIso = (() => {
        const d = new Date();
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    })();
    const receivedIsPast = !!header.receivedDate && header.receivedDate < todayIso;
    const headerErrors = [
        !header.vendorId && "Vendor",
        !header.shopId && "Receiving shop",
        !header.supplierInvoiceNo.trim() && "Invoice no",
        !header.supplierInvoiceDate && "Invoice date",
        invoiceCheck.data?.exists && `Invoice already received as ${invoiceCheck.data.receiptNo}`,

    ].filter(Boolean) as string[];
    const invalidLines = computed.filter((c) => c.errors.length > 0).length;
    const canSave = lines.length > 0 && headerErrors.length === 0 && invalidLines === 0 && !createMutation.isPending;

    // ── Save ────────────────────────────────────────────────────────────────
    const save = async () => {
        if (!canSave) return;
        setServerErrors([]);
        const payload: CreatePurchaseReceiptRequest = {
            clientRequestId,
            vendorId: header.vendorId!,
            shopId: header.shopId!,
            supplierInvoiceNo: header.supplierInvoiceNo.trim(),
            supplierInvoiceDate: header.supplierInvoiceDate!,
            // Only a past day is sent; today (or nothing) means the server stamps the save time.
            receivedDate: receivedIsPast ? header.receivedDate! : undefined,
            // Taxable amount and invoice total are calculated by the server; only the tax is entered.
            invoiceTaxAmount: optNum(header.invoiceTaxAmount),
            remarks: header.remarks.trim() || undefined,
            lines: lines.map(toRequestLine),
        };
        try {
            const result = await createMutation.mutateAsync(payload);
            setSaved(result);
            setReviewing(false);
            localStorage.removeItem(draftKey);
            toast.success(result.alreadySaved ? `Already saved as ${result.receiptNo}` : `Saved ${result.receiptNo}`);
        } catch (err) {
            setReviewing(false);
            if (isAxiosError(err) && err.response?.status === 400 && Array.isArray(err.response.data?.errors)) {
                setServerErrors(err.response.data.errors);
                toast.error(err.response.data.message ?? "Fix the highlighted problems");
            } else if (isAxiosError(err) && err.response?.status === 409) {
                toast.error(err.response.data?.message ?? "This invoice was already received");
                invoiceCheck.refetch();
            } else {
                toast.error((isAxiosError(err) && err.response?.data?.message) || "Saving failed. Nothing was saved; try again.");
            }
        }
    };

    const startNew = () => {
        setHeader(emptyHeader(header.vendorId, header.shopId)); // keeps vendor and shop
        setLines([]);
        setPanel(emptyLine());
        setEditingUid(null);
        setSaved(null);
        setRemoved(null);
        setServerErrors([]);
        setClientRequestId(uid());
    };

    const discardDraft = () => {
        localStorage.removeItem(draftKey);
        setHeader(emptyHeader());
        setLines([]);
        setPanel(emptyLine());
        setEditingUid(null);
        setClientRequestId(uid());
    };

    const onPrintAll = async () => {
        if (!saved) return;
        setPrinting(true);
        try {
            const { printed, failed, blocked } = await printTags(saved.lines.map((l) => l.itemId));
            if (blocked) toast.error("Popup blocked. Please allow popups for this site.");
            else if (failed > 0) toast.error(`${failed} tag(s) could not be loaded; ${printed} sent to print`);
        } finally {
            setPrinting(false);
        }
    };

    const setH = <K extends keyof HeaderDraft>(key: K, value: HeaderDraft[K]) => setHeader((h) => ({ ...h, [key]: value }));
    const vendorName = vendors.find((v) => v.id === header.vendorId)?.name;
    const shopName = shops.find((s) => s.id === header.shopId)?.name;

    // ── After save ──────────────────────────────────────────────────────────
    if (saved) {
        return (
            <div className="min-h-screen bg-gray-50">
                <PageHeader title="Receive Stock" icon={<PackagePlus className="h-6 w-6" />} backUrl="/admin/stock" />
                <div className="max-w-3xl mx-auto p-6">
                    <div className="bg-white border rounded-md p-6 space-y-4">
                        <h2 className="text-xl font-semibold">{saved.alreadySaved ? "Already saved" : "Saved"}: {saved.receiptNo}</h2>
                        <p className="text-sm text-gray-600">
                            {saved.calcPieces} piece(s) in {saved.lines.length} line(s), purchase amount {money(saved.calcAmount)}.
                        </p>
                        {/* Receiving = approval (§0.10.12): the server made every item Available in the same transaction. */}
                        <p className="text-sm font-medium text-green-800 bg-green-50 border border-green-200 rounded-md px-3 py-2">
                            All items are Available for sale. No Sale Approval step is needed.
                        </p>
                        <div className="text-sm">
                            Tags: {saved.lines.map((l) => l.tagNumber).join(", ")}
                        </div>
                        <div className="flex flex-wrap gap-2">
                            <Button onClick={onPrintAll} disabled={printing}>
                                {printing ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <Printer className="h-4 w-4 mr-2" />}
                                Print all tags
                            </Button>
                            <Button variant="outline" onClick={() => navigate(`/admin/purchase-receipts/${saved.id}`)}>View receipt</Button>
                            <Button variant="outline" onClick={startNew}>New receipt</Button>
                        </div>
                    </div>
                </div>
            </div>
        );
    }

    const p = panel;
    const pc = panelComputed;
    const others = p.metal === "Others";
    const ktOptions = p.metal === "Silver" ? silverPurities : goldPurities;
    const rateBadge = (() => {
        // X-5: the prefilled purchase rate is today's selling rate until the supplier's rate is typed.
        const row = p.caratOrKT ? rateFor(rates, p.caratOrKT) : null;
        return row && p.purchaseGoldRate !== "" && num(p.purchaseGoldRate) === num(row.rate)
            ? <span className="text-[11px] text-amber-700">= today's selling rate</span> : null;
    })();

    return (
        <div className="min-h-screen bg-gray-50">
            <PageHeader
                title="Receive Stock"
                subtitle="Supplier purchase"
                icon={<PackagePlus className="h-6 w-6" />}
                backUrl="/admin/stock"
                fullWidth
                rightActions={
                    <div className="flex gap-2">
                        <Button variant="outline" onClick={() => navigate("/admin/purchase-receipts")}>Purchase Receipts</Button>
                        {(lines.length > 0 || header.supplierInvoiceNo) && (
                            <Button variant="outline" onClick={discardDraft}>Discard</Button>
                        )}
                    </div>
                }
            />

            <div className="p-4 md:p-6 space-y-4">
                {/* ── Header ── */}
                <div className="bg-white border rounded-md p-4 space-y-3">
                    <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
                        <Field label="Vendor *">
                            <SearchableSelect
                                value={header.vendorId ?? undefined}
                                onChange={(v) => setH("vendorId", toId(v))}
                                placeholder="Select vendor"
                                options={vendors.map((v) => ({ value: v.id, label: v.name }))}
                                onAdd={() => setVendorDialogOpen(true)}
                                addLabel="Add new vendor"
                            />
                        </Field>
                        <Field
                            label="Invoice no *"
                            hint={invoiceCheck.data?.exists && (
                                <p className="text-xs text-red-600">
                                    Already received:{" "}
                                    <button type="button" className="underline" onClick={() => navigate(`/admin/purchase-receipts/${invoiceCheck.data!.receiptId}`)}>
                                        {invoiceCheck.data.receiptNo}
                                    </button>
                                </p>
                            )}
                        >
                            <Input value={header.supplierInvoiceNo} maxLength={100} onChange={(e) => setH("supplierInvoiceNo", e.target.value)} />
                        </Field>
                        <Field label="Invoice date *">
                            <DateInput value={header.supplierInvoiceDate} onValueChange={(v) => setH("supplierInvoiceDate", v)} />
                        </Field>
                        <Field label="Receiving shop *">
                            <SearchableSelect
                                value={header.shopId ?? undefined}
                                onChange={(v) => setH("shopId", toId(v))}
                                placeholder="Select shop"
                                options={shops.map((s) => ({ value: s.id, label: s.name }))}
                            />
                        </Field>
                        <Field
                            label="Received *"
                            hint={receivedIsPast && <p className="text-xs text-amber-700">Older receipt: recorded as received on this day</p>}
                        >
                            {/* Default today; pick an earlier day to enter goods received before they were recorded here. */}
                            <DateInput
                                value={header.receivedDate ?? todayIso}
                                max={todayIso}
                                onValueChange={(v) => setH("receivedDate", !v || v === todayIso ? null : v)}
                            />
                        </Field>
                    </div>
                    <div className="grid grid-cols-2 md:grid-cols-9 gap-3">
                        <Field label="Invoice pieces"><ReadOnly value={String(totals.pieces)} /></Field>
                        <Field label="Gross (g)"><ReadOnly value={fmt3(totals.gross)} /></Field>
                        <Field label="Net (g)"><ReadOnly value={fmt3(totals.net)} /></Field>
                        <Field label="Dia ct"><ReadOnly value={fmt3(totals.carat)} /></Field>
                        <Field label="Stone (g)"><ReadOnly value={fmt3(totals.stone)} /></Field>
                        <Field label="Taxable amount"><ReadOnly value={money(totals.amount)} /></Field>
                        <Field label="Tax (from invoice)">
                            <Input value={header.invoiceTaxAmount} placeholder="0.00" onChange={(e) => setH("invoiceTaxAmount", decimalInput(e.target.value, 2))} />
                        </Field>
                        <Field label="Invoice total"><ReadOnly value={money(totals.total)} /></Field>
                        <Field label="Remarks"><Input value={header.remarks} maxLength={500} onChange={(e) => setH("remarks", e.target.value)} /></Field>
                    </div>
                </div>

                {/* ── Item entry ── */}
                <div className="bg-white border rounded-md p-4 space-y-3" onKeyDown={onPanelKeyDown}>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                        <h2 className="text-sm font-semibold text-gray-700">{editingUid ? "Edit item" : "Item entry"}</h2>
                        <div className="inline-flex rounded-md border overflow-hidden" role="group" aria-label="Item type">
                            <button type="button" onClick={() => setItemType(false)}
                                className={`px-3 py-1 text-sm ${!p.isBulkItem ? "bg-yellow-400 font-semibold" : "bg-white text-gray-600"}`}>
                                Individual piece
                            </button>
                            <button type="button" onClick={() => setItemType(true)}
                                className={`px-3 py-1 text-sm border-l ${p.isBulkItem ? "bg-yellow-400 font-semibold" : "bg-white text-gray-600"}`}>
                                Bulk item
                            </button>
                        </div>
                        {editingUid && <Button variant="ghost" size="sm" className="ml-auto" onClick={() => { setEditingUid(null); setPanel(emptyLine()); }}>Cancel edit</Button>}
                    </div>
                    {/* Primary details: widths follow the value, not an equal grid. Category / Item / Remarks stretch; short codes stay narrow. */}
                    <div className="flex flex-wrap items-end gap-x-3 gap-y-2">
                        <Field
                            label={<>Category *{categoriesWithoutCode > 0 && (
                                // In the label, not under the field, so the row stays aligned.
                                <span className="ml-1 font-normal text-gray-400" title="Add the code under Admin → Category to use them here">
                                    ({categoriesWithoutCode} without code hidden)
                                </span>
                            )}</>}
                            className="w-full sm:w-auto sm:flex-1 sm:min-w-[13rem] lg:max-w-[18rem]"
                        >
                            <SearchableSelect value={p.category} onChange={(v) => onCategoryChange(v ? String(v) : "")} placeholder="Category"
                                options={categoryOptions} onAdd={() => setCategoryDialogOpen(true)} addLabel="Add new category" />
                        </Field>
                        <Field
                            label={<>Item *{p.category && <span className="ml-1 font-normal text-gray-500">in {p.category}</span>}</>}
                            className="w-full sm:w-auto sm:flex-1 sm:min-w-[11rem] lg:max-w-[16rem]"
                        >
                            {/* Names used in the chosen category (and its parent); any new name can be typed and used. */}
                            <SearchableSelect value={p.itemName} onChange={(v) => setP("itemName", v ? String(v).trim() : "")}
                                placeholder="Item name"
                                options={itemOptions} allowCustomValue
                                emptyMessage={p.category ? `No items in ${p.category} yet. Type a new name.` : "Type an item name."} />
                        </Field>
                        <Field label="Metal *" className="w-28">
                            <SimpleSelect value={p.metal} onChange={onMetalChange} options={metalTypes} placeholder="Metal" />
                        </Field>
                        {!others && p.metal !== "Platinum" && (
                            <Field className="w-24"
                                label={<>Purity *{pc.purity != null && <span className="ml-1 text-blue-700">{pc.purity}%</span>}</>}>
                                <SimpleSelect value={p.caratOrKT} onChange={onKtChange} options={ktOptions} placeholder="KT" />
                            </Field>
                        )}
                        <Field label={p.isBulkItem ? "Batch gross (g) *" : "Gross (g) *"} className="w-28">
                            <WeightInput inputRef={grossRef} value={p.grossWeight} onChange={(v) => setP("grossWeight", v)} />
                        </Field>
                        {p.isBulkItem ? (
                            <Field label="Qty (pcs) *" className="w-20">
                                <Input value={p.quantity} inputMode="numeric" onChange={(e) => setP("quantity", e.target.value.replace(/\D/g, ""))} />
                            </Field>
                        ) : (
                            <Field label="HUID" className="w-28">
                                <Input value={p.huid} maxLength={50} onChange={(e) => setP("huid", e.target.value.toUpperCase())} />
                            </Field>
                        )}
                        <Field className="w-24"
                            label={<>HSN{p.hsnCode && p.hsnCode === p.hsnSuggested && <span className="ml-1 text-blue-700" title="Suggested from the category; you can change it">auto</span>}</>}>
                            <Input value={p.hsnCode} maxLength={20} inputMode="numeric" onChange={(e) => setP("hsnCode", e.target.value)} />
                        </Field>
                        <Field label="Remarks" className="w-full sm:w-auto sm:flex-1 sm:min-w-[10rem] lg:max-w-[18rem]">
                            <Input value={p.remarks} placeholder="Optional" onChange={(e) => setP("remarks", e.target.value)} />
                        </Field>
                        <label
                            className={`h-9 px-3 flex items-center gap-2 rounded-md border cursor-pointer select-none whitespace-nowrap ${p.showOnWebsite ? "border-green-600 bg-green-50" : "bg-white"}`}
                            title={p.showOnWebsite ? "This item will be shown on the website" : "This item will not be shown on the website"}
                        >
                            <Switch checked={p.showOnWebsite} onCheckedChange={(v) => setP("showOnWebsite", v)} aria-label="Show on website" />
                            <span className="text-sm">Show on website</span>
                            <span className={`text-xs font-semibold ${p.showOnWebsite ? "text-green-700" : "text-gray-500"}`}>{p.showOnWebsite ? "On" : "Off"}</span>
                        </label>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                        {!others && (
                            <Button type="button" size="sm" variant={p.showDiamond || p.metal === "Diamond" ? "default" : "outline"} onClick={toggleDiamond}>◆ Diamond</Button>
                        )}
                        {!others && (
                            <Button type="button" size="sm" variant={p.showStone ? "default" : "outline"} onClick={toggleStone}>● Stone</Button>
                        )}
                        <span className="text-sm text-gray-700 sm:ml-2">
                            {p.isBulkItem && <span className="text-gray-500">Batch totals: </span>}
                            Net <b>{fmt3(pc.net)}</b> · Pure <b>{fmt3(pc.pure)}</b>
                            {pc.diamondWeight > 0 && <> · Diamond wt <b>{fmt3(pc.diamondWeight)}</b> g</>}
                            {pc.stone > 0 && <> · Stone wt <b>{fmt3(pc.stone)}</b> g</>}
                            <span className="text-gray-400"> (auto)</span>
                        </span>
                    </div>

                    {(p.showDiamond || p.metal === "Diamond") && !others && (
                        <div className="grid grid-cols-2 md:grid-cols-6 gap-3 bg-gray-50 p-3 rounded-md">
                            <Field label={p.isBulkItem ? "Diamond carat (batch)" : "Diamond carat"}><WeightInput value={p.diamondCarat} onChange={(v) => setP("diamondCarat", v)} /></Field>
                            <Field label="Diamond purity *"><SimpleSelect value={p.dPurityId} onChange={onDiamondPurityChange} options={diamondPurities} placeholder="Purity" /></Field>
                            <Field label="Clarity"><SimpleSelect value={p.clarity} onChange={(v) => setP("clarity", v)} options={CLARITY} placeholder="Clarity" /></Field>
                            <Field label="Colour"><SimpleSelect value={p.color} onChange={(v) => setP("color", v)} options={COLORS} placeholder="Colour" /></Field>
                            <Field label="Cut"><SimpleSelect value={p.cut} onChange={(v) => setP("cut", v)} options={CUTS} placeholder="Cut" /></Field>
                            <Field label="Shape"><SimpleSelect value={p.shape} onChange={(v) => setP("shape", v)} options={SHAPES} placeholder="Shape" /></Field>
                        </div>
                    )}

                    {p.showStone && !others && (
                        <div className="grid grid-cols-2 md:grid-cols-6 gap-3 bg-gray-50 p-3 rounded-md">
                            <Field label="Stone">
                                <SimpleSelect value={p.stoneName} onChange={(v) => setP("stoneName", v)} options={stoneTypes} placeholder="Stone" />
                            </Field>
                            <Field label={p.isBulkItem ? "Stone weight (batch, g)" : "Stone weight (g)"}><WeightInput value={p.stoneWeight} onChange={(v) => setP("stoneWeight", v)} /></Field>
                            <Field label="Stone sale price"><Input value={p.stonePrice} onChange={(e) => setP("stonePrice", decimalInput(e.target.value, 2))} /></Field>
                        </div>
                    )}

                    <Section title={`Purchase rates · line ${money(pc.amount.total)}`} open={openRates} onToggle={() => setOpenRates((o) => !o)}>
                        <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
                            {!others && (
                                <Field label={`Metal rate (₹/g)`} hint={rateBadge}>
                                    <Input value={p.purchaseGoldRate} onChange={(e) => setP("purchaseGoldRate", decimalInput(e.target.value, 2))} />
                                </Field>
                            )}
                            <Field label={p.isBulkItem ? "Making (Fixed = batch total)" : "Making"}>
                                <Input value={p.purchaseMakingCharge} onChange={(e) => setP("purchaseMakingCharge", decimalInput(e.target.value, 2))} />
                            </Field>
                            <Field label="Making type">
                                <SimpleSelect value={p.purchaseMakingChargeType} onChange={(v) => setP("purchaseMakingChargeType", v)} options={makingTypes} placeholder="% / Fixed" />
                            </Field>
                            {p.dPurityId && (
                                <Field label={`Diamond rate (${rateFor(rates, p.dPurityId)?.unit || "no rate"})`}>
                                    <Input value={p.purchaseDiamondRate} onChange={(e) => setP("purchaseDiamondRate", decimalInput(e.target.value, 2))} />
                                </Field>
                            )}
                            {p.stoneName && (
                                <Field label="Stone purchase price">
                                    <Input value={p.purchaseStonePrice} onChange={(e) => setP("purchaseStonePrice", decimalInput(e.target.value, 2))} />
                                </Field>
                            )}
                        </div>
                        <p className="text-xs text-gray-600 mt-2">
                            Metal {money(pc.amount.metal)} · Making {money(pc.amount.making)} · Diamond {money(pc.amount.diamond)} · Stone {money(pc.amount.stone)} ={" "}
                            <b>{money(pc.amount.total)}</b>
                            {pc.amount.total === 0 && " · no purchase cost entered"}
                        </p>
                    </Section>

                    <Section title="Sale price" open={openSale || isMrp(p.pricingModel)} onToggle={() => setOpenSale((o) => !o)}>
                        <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
                            <Field label="Pricing model">
                                <SimpleSelect value={p.pricingModel} onChange={(v) => setP("pricingModel", v)} options={pricingModels} placeholder="Pricing model" />
                            </Field>
                            {isMrp(p.pricingModel) ? (
                                <Field label="MRP (per piece) *"><Input value={p.salePrice} onChange={(e) => setP("salePrice", decimalInput(e.target.value, 2))} /></Field>
                            ) : (
                                <>
                                    <Field label="Sale making"><Input value={p.saleMakingCharge} onChange={(e) => setP("saleMakingCharge", decimalInput(e.target.value, 2))} /></Field>
                                    <Field label="Sale making type"><SimpleSelect value={p.saleMakingChargeType} onChange={(v) => setP("saleMakingChargeType", v)} options={makingTypes} placeholder="Type" /></Field>
                                    <Field label="Discount on making"><Input value={p.saleDiscountOnMaking} onChange={(e) => setP("saleDiscountOnMaking", decimalInput(e.target.value, 2))} /></Field>
                                    <Field label="Discount type"><SimpleSelect value={p.saleDiscountType} onChange={(v) => setP("saleDiscountType", v)} options={discountTypes} placeholder="Type" /></Field>
                                </>
                            )}
                        </div>
                        {!isMrp(p.pricingModel) && <p className="text-xs text-gray-500 mt-2">The tag price is calculated on save, exactly as the Calculate button does.</p>}
                    </Section>

                    <Section title={`More · Brand${p.brand ? `: ${p.brand}` : ""}`} open={openMore} onToggle={() => setOpenMore((o) => !o)}>
                        <div className="flex flex-wrap gap-3">
                            <Field label="Brand" className="w-56">
                                <SearchableSelect value={p.brand} onChange={(v) => setP("brand", v ? String(v) : "")} placeholder="Brand"
                                    options={brands.filter(Boolean).map((b: string) => ({ value: b, label: b }))} allowCustomValue />
                            </Field>
                        </div>
                    </Section>

                    {pc.errors.length > 0 && (p.grossWeight || p.category) && (
                        <p className="text-xs text-red-600">Needed: {pc.errors.join(" · ")}</p>
                    )}
                    <div className="flex flex-wrap gap-2 justify-end">
                        <Button type="button" variant="outline" onClick={() => addLine(false)}>{editingUid ? "Update item" : "Add item"} ⏎</Button>
                        <Button type="button" onClick={() => addLine(true)}>{editingUid ? "Update & copy" : "Add & copy for next"} Ctrl+⏎</Button>
                    </div>
                </div>

                {/* ── Items ── */}
                <div className="bg-white border rounded-md p-4 space-y-2">
                    <div className="flex items-center justify-between">
                        <h2 className="text-sm font-semibold text-gray-700">Items ({lines.length})</h2>
                        {removed && (
                            <Button variant="ghost" size="sm" onClick={undoRemove}><Undo2 className="h-4 w-4 mr-1" />Undo remove</Button>
                        )}
                    </div>
                    {lines.length === 0 ? (
                        <p className="text-sm text-gray-500">No items yet. Enter the first piece above.</p>
                    ) : (
                        <div className="overflow-x-auto">
                            <table className="w-full text-sm">
                                <thead className="text-left text-xs text-gray-500 border-b">
                                    <tr>
                                        <th className="py-1 pr-2">#</th><th className="pr-2">Category</th><th className="pr-2">Item</th><th className="pr-2">Metal/KT</th>
                                        <th className="pr-2 text-right">Qty</th><th className="pr-2 text-right">Gross</th><th className="pr-2 text-right">Net</th>
                                        <th className="pr-2 text-right">Pure</th><th className="pr-2 text-right">Dia ct</th><th className="pr-2 text-right">Stone (g)</th>
                                        <th className="pr-2">HUID</th><th className="pr-2">HSN</th><th className="pr-2">Website</th>
                                        <th className="pr-2 text-right">Amount</th><th></th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {lines.map((l, i) => {
                                        const c = computed[i];
                                        const srvErr = serverErrors.filter((e) => e.line === i + 1);
                                        const bad = c.errors.length > 0 || srvErr.length > 0;
                                        return (
                                            <tr key={l.uid} className={`border-b ${bad ? "bg-red-50" : ""} ${editingUid === l.uid ? "bg-yellow-50" : ""}`}>
                                                <td className="py-1 pr-2">{i + 1}</td>
                                                <td className="pr-2">{categoryOptions.find((o) => o.value === l.category)?.label ?? l.category}</td>
                                                <td className="pr-2">{l.itemName}</td>
                                                <td className="pr-2">{l.metal} {l.metal === "Others" ? "" : l.caratOrKT}</td>
                                                <td className="pr-2 text-right">{l.isBulkItem ? l.quantity : 1}</td>
                                                <td className="pr-2 text-right">{fmt3(num(l.grossWeight))}</td>
                                                <td className="pr-2 text-right">{fmt3(c.net)}</td>
                                                <td className="pr-2 text-right">{fmt3(c.pure)}</td>
                                                <td className="pr-2 text-right">{num(l.diamondCarat) > 0 ? fmt3(num(l.diamondCarat)) : "–"}</td>
                                                <td className="pr-2 text-right">{c.stone > 0 ? fmt3(c.stone) : "–"}</td>
                                                <td className="pr-2">{l.huid || "–"}</td>
                                                <td className="pr-2">{l.hsnCode || "–"}</td>
                                                <td className="pr-2">
                                                    {l.showOnWebsite ? <span className="text-green-700 font-medium">Shown</span> : <span className="text-gray-500">Hidden</span>}
                                                </td>
                                                <td className="pr-2 text-right">{money(c.amount.total)}</td>
                                                <td className="whitespace-nowrap text-right">
                                                    <Button variant="ghost" size="icon" title="Edit" onClick={() => editLine(l)}><Pencil className="h-4 w-4" /></Button>
                                                    <Button variant="ghost" size="icon" title="Copy for next" onClick={() => duplicateLine(l)}><Copy className="h-4 w-4" /></Button>
                                                    <Button variant="ghost" size="icon" title="Remove" onClick={() => removeLine(i)}><Trash2 className="h-4 w-4" /></Button>
                                                </td>
                                                {bad && (
                                                    <td className="text-xs text-red-600 pl-2">{[...c.errors, ...srvErr.map((e) => e.message)].join(" · ")}</td>
                                                )}
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    )}
                </div>

                {/* ── Summary and reconciliation ── */}
                <div className="bg-white border rounded-md p-4 space-y-2">
                    <h2 className="text-sm font-semibold text-gray-700">Summary</h2>
                    <p className="text-sm">
                        Calculated: <b>{totals.pieces}</b> pcs · Gross <b>{fmt3(totals.gross)}</b> · Net <b>{fmt3(totals.net)}</b> · Pure <b>{fmt3(totals.pure)}</b> ·
                        Dia <b>{fmt3(totals.carat)}</b> ct · Stone <b>{fmt3(totals.stone)}</b> g · Taxable <b>{money(totals.amount)}</b> · Tax <b>{money(totals.tax)}</b> · Invoice total <b>{money(totals.total)}</b>
                    </p>
                    {serverErrors.filter((e) => e.line === 0).map((e, i) => <p key={i} className="text-sm text-red-600">{e.message}</p>)}
                    {headerErrors.length > 0 && lines.length > 0 && (
                        <p className="text-xs text-red-600">Needed before saving: {headerErrors.join(" · ")}</p>
                    )}
                    {invalidLines > 0 && <p className="text-xs text-red-600">{invalidLines} line(s) need fixing.</p>}
                    <div className="flex justify-end">
                        <Button onClick={() => setReviewing(true)} disabled={!canSave}>Review &amp; save</Button>
                    </div>
                </div>
            </div>

            {/* ── Quick-add dialogs: rendered here, outside the item panel, so Enter inside a dialog never reaches the
                 panel's Enter = "Add item" handler (React events bubble out of portals). They only set the selection;
                 the header, the item lines and the rest of the item being entered are untouched. ── */}
            <VendorQuickAddDialog
                open={vendorDialogOpen}
                onOpenChange={setVendorDialogOpen}
                vendors={vendors}
                onCreated={(v) => { if (v) setH("vendorId", v.id); }}
            />
            <CategoryQuickAddDialog
                open={categoryDialogOpen}
                onOpenChange={setCategoryDialogOpen}
                categories={categories}
                onCreated={(name) => { if (name) onCategoryChange(name); }}
            />

            {/* ── Review ── */}
            {reviewing && (
                <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
                    <div className="bg-white rounded-md shadow-lg max-w-2xl w-full p-5 space-y-3 max-h-[90vh] overflow-y-auto">
                        <h2 className="text-lg font-semibold">Review receipt</h2>
                        <div className="text-sm space-y-1">
                            <div>Vendor: <b>{vendorName}</b> · Invoice <b>{header.supplierInvoiceNo}</b> ({header.supplierInvoiceDate})</div>
                            <div>Receiving shop: <b>{shopName}</b> · Received <b>{receivedIsPast ? header.receivedDate : "today"}</b></div>
                            <div>{lines.length} line(s), {totals.pieces} piece(s) · Gross {fmt3(totals.gross)} · Net {fmt3(totals.net)} · Pure {fmt3(totals.pure)} · Dia {fmt3(totals.carat)} ct · Stone {fmt3(totals.stone)} g</div>
                            <div>Taxable amount: <b>{money(totals.amount)}</b> · Tax (entered): <b>{money(totals.tax)}</b> · Invoice total: <b>{money(totals.total)}</b></div>
                            <div>Show on website: <b>{lines.filter((l) => l.showOnWebsite).length}</b> of {lines.length} line(s)</div>
                        </div>
                        <p className="text-sm text-gray-700">
                            Saving completes receiving and approval: <b>all {lines.length} line(s) become Available for sale immediately</b>
                            {lines.some((l) => l.showOnWebsite) && <> and the ones marked Show on website can appear on the website</>}.
                        </p>
                        <p className="text-xs text-gray-500">Weights, tag numbers, purchase amounts and tag prices are recalculated by the server.</p>
                        <div className="flex justify-end gap-2">
                            <Button variant="outline" onClick={() => setReviewing(false)} disabled={createMutation.isPending}>Back</Button>
                            <Button onClick={save} disabled={createMutation.isPending}>
                                {createMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <Save className="h-4 w-4 mr-2" />}
                                Save receipt
                            </Button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default ReceiveStock;
