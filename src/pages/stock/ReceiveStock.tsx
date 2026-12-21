// Stock → Receive Stock: a supplier purchase receipt, received ITEM BY ITEM (JRS docs/Stock/PURCHASE_RECEIVING_DISCOVERY.md
// §0.12). Start the receipt (header) → for each piece: weigh, Enter → the server saves that one item with its ItemId and
// tag, and its tag prints at once so the receiver tags the piece before the next one → edit / delete / reprint any saved
// item → Finish (tax, totals) makes every item Available for sale.
// Stock → New/Edit and Excel import are not touched; the weight rules come from src/lib/stock/stockWeights.ts and the
// server recomputes every derived value on each save.
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { isAxiosError } from "axios";
import { CheckCircle, Copy, Loader2, PackagePlus, Pencil, Play, Printer, Save, Trash2 } from "lucide-react";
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
    OLD_METAL_VENDOR_NAME,
    useAddPurchaseReceiptLine,
    useCompletePurchaseReceipt,
    useDeletePurchaseReceiptLine,
    useDiscardPurchaseReceipt,
    useOpenPurchaseReceipt,
    usePurchaseReceipt,
    usePurchaseReceiptInvoiceCheck,
    usePurchaseReceipts,
    useUpdatePurchaseReceiptHeader,
    useUpdatePurchaseReceiptLine,
    openTagPrintWindow,
    printTags,
    printTagsInWindow,
    type PurchaseReceiptDetailLine,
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
    /** Also the line key of the Add request: one value per Add click, so a retry never saves the piece twice. */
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
     *  once the operator types a different value it is never overwritten. */
    hsnSuggested?: string;
}

interface HeaderDraft {
    vendorId: number | null;
    shopId: number | null;
    supplierInvoiceNo: string;
    supplierInvoiceDate: string | null;
    /** Day the goods were received (yyyy-MM-dd). null = today. */
    receivedDate: string | null;
    remarks: string;
}

/** The browser draft of the former whole-invoice screen (lines were never saved). Read only to offer its header. */
interface OldDraft {
    header?: Partial<HeaderDraft>;
    lines?: unknown[];
}

interface Computed {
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
const AUTO_PRINT_KEY = "jrs.receiveStock.autoPrint";

/** A real UUID (the server reads the line key as a Guid). */
const uid = (): string => {
    if (crypto.randomUUID) return crypto.randomUUID();
    const b = crypto.getRandomValues(new Uint8Array(16));
    b[6] = (b[6] & 0x0f) | 0x40;
    b[8] = (b[8] & 0x3f) | 0x80;
    const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
};
const num = (s: string | number | null | undefined) => {
    const n = Number(s);
    return Number.isFinite(n) ? n : 0;
};
const optNum = (s: string) => (s.trim() === "" ? null : num(s));
/** A stored number back as an input value: empty for null/0. */
const inp = (n: number | null | undefined) => (n == null || n === 0 ? "" : String(n));
const isMrp = (m: string) => m.trim().toUpperCase() === "MRP";
const fmt3 = (n: number) => (Number.isFinite(n) ? n.toFixed(3) : "–");
const money = (n: number) =>
    Number.isFinite(n) ? `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : "–";
const toId = (v: string | number | null | undefined) => {
    const n = Number(v);
    return Number.isInteger(n) && n > 0 ? n : null;
};
const decimalInput = (value: string, decimals: number) => {
    const cleaned = value.replace(/[^0-9.]/g, "");
    const [int, ...rest] = cleaned.split(".");
    if (rest.length === 0) return int.slice(0, 10);
    return `${int.slice(0, 10)}.${rest.join("").slice(0, decimals)}`;
};
const isoDay = (s: string | null | undefined) => (s ? s.slice(0, 10) : null);

/** Messages of an API error (400 lists them; others carry one message). */
const errorMessages = (err: unknown, fallback: string): string[] => {
    if (isAxiosError(err)) {
        const data = err.response?.data;
        if (Array.isArray(data?.errors) && data.errors.length > 0) return data.errors.map((e: { message: string }) => e.message);
        if (data?.message) return [String(data.message)];
    }
    return [fallback];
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
    // Receive Stock default is OFF (owner, 2026-11-25): the operator switches it on per item.
    showOnWebsite: false,
    isBulkItem: false, quantity: "1",
    showDiamond: false, showStone: false,
});

const emptyHeader = (vendorId: number | null = null, shopId: number | null = null): HeaderDraft => ({
    vendorId, shopId, supplierInvoiceNo: "", supplierInvoiceDate: null, receivedDate: null, remarks: "",
});

/** Next piece of the same kind: keep what similar pieces share, clear what is per piece. A new uid = a new Add. */
const copyForNext = (l: LineDraft): LineDraft => ({
    ...l,
    uid: uid(),
    grossWeight: "", stoneWeight: "", diamondCarat: "", huid: "", remarks: "", salePrice: "",
    quantity: l.isBulkItem ? "" : "1",
});

/** A saved line back in the entry panel (edit, or copy as the next piece). */
const lineToDraft = (l: PurchaseReceiptDetailLine): LineDraft => ({
    uid: uid(),
    category: l.category, itemName: l.itemName, metal: l.metal, caratOrKT: l.caratOrKT ?? "", huid: l.huid ?? "",
    grossWeight: inp(l.grossWeight),
    stoneWeight: l.stoneName ? inp(l.stoneWeight) : "",
    diamondCarat: inp(l.diamondCarat),
    dPurityId: l.dPurityId ?? "", clarity: l.clarity ?? "", color: l.color ?? "", cut: l.cut ?? "", shape: l.shape ?? "",
    stoneName: l.stoneName ?? "", stonePrice: l.stoneName ? inp(l.stonePrice) : "",
    purchaseGoldRate: inp(l.purchaseGoldRate),
    purchaseMakingCharge: inp(l.purchaseMakingCharge),
    purchaseMakingChargeType: l.purchaseMakingChargeType ?? "",
    purchaseDiamondRate: l.dPurityId ? inp(l.purchaseDiamondRate) : "",
    purchaseStonePrice: l.stoneName ? inp(l.purchaseStonePrice) : "",
    pricingModel: l.pricingModel ?? "",
    salePrice: isMrp(l.pricingModel ?? "") ? inp(l.salePrice) : "",
    saleMakingCharge: l.saleMakingCharge == null ? "" : String(l.saleMakingCharge),
    saleMakingChargeType: l.saleMakingChargeType ?? "",
    saleDiscountOnMaking: l.saleDiscountOnMaking == null ? "" : String(l.saleDiscountOnMaking),
    saleDiscountType: l.saleDiscountType ?? "",
    brand: l.brand ?? "", hsnCode: l.hsnCode ?? "", remarks: l.remarks ?? "",
    showOnWebsite: l.showOnWebsite,
    isBulkItem: l.isBulkItem, quantity: String(l.quantity),
    showDiamond: !!l.dPurityId || l.diamondCarat > 0 || l.metal === "Diamond",
    showStone: !!l.stoneName,
});

const readJson = <T,>(key: string): T | null => {
    try {
        const raw = localStorage.getItem(key);
        return raw ? (JSON.parse(raw) as T) : null;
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
    if (!isMrp(l.pricingModel) && gross < 0.001) errors.push("Gross weight");
    if (stone > gross) errors.push("Stone weight cannot be more than gross");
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
const WeightInput = ({ value, onChange, inputRef, disabled }: {
    value: string; onChange: (v: string) => void; inputRef?: React.Ref<HTMLInputElement>; disabled?: boolean;
}) => (
    <Input
        ref={inputRef}
        type="number"
        step="0.001"
        min={0}
        value={value}
        disabled={disabled}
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
    const [searchParams, setSearchParams] = useSearchParams();
    const receiptId = toId(searchParams.get("receipt"));
    const oldDraftKey = `jrs.receiveStock.draft.${user?.username ?? "anon"}`;
    const panelKey = receiptId ? `jrs.receiveStock.panel.${receiptId}` : null;

    const { data: vendorsResponse = [] } = useAllVendors();
    // The old-metal system vendor is only used through Stock → Old Metal → Move to stock (OM3).
    const vendors = (Array.isArray(vendorsResponse) ? vendorsResponse : [])
        .filter((v) => v.isActive !== false && v.name?.trim().toLowerCase() !== OLD_METAL_VENDOR_NAME.toLowerCase());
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
    const { categoryOptions, categoriesWithoutCode } = useMemo(() => {
        const all = getStockCategoryOptions(categories);
        const withCode = new Set(categories.filter((c) => c.code?.trim()).map((c) => c.categoryName));
        const options = all.filter((o) => withCode.has(o.value));
        return { categoryOptions: options, categoriesWithoutCode: all.length - options.length };
    }, [categories]);

    // ── Receipt on the server ───────────────────────────────────────────────
    const { data: receipt, isLoading: receiptLoading, isError: receiptError } = usePurchaseReceipt(receiptId);
    const isOpen = receipt?.receiptStatus === "Open";
    const lines = useMemo(() => receipt?.lines ?? [], [receipt]);
    const { data: allReceipts = [] } = usePurchaseReceipts({});
    const openReceipts = allReceipts.filter((r) => r.receiptStatus === "Open" && r.id !== receiptId);

    const openMutation = useOpenPurchaseReceipt();
    const headerMutation = useUpdatePurchaseReceiptHeader();
    const addMutation = useAddPurchaseReceiptLine();
    const updateMutation = useUpdatePurchaseReceiptLine();
    const deleteMutation = useDeletePurchaseReceiptLine();
    const completeMutation = useCompletePurchaseReceipt();
    const discardMutation = useDiscardPurchaseReceipt();

    // ── State ───────────────────────────────────────────────────────────────
    const [oldDraft, setOldDraft] = useState<OldDraft | null>(() => readJson<OldDraft>(oldDraftKey));
    const [header, setHeader] = useState<HeaderDraft>(() => ({ ...emptyHeader(), ...oldDraft?.header, remarks: oldDraft?.header?.remarks ?? "" }));
    const [openRequestId, setOpenRequestId] = useState<string>(() => uid());
    // Header corrections while open (invoice no/date, remarks); vendor and shop are fixed once started.
    const [headerEdit, setHeaderEdit] = useState<{ invoiceNo: string; invoiceDate: string | null; remarks: string } | null>(null);
    const [panel, setPanel] = useState<LineDraft>(emptyLine());
    const [editingId, setEditingId] = useState<string | null>(null);
    const [panelBeforeEdit, setPanelBeforeEdit] = useState<LineDraft | null>(null);
    const [panelErrors, setPanelErrors] = useState<string[]>([]);
    const [busy, setBusy] = useState(false);
    const [autoPrint, setAutoPrint] = useState<boolean>(() => localStorage.getItem(AUTO_PRINT_KEY) !== "0");
    const [reprint, setReprint] = useState<Set<string>>(new Set());
    const [lastSavedId, setLastSavedId] = useState<string | null>(null);
    const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
    const [printingId, setPrintingId] = useState<string | null>(null);
    const [taxAmount, setTaxAmount] = useState("");
    const [finishErrors, setFinishErrors] = useState<string[]>([]);
    const [openRates, setOpenRates] = useState(false);
    const [openSale, setOpenSale] = useState(false);
    const [openMore, setOpenMore] = useState(false);
    const [reviewing, setReviewing] = useState(false);
    const [saved, setSaved] = useState<PurchaseReceiptSaveResult | null>(null);
    const [printingAll, setPrintingAll] = useState(false);
    const [vendorDialogOpen, setVendorDialogOpen] = useState(false);
    const [categoryDialogOpen, setCategoryDialogOpen] = useState(false);
    const grossRef = useRef<HTMLInputElement>(null);

    const invoiceCheck = usePurchaseReceiptInvoiceCheck(receiptId ? null : header.vendorId, header.supplierInvoiceNo);

    // The entry panel of an open receipt survives a reload (per receipt, this browser): the next piece starts from it.
    // Loaded while rendering when the receipt changes (React's "reset state on a key change" pattern, no effect).
    const [loadedPanelKey, setLoadedPanelKey] = useState<string | null>(null);
    if (panelKey && panelKey !== loadedPanelKey) {
        setLoadedPanelKey(panelKey);
        const stored = readJson<LineDraft>(panelKey);
        // Always a fresh line key: the stored one may belong to a piece saved just before the reload.
        setPanel(stored ? { ...stored, uid: uid() } : emptyLine());
        setEditingId(null);
        setPanelBeforeEdit(null);
        setPanelErrors([]);
    }
    useEffect(() => {
        if (!panelKey || editingId) return;
        const t = setTimeout(() => localStorage.setItem(panelKey, JSON.stringify(panel)), 300);
        return () => clearTimeout(t);
    }, [panel, panelKey, editingId]);
    useEffect(() => {
        localStorage.setItem(AUTO_PRINT_KEY, autoPrint ? "1" : "0");
    }, [autoPrint]);
    useEffect(() => {
        if (isOpen) setTimeout(() => grossRef.current?.focus(), 0);
    }, [isOpen, receiptId]);

    // ── Panel field changes (with the Stock → New prefills) ─────────────────
    const setP = <K extends keyof LineDraft>(key: K, value: LineDraft[K]) => setPanel((p) => ({ ...p, [key]: value }));

    const prefillMetalRate = (p: LineDraft, kt: string): LineDraft => {
        // OM3: an old-metal piece costs what was paid for it per gram (the purchase value x its weight share), editable.
        const suggested = receipt?.oldMetal?.suggestedRatePerGram;
        if (suggested && suggested > 0) return { ...p, purchaseGoldRate: String(suggested) };
        const row = kt ? rateFor(rates, kt) : null;
        return { ...p, purchaseGoldRate: row ? String(row.rate ?? "") : "" };
    };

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

    /** Individual piece: quantity 1, HUID allowed. Bulk item: quantity shown, weights are batch totals, no HUID.
     *  Not changeable while editing a saved line (its tag and batch were made for that type). */
    const setItemType = (bulk: boolean) => setPanel((x) => (x.isBulkItem === bulk || editingId ? x : {
        ...x,
        isBulkItem: bulk,
        quantity: bulk ? "" : "1",
        huid: bulk ? "" : x.huid,
    }));

    const toggleStone = () => setPanel((p) => p.showStone
        ? { ...p, showStone: false, stoneName: "", stoneWeight: "", stonePrice: "", purchaseStonePrice: "" }
        : { ...p, showStone: true });

    const toggleDiamond = () => setPanel((p) => p.metal === "Diamond" ? p : p.showDiamond
        ? { ...p, showDiamond: false, diamondCarat: "", dPurityId: "", purchaseDiamondRate: "", clarity: "", color: "", cut: "", shape: "" }
        : { ...p, showDiamond: true });

    const { data: categoryItemNames = [] } = useCategoryItemNames(panel.category);
    const itemOptions = useMemo(() => {
        const names: string[] = panel.category ? categoryItemNames : stockItems.filter(Boolean);
        return names.map((n) => ({ value: n, label: n }));
    }, [panel.category, categoryItemNames, stockItems]);

    const panelComputed = useMemo(() => computeLine(panel, rates), [panel, rates]);
    const editingLine = editingId ? lines.find((l) => l.stockEntryId === editingId) ?? null : null;

    // ── Start the receipt ───────────────────────────────────────────────────
    const todayIso = (() => {
        const d = new Date();
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    })();
    const receivedIsPast = !!header.receivedDate && header.receivedDate < todayIso;
    const setH = <K extends keyof HeaderDraft>(key: K, value: HeaderDraft[K]) => setHeader((h) => ({ ...h, [key]: value }));
    const startErrors = [
        !header.vendorId && "Vendor",
        !header.shopId && "Receiving shop",
        !header.supplierInvoiceNo.trim() && "Invoice no",
        !header.supplierInvoiceDate && "Invoice date",
        invoiceCheck.data?.exists && `Invoice already ${invoiceCheck.data.receiptStatus === "Open" ? "being received" : "received"} as ${invoiceCheck.data.receiptNo}`,
    ].filter(Boolean) as string[];

    const goToReceipt = (id: number | null) => {
        setSaved(null);
        setSearchParams(id ? { receipt: String(id) } : {});
    };

    const startReceipt = async () => {
        if (startErrors.length > 0 || openMutation.isPending) return;
        try {
            const detail = await openMutation.mutateAsync({
                clientRequestId: openRequestId,
                vendorId: header.vendorId!,
                shopId: header.shopId!,
                supplierInvoiceNo: header.supplierInvoiceNo.trim(),
                supplierInvoiceDate: header.supplierInvoiceDate!,
                receivedDate: receivedIsPast ? header.receivedDate! : undefined,
                remarks: header.remarks.trim() || undefined,
            });
            // The old screen's unsaved browser draft is replaced by this server receipt.
            localStorage.removeItem(oldDraftKey);
            setOldDraft(null);
            setOpenRequestId(uid());
            toast.success(`${detail.receiptNo} started. Weigh the first piece.`);
            goToReceipt(detail.id);
        } catch (err) {
            toast.error(errorMessages(err, "The receipt could not be started. Try again.").join(" · "));
            invoiceCheck.refetch();
        }
    };

    // ── Save one item (add or edit), then print its tag ─────────────────────
    const submit = async (copyForNextPiece: boolean) => {
        if (!receipt || !isOpen || busy) return;
        if (num(panel.grossWeight) <= 0 && !isMrp(panel.pricingModel)) {
            toast.error("Enter the gross weight");
            grossRef.current?.focus();
            return;
        }
        if (panelComputed.errors.length > 0) {
            setPanelErrors([]);
            toast.error(`Fix the item: ${panelComputed.errors.join(", ")}`);
            return;
        }
        const snap = panel;
        const editing = editingId;
        // Opened now, inside the key press / click, so the pop-up blocker allows it; filled once the tag exists.
        const win = autoPrint ? openTagPrintWindow() : null;
        if (autoPrint && !win) toast.error("Popup blocked: allow popups for this site so tags print automatically.");
        setBusy(true);
        setPanelErrors([]);
        try {
            const res = editing
                ? await updateMutation.mutateAsync({ receiptId: receipt.id, stockEntryId: editing, line: toRequestLine(snap) })
                : await addMutation.mutateAsync({ receiptId: receipt.id, lineKey: snap.uid, line: toRequestLine(snap) });
            const id = res.line.stockEntryId;
            setLastSavedId(id);
            if (editing) {
                setEditingId(null);
                setPanel(panelBeforeEdit ?? copyForNext(snap));
                setPanelBeforeEdit(null);
            } else {
                setPanel(copyForNextPiece ? copyForNext(snap) : withHsn({ ...emptyLine(), category: snap.category, metal: snap.metal, caratOrKT: snap.caratOrKT, purchaseGoldRate: snap.purchaseGoldRate }));
            }
            if (res.alreadySaved) toast.error(`This piece was already saved as tag ${res.line.tagNumber} (an earlier click). Check it in the list.`);
            else toast.success(`${editing ? "Updated" : "Saved"} · tag ${res.line.tagNumber}`);

            if (win) {
                const r = await printTagsInWindow(win, [res.line.itemId]);
                if (r.printed > 0) setReprint((s) => { const n = new Set(s); n.delete(id); return n; });
                else {
                    toast.error(`Tag ${res.line.tagNumber} could not be loaded for printing. Use 🖨 on its row.`);
                    setReprint((s) => new Set(s).add(id));
                }
            } else {
                // Not printed now: flag it so the receiver prints it before the piece leaves the counter.
                setReprint((s) => new Set(s).add(id));
            }
        } catch (err) {
            win?.close();
            const msgs = errorMessages(err, "Saving failed. Nothing was saved; press Enter to try again.");
            setPanelErrors(msgs);
            toast.error(msgs[0]);
        } finally {
            setBusy(false);
            setTimeout(() => grossRef.current?.focus(), 0);
        }
    };

    const onPanelKeyDown = (e: React.KeyboardEvent) => {
        if (e.key !== "Enter") return;
        e.preventDefault();
        // Enter = save and keep the details for the next piece (the usual case: many similar pieces).
        // Ctrl+Enter = save and start a different item.
        submit(!(e.ctrlKey || e.metaKey));
    };

    const editLine = (l: PurchaseReceiptDetailLine) => {
        if (!editingId) setPanelBeforeEdit(panel);
        setPanel(lineToDraft(l));
        setEditingId(l.stockEntryId);
        setPanelErrors([]);
        setTimeout(() => grossRef.current?.focus(), 0);
    };

    const cancelEdit = () => {
        setEditingId(null);
        setPanel(panelBeforeEdit ?? emptyLine());
        setPanelBeforeEdit(null);
        setPanelErrors([]);
    };

    const copyLine = (l: PurchaseReceiptDetailLine) => {
        if (editingId) cancelEdit();
        setPanel(copyForNext(lineToDraft(l)));
        setTimeout(() => grossRef.current?.focus(), 0);
    };

    const deleteLine = async (l: PurchaseReceiptDetailLine) => {
        // Two clicks on the same button (no dialog): the first arms it for a few seconds.
        if (confirmDeleteId !== l.stockEntryId) {
            setConfirmDeleteId(l.stockEntryId);
            setTimeout(() => setConfirmDeleteId((c) => (c === l.stockEntryId ? null : c)), 4000);
            return;
        }
        setConfirmDeleteId(null);
        try {
            await deleteMutation.mutateAsync({ receiptId: receipt!.id, stockEntryId: l.stockEntryId });
            if (editingId === l.stockEntryId) cancelEdit();
            toast.success(`Tag ${l.tagNumber} deleted. Remove that tag from the piece.`);
        } catch (err) {
            toast.error(errorMessages(err, "Delete failed. Nothing was deleted.").join(" · "));
        }
    };

    const printOne = async (l: PurchaseReceiptDetailLine) => {
        setPrintingId(l.stockEntryId);
        try {
            const { printed, blocked } = await printTags([l.itemId]);
            if (blocked) toast.error("Popup blocked. Please allow popups for this site.");
            else if (printed === 0) toast.error(`Tag ${l.tagNumber} could not be loaded`);
            else setReprint((s) => { const n = new Set(s); n.delete(l.stockEntryId); return n; });
        } finally {
            setPrintingId(null);
        }
    };

    const printMany = async (which: PurchaseReceiptDetailLine[]) => {
        setPrintingAll(true);
        try {
            const { printed, failed, blocked } = await printTags(which.map((l) => l.itemId));
            if (blocked) toast.error("Popup blocked. Please allow popups for this site.");
            else {
                if (failed > 0) toast.error(`${failed} tag(s) could not be loaded; ${printed} sent to print`);
                const ids = new Set(which.map((l) => l.stockEntryId));
                setReprint((s) => new Set([...s].filter((x) => !ids.has(x))));
            }
        } finally {
            setPrintingAll(false);
        }
    };

    // ── Header corrections while open ───────────────────────────────────────
    const saveHeader = async () => {
        if (!receipt || !headerEdit) return;
        if (!headerEdit.invoiceNo.trim() || !headerEdit.invoiceDate) {
            toast.error("Invoice no and invoice date are required");
            return;
        }
        try {
            await headerMutation.mutateAsync({
                receiptId: receipt.id,
                supplierInvoiceNo: headerEdit.invoiceNo.trim(),
                supplierInvoiceDate: headerEdit.invoiceDate,
                remarks: headerEdit.remarks.trim() || undefined,
            });
            setHeaderEdit(null);
            toast.success("Invoice details updated");
        } catch (err) {
            toast.error(errorMessages(err, "Update failed.").join(" · "));
        }
    };

    const discardReceipt = async () => {
        if (!receipt) return;
        try {
            await discardMutation.mutateAsync(receipt.id);
            if (panelKey) localStorage.removeItem(panelKey);
            toast.success(`${receipt.receiptNo} discarded`);
            setHeader(emptyHeader(receipt.vendorId, receipt.shopId));
            goToReceipt(null);
        } catch (err) {
            toast.error(errorMessages(err, "Discard failed.").join(" · "));
        }
    };

    // ── Totals from the saved items ─────────────────────────────────────────
    const totals = useMemo(() => {
        const amount = roundMoney(lines.reduce((s, l) => s + (l.purchaseAmount ?? 0), 0));
        const tax = roundMoney(num(taxAmount));
        return {
            pieces: lines.reduce((s, l) => s + l.quantity, 0),
            gross: Number(lines.reduce((s, l) => s + l.grossWeight, 0).toFixed(3)),
            net: Number(lines.reduce((s, l) => s + l.netWeight, 0).toFixed(3)),
            pure: Number(lines.reduce((s, l) => s + l.pureWeight, 0).toFixed(3)),
            carat: Number(lines.reduce((s, l) => s + l.diamondCarat, 0).toFixed(3)),
            stone: Number(lines.reduce((s, l) => s + l.stoneWeight, 0).toFixed(3)),
            amount,
            tax,
            total: roundMoney(amount + tax),
        };
    }, [lines, taxAmount]);
    const notPrinted = lines.filter((l) => reprint.has(l.stockEntryId));

    // ── Finish ──────────────────────────────────────────────────────────────
    const finish = async () => {
        if (!receipt) return;
        setFinishErrors([]);
        try {
            const result = await completeMutation.mutateAsync({ receiptId: receipt.id, invoiceTaxAmount: optNum(taxAmount) });
            if (panelKey) localStorage.removeItem(panelKey);
            setReviewing(false);
            setSaved(result);
            setTaxAmount("");
            toast.success(`${result.receiptNo} finished`);
        } catch (err) {
            setReviewing(false);
            const msgs = errorMessages(err, "Finishing failed. Nothing changed; try again.");
            setFinishErrors(msgs);
            toast.error(msgs[0]);
        }
    };

    const startNew = () => {
        setHeader(emptyHeader(receipt?.vendorId ?? header.vendorId, receipt?.shopId ?? header.shopId));
        setReprint(new Set());
        goToReceipt(null);
    };

    // ── After finishing ─────────────────────────────────────────────────────
    if (saved) {
        return (
            <div className="min-h-screen bg-gray-50">
                <PageHeader title="Receive Stock" icon={<PackagePlus className="h-6 w-6" />} backUrl="/admin/stock" />
                <div className="max-w-3xl mx-auto p-6">
                    <div className="bg-white border rounded-md p-6 space-y-4">
                        <h2 className="text-xl font-semibold">{saved.alreadySaved ? "Already finished" : "Finished"}: {saved.receiptNo}</h2>
                        <p className="text-sm text-gray-600">
                            {saved.calcPieces} piece(s) in {saved.lines.length} line(s), purchase amount {money(saved.calcAmount)}.
                        </p>
                        <p className="text-sm font-medium text-green-800 bg-green-50 border border-green-200 rounded-md px-3 py-2">
                            All items are Available for sale. No Sale Approval step is needed.
                        </p>
                        <div className="flex flex-wrap gap-2">
                            <Button variant="outline" onClick={() => navigate(`/admin/purchase-receipts/${saved.id}`)}>View receipt</Button>
                            <Button onClick={startNew}>New receipt</Button>
                        </div>
                    </div>
                </div>
            </div>
        );
    }

    // ── A receipt in the URL that is loading, missing or already finished ───
    if (receiptId && receiptLoading) return <div className="p-6"><Loader2 className="h-5 w-5 animate-spin" /></div>;
    if (receiptId && (receiptError || !receipt)) {
        return (
            <div className="p-6 space-y-3 text-sm">
                <p className="text-red-600">Purchase receipt not found. It may have been discarded.</p>
                <Button variant="outline" onClick={() => goToReceipt(null)}>New receipt</Button>
            </div>
        );
    }
    if (receipt && !isOpen) {
        return (
            <div className="min-h-screen bg-gray-50">
                <PageHeader title="Receive Stock" icon={<PackagePlus className="h-6 w-6" />} backUrl="/admin/stock" />
                <div className="max-w-3xl mx-auto p-6">
                    <div className="bg-white border rounded-md p-6 space-y-4 text-sm">
                        <p><b>{receipt.receiptNo}</b> is already finished. Its items can be changed in Stock → Edit.</p>
                        <div className="flex gap-2">
                            <Button variant="outline" onClick={() => navigate(`/admin/purchase-receipts/${receipt.id}`)}>View receipt</Button>
                            <Button onClick={startNew}>New receipt</Button>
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
        const row = p.caratOrKT ? rateFor(rates, p.caratOrKT) : null;
        return row && p.purchaseGoldRate !== "" && num(p.purchaseGoldRate) === num(row.rate)
            ? <span className="text-[11px] text-amber-700">= today's selling rate</span> : null;
    })();
    const vendorName = receipt?.vendorName ?? vendors.find((v) => v.id === header.vendorId)?.name;
    const shopName = receipt?.shopName ?? shops.find((s) => s.id === header.shopId)?.name;
    const oldDraftLines = Array.isArray(oldDraft?.lines) ? oldDraft!.lines!.length : 0;

    return (
        <div className="min-h-screen bg-gray-50">
            <PageHeader
                title={receipt ? `Receive Stock · ${receipt.receiptNo}` : "Receive Stock"}
                subtitle={receipt ? `${receipt.vendorName ?? "Vendor"} · invoice ${receipt.supplierInvoiceNo} · being received` : "Supplier purchase"}
                icon={<PackagePlus className="h-6 w-6" />}
                backUrl="/admin/stock"
                fullWidth
                rightActions={
                    <div className="flex gap-2">
                        <Button variant="outline" onClick={() => navigate("/admin/purchase-receipts")}>Purchase Receipts</Button>
                        {receipt && lines.length === 0 && (
                            <Button variant="outline" onClick={discardReceipt} disabled={discardMutation.isPending} title="Remove this empty receipt (e.g. wrong vendor)">
                                Discard receipt
                            </Button>
                        )}
                    </div>
                }
            />

            <div className="p-4 md:p-6 space-y-4">
                {/* ── Header ── */}
                {!receipt ? (
                    <div className="bg-white border rounded-md p-4 space-y-3">
                        {openReceipts.length > 0 && (
                            <div className="text-sm bg-amber-50 border border-amber-200 rounded-md px-3 py-2 flex flex-wrap items-center gap-2">
                                <span className="text-amber-800">Still being received:</span>
                                {openReceipts.map((r) => (
                                    <Button key={r.id} size="sm" variant="outline" onClick={() => goToReceipt(r.id)}>
                                        Continue {r.receiptNo} · {r.vendorName} · {r.supplierInvoiceNo} · {r.lineCount} item(s)
                                    </Button>
                                ))}
                            </div>
                        )}
                        {oldDraftLines > 0 && (
                            <div className="text-sm bg-gray-50 border rounded-md px-3 py-2 flex flex-wrap items-center gap-2">
                                <span>
                                    An unsaved draft from the earlier screen has <b>{oldDraftLines}</b> item(s). Those items were never saved and have
                                    no tags: its invoice details are filled in below; enter the items again after starting.
                                </span>
                                <Button size="sm" variant="ghost" onClick={() => { localStorage.removeItem(oldDraftKey); setOldDraft(null); setHeader(emptyHeader(header.vendorId, header.shopId)); }}>
                                    Discard old draft
                                </Button>
                            </div>
                        )}
                        <div className="grid grid-cols-1 md:grid-cols-6 gap-3 items-end">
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
                                    invoiceCheck.data.receiptStatus === "Open" ? (
                                        <p className="text-xs text-amber-700">
                                            Being received:{" "}
                                            <button type="button" className="underline" onClick={() => goToReceipt(invoiceCheck.data!.receiptId)}>
                                                continue {invoiceCheck.data.receiptNo}
                                            </button>
                                        </p>
                                    ) : (
                                        <p className="text-xs text-red-600">
                                            Already received:{" "}
                                            <button type="button" className="underline" onClick={() => navigate(`/admin/purchase-receipts/${invoiceCheck.data!.receiptId}`)}>
                                                {invoiceCheck.data.receiptNo}
                                            </button>
                                        </p>
                                    )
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
                                <DateInput
                                    value={header.receivedDate ?? todayIso}
                                    max={todayIso}
                                    onValueChange={(v) => setH("receivedDate", !v || v === todayIso ? null : v)}
                                />
                            </Field>
                            <Field label="Remarks"><Input value={header.remarks} maxLength={500} onChange={(e) => setH("remarks", e.target.value)} /></Field>
                        </div>
                        <div className="flex flex-wrap items-center justify-end gap-3">
                            {startErrors.length > 0 && (header.vendorId || header.supplierInvoiceNo) && (
                                <span className="text-xs text-red-600">Needed: {startErrors.join(" · ")}</span>
                            )}
                            <Button onClick={startReceipt} disabled={startErrors.length > 0 || openMutation.isPending}>
                                {openMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <Play className="h-4 w-4 mr-2" />}
                                Start receipt
                            </Button>
                        </div>
                        <p className="text-xs text-gray-500">
                            After starting, each piece is saved and its tag printed as soon as you press Enter, so every piece is tagged while
                            it is on the scale. The items become available for sale when you finish the receipt.
                        </p>
                    </div>
                ) : (
                    <div className="bg-white border rounded-md p-4 space-y-3">
                        <div className="grid grid-cols-2 md:grid-cols-6 gap-3 items-end">
                            <Field label="Vendor"><ReadOnly value={vendorName ?? "–"} /></Field>
                            <Field label="Receiving shop"><ReadOnly value={shopName ?? "–"} /></Field>
                            {headerEdit ? (
                                <>
                                    <Field label="Invoice no *">
                                        <Input value={headerEdit.invoiceNo} maxLength={100} onChange={(e) => setHeaderEdit({ ...headerEdit, invoiceNo: e.target.value })} />
                                    </Field>
                                    <Field label="Invoice date *">
                                        <DateInput value={headerEdit.invoiceDate} onValueChange={(v) => setHeaderEdit({ ...headerEdit, invoiceDate: v })} />
                                    </Field>
                                    <Field label="Remarks">
                                        <Input value={headerEdit.remarks} maxLength={500} onChange={(e) => setHeaderEdit({ ...headerEdit, remarks: e.target.value })} />
                                    </Field>
                                    <div className="flex gap-2">
                                        <Button size="sm" onClick={saveHeader} disabled={headerMutation.isPending}>Save</Button>
                                        <Button size="sm" variant="ghost" onClick={() => setHeaderEdit(null)}>Cancel</Button>
                                    </div>
                                </>
                            ) : (
                                <>
                                    <Field label={receipt.oldMetal ? "Old metal purchase" : "Invoice no"}><ReadOnly value={receipt.supplierInvoiceNo} /></Field>
                                    <Field label={receipt.oldMetal ? "Purchase date" : "Invoice date"}><ReadOnly value={isoDay(receipt.supplierInvoiceDate) ?? "–"} /></Field>
                                    <Field label="Received"><ReadOnly value={isoDay(receipt.receivedDate) ?? "–"} /></Field>
                                    {!receipt.oldMetal && <div>
                                        <Button size="sm" variant="ghost" onClick={() => setHeaderEdit({
                                            invoiceNo: receipt.supplierInvoiceNo,
                                            invoiceDate: isoDay(receipt.supplierInvoiceDate),
                                            remarks: receipt.remarks ?? "",
                                        })}>
                                            <Pencil className="h-3 w-3 mr-1" />Edit invoice details
                                        </Button>
                                    </div>}
                                </>
                            )}
                        </div>
                        {receipt.oldMetal && (() => {
                            const om = receipt.oldMetal;
                            const over = totals.gross > om.remainingGrossWeight;
                            return (
                                <div className={`text-sm rounded-md border px-3 py-2 ${over ? "bg-red-50 border-red-200 text-red-800" : "bg-amber-50 border-amber-200 text-amber-900"}`}>
                                    Old metal from <b>{om.customerName ?? "customer"}</b> ·{" "}
                                    <button type="button" className="underline" onClick={() => navigate(`/admin/old-metal/${om.purchaseId}`)}>{om.purchaseNo}</button>
                                    {" "}· {om.metalType}{om.purity ? ` ${om.purity}` : ""} · left in shop <b>{fmt3(om.remainingGrossWeight)} g</b> gross
                                    {" "}· suggested purchase rate {om.suggestedRatePerGram.toLocaleString("en-IN")}/g (what was paid per gram).
                                    {over
                                        ? <div className="font-semibold mt-1">The items weigh {fmt3(totals.gross)} g, more than the {fmt3(om.remainingGrossWeight)} g left. Finish will be refused.</div>
                                        : <div className="text-xs mt-1">Tag and price each piece like any new item. When you finish, their weight is taken off this purchase.</div>}
                                </div>
                            );
                        })()}
                        <div className="grid grid-cols-3 md:grid-cols-7 gap-3">
                            <Field label="Pieces"><ReadOnly value={String(totals.pieces)} /></Field>
                            <Field label="Gross (g)"><ReadOnly value={fmt3(totals.gross)} /></Field>
                            <Field label="Net (g)"><ReadOnly value={fmt3(totals.net)} /></Field>
                            <Field label="Pure (g)"><ReadOnly value={fmt3(totals.pure)} /></Field>
                            <Field label="Dia ct"><ReadOnly value={fmt3(totals.carat)} /></Field>
                            <Field label="Stone (g)"><ReadOnly value={fmt3(totals.stone)} /></Field>
                            <Field label="Taxable amount"><ReadOnly value={money(totals.amount)} /></Field>
                        </div>
                    </div>
                )}

                {/* ── Item entry: only on an open receipt ── */}
                {receipt && isOpen && (
                    <div className={`bg-white border rounded-md p-4 space-y-3 ${editingId ? "border-yellow-400 ring-1 ring-yellow-300" : ""}`} onKeyDown={onPanelKeyDown}>
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                            <h2 className="text-sm font-semibold text-gray-700">
                                {editingLine ? <>Edit item · tag <span className="font-mono">{editingLine.tagNumber}</span></> : `Item ${lines.length + 1}`}
                            </h2>
                            <div className="inline-flex rounded-md border overflow-hidden" role="group" aria-label="Item type">
                                <button type="button" onClick={() => setItemType(false)} disabled={!!editingId}
                                    className={`px-3 py-1 text-sm ${!p.isBulkItem ? "bg-yellow-400 font-semibold" : "bg-white text-gray-600"}`}>
                                    Individual piece
                                </button>
                                <button type="button" onClick={() => setItemType(true)} disabled={!!editingId}
                                    className={`px-3 py-1 text-sm border-l ${p.isBulkItem ? "bg-yellow-400 font-semibold" : "bg-white text-gray-600"}`}>
                                    Bulk item
                                </button>
                            </div>
                            <label className="flex items-center gap-2 text-sm cursor-pointer select-none ml-auto" title="Print the tag as soon as the item is saved">
                                <Switch checked={autoPrint} onCheckedChange={setAutoPrint} aria-label="Print tag on save" />
                                <Printer className="h-4 w-4" /> Print tag on save
                            </label>
                            {editingId && <Button variant="ghost" size="sm" onClick={cancelEdit}>Cancel edit</Button>}
                        </div>
                        <div className="flex flex-wrap items-end gap-x-3 gap-y-2">
                            <Field
                                label={<>Category *{categoriesWithoutCode > 0 && (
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
                                <WeightInput inputRef={grossRef} value={p.grossWeight} onChange={(v) => setP("grossWeight", v)} disabled={busy} />
                            </Field>
                            {p.isBulkItem ? (
                                <Field label="Qty (pcs) *" className="w-20">
                                    <Input value={p.quantity} inputMode="numeric" disabled={!!editingId}
                                        title={editingId ? "The quantity of a saved bulk item cannot change. Delete it and add it again." : undefined}
                                        onChange={(e) => setP("quantity", e.target.value.replace(/\D/g, ""))} />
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
                        {panelErrors.length > 0 && <p className="text-sm text-red-600">{panelErrors.join(" · ")}</p>}
                        <div className="flex flex-wrap gap-2 justify-end items-center">
                            {busy && <span className="text-sm text-gray-500 flex items-center"><Loader2 className="h-4 w-4 animate-spin mr-1" />Saving…</span>}
                            {editingId ? (
                                <Button type="button" onClick={() => submit(true)} disabled={busy}>
                                    <Save className="h-4 w-4 mr-2" />Update item{autoPrint ? " & reprint tag" : ""} ⏎
                                </Button>
                            ) : (
                                <>
                                    <Button type="button" variant="outline" onClick={() => submit(false)} disabled={busy}>
                                        Save, next different item Ctrl+⏎
                                    </Button>
                                    <Button type="button" onClick={() => submit(true)} disabled={busy}>
                                        <Save className="h-4 w-4 mr-2" />Save{autoPrint ? " & print tag" : ""}, next same item ⏎
                                    </Button>
                                </>
                            )}
                        </div>
                    </div>
                )}

                {/* ── Saved items ── */}
                {receipt && (
                    <div className="bg-white border rounded-md p-4 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <h2 className="text-sm font-semibold text-gray-700">Saved items ({lines.length})</h2>
                            <div className="flex gap-2">
                                {notPrinted.length > 0 && (
                                    <Button size="sm" variant="outline" className="border-amber-500 text-amber-800" onClick={() => printMany(notPrinted)} disabled={printingAll}>
                                        <Printer className="h-4 w-4 mr-1" />Print {notPrinted.length} unprinted
                                    </Button>
                                )}
                                {lines.length > 0 && (
                                    <Button size="sm" variant="outline" onClick={() => printMany(lines)} disabled={printingAll}>
                                        {printingAll ? <Loader2 className="h-4 w-4 animate-spin mr-1" /> : <Printer className="h-4 w-4 mr-1" />}Print all tags
                                    </Button>
                                )}
                            </div>
                        </div>
                        {lines.length === 0 ? (
                            <p className="text-sm text-gray-500">No items yet. Weigh the first piece and press Enter.</p>
                        ) : (
                            <div className="overflow-x-auto">
                                <table className="w-full text-sm">
                                    <thead className="text-left text-xs text-gray-500 border-b">
                                        <tr>
                                            <th className="py-1 pr-2">#</th><th className="pr-2">Tag</th><th className="pr-2">Category</th><th className="pr-2">Item</th><th className="pr-2">Metal/KT</th>
                                            <th className="pr-2 text-right">Qty</th><th className="pr-2 text-right">Gross</th><th className="pr-2 text-right">Net</th>
                                            <th className="pr-2 text-right">Pure</th><th className="pr-2 text-right">Dia ct</th><th className="pr-2 text-right">Stone (g)</th>
                                            <th className="pr-2">HUID</th><th className="pr-2">Website</th>
                                            <th className="pr-2 text-right">Amount</th><th></th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {/* Newest first: the piece just tagged is at the top. */}
                                        {[...lines].reverse().map((l) => {
                                            const n = lines.indexOf(l) + 1;
                                            const needsPrint = reprint.has(l.stockEntryId);
                                            return (
                                                <tr key={l.stockEntryId}
                                                    className={`border-b ${editingId === l.stockEntryId ? "bg-yellow-50" : lastSavedId === l.stockEntryId ? "bg-green-50" : ""}`}>
                                                    <td className="py-1 pr-2">{n}</td>
                                                    <td className="pr-2 font-mono whitespace-nowrap">
                                                        {l.tagNumber}
                                                        {needsPrint && <span className="ml-1 text-[11px] font-sans text-amber-700" title="This tag has not been printed since it was saved or edited">print!</span>}
                                                    </td>
                                                    <td className="pr-2">{categoryOptions.find((o) => o.value === l.category)?.label ?? l.category}</td>
                                                    <td className="pr-2">{l.itemName}</td>
                                                    <td className="pr-2">{l.metal} {l.metal === "Others" ? "" : l.caratOrKT}</td>
                                                    <td className="pr-2 text-right">{l.quantity}{l.isBulkItem && <span className="text-gray-400"> bulk</span>}</td>
                                                    <td className="pr-2 text-right">{fmt3(l.grossWeight)}</td>
                                                    <td className="pr-2 text-right">{fmt3(l.netWeight)}</td>
                                                    <td className="pr-2 text-right">{fmt3(l.pureWeight)}</td>
                                                    <td className="pr-2 text-right">{l.diamondCarat > 0 ? fmt3(l.diamondCarat) : "–"}</td>
                                                    <td className="pr-2 text-right">{l.stoneWeight > 0 ? fmt3(l.stoneWeight) : "–"}</td>
                                                    <td className="pr-2">{l.huid || "–"}</td>
                                                    <td className="pr-2">
                                                        {l.showOnWebsite ? <span className="text-green-700 font-medium">Shown</span> : <span className="text-gray-500">Hidden</span>}
                                                    </td>
                                                    <td className="pr-2 text-right">{money(l.purchaseAmount ?? 0)}</td>
                                                    <td className="whitespace-nowrap text-right">
                                                        <Button variant="ghost" size="icon" title="Print tag" onClick={() => printOne(l)} disabled={printingId === l.stockEntryId}>
                                                            {printingId === l.stockEntryId ? <Loader2 className="h-4 w-4 animate-spin" /> : <Printer className={`h-4 w-4 ${needsPrint ? "text-amber-600" : ""}`} />}
                                                        </Button>
                                                        <Button variant="ghost" size="icon" title="Edit" onClick={() => editLine(l)} disabled={busy}><Pencil className="h-4 w-4" /></Button>
                                                        <Button variant="ghost" size="icon" title="Copy as the next piece" onClick={() => copyLine(l)} disabled={busy}><Copy className="h-4 w-4" /></Button>
                                                        {confirmDeleteId === l.stockEntryId ? (
                                                            <Button variant="destructive" size="sm" onClick={() => deleteLine(l)} disabled={deleteMutation.isPending}>Delete {l.tagNumber}?</Button>
                                                        ) : (
                                                            <Button variant="ghost" size="icon" title="Delete" onClick={() => deleteLine(l)} disabled={busy}><Trash2 className="h-4 w-4" /></Button>
                                                        )}
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </div>
                )}

                {/* ── Finish ── */}
                {receipt && isOpen && (
                    <div className="bg-white border rounded-md p-4 space-y-2">
                        <h2 className="text-sm font-semibold text-gray-700">Finish receipt</h2>
                        <div className="flex flex-wrap items-end gap-3">
                            <Field label="Tax (from invoice)" className="w-40">
                                <Input value={taxAmount} placeholder="0.00" onChange={(e) => setTaxAmount(decimalInput(e.target.value, 2))} />
                            </Field>
                            <p className="text-sm pb-2">
                                <b>{totals.pieces}</b> pcs · Gross <b>{fmt3(totals.gross)}</b> · Net <b>{fmt3(totals.net)}</b> · Pure <b>{fmt3(totals.pure)}</b> ·
                                Dia <b>{fmt3(totals.carat)}</b> ct · Stone <b>{fmt3(totals.stone)}</b> g · Taxable <b>{money(totals.amount)}</b> · Tax <b>{money(totals.tax)}</b> · Invoice total <b>{money(totals.total)}</b>
                            </p>
                        </div>
                        {finishErrors.map((m, i) => <p key={i} className="text-sm text-red-600">{m}</p>)}
                        {notPrinted.length > 0 && (
                            <p className="text-xs text-amber-700">{notPrinted.length} tag(s) not printed yet: {notPrinted.map((l) => l.tagNumber).join(", ")}</p>
                        )}
                        <div className="flex justify-end">
                            <Button onClick={() => setReviewing(true)} disabled={lines.length === 0 || busy || !!editingId}>
                                <CheckCircle className="h-4 w-4 mr-2" />Review &amp; finish
                            </Button>
                        </div>
                    </div>
                )}
            </div>

            {/* Quick-add dialogs: outside the item panel, so Enter inside a dialog never reaches the panel's Enter handler. */}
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
            {reviewing && receipt && (
                <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
                    <div className="bg-white rounded-md shadow-lg max-w-2xl w-full p-5 space-y-3 max-h-[90vh] overflow-y-auto">
                        <h2 className="text-lg font-semibold">Finish {receipt.receiptNo}</h2>
                        <div className="text-sm space-y-1">
                            <div>Vendor: <b>{vendorName}</b> · Invoice <b>{receipt.supplierInvoiceNo}</b> ({isoDay(receipt.supplierInvoiceDate)})</div>
                            <div>Receiving shop: <b>{shopName}</b> · Received <b>{isoDay(receipt.receivedDate)}</b></div>
                            <div>{lines.length} line(s), {totals.pieces} piece(s) · Gross {fmt3(totals.gross)} · Net {fmt3(totals.net)} · Pure {fmt3(totals.pure)} · Dia {fmt3(totals.carat)} ct · Stone {fmt3(totals.stone)} g</div>
                            <div>Taxable amount: <b>{money(totals.amount)}</b> · Tax (entered): <b>{money(totals.tax)}</b> · Invoice total: <b>{money(totals.total)}</b></div>
                            <div>Show on website: <b>{lines.filter((l) => l.showOnWebsite).length}</b> of {lines.length} line(s)</div>
                        </div>
                        {notPrinted.length > 0 && (
                            <p className="text-sm text-amber-700">{notPrinted.length} tag(s) were not printed: {notPrinted.map((l) => l.tagNumber).join(", ")}.</p>
                        )}
                        <p className="text-sm text-gray-700">
                            Finishing makes <b>all {lines.length} line(s) Available for sale immediately</b>
                            {lines.some((l) => l.showOnWebsite) && <> and the ones marked Show on website can appear on the website</>}.
                            After this, items are changed in Stock → Edit.
                        </p>
                        <div className="flex justify-end gap-2">
                            <Button variant="outline" onClick={() => setReviewing(false)} disabled={completeMutation.isPending}>Back</Button>
                            <Button onClick={finish} disabled={completeMutation.isPending}>
                                {completeMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <CheckCircle className="h-4 w-4 mr-2" />}
                                Finish receipt
                            </Button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default ReceiveStock;
