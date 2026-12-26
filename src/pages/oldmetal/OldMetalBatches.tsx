// Melting batches (JRS docs/OldMetal/MELTING_PLAN.md):
//  - the Melting tab of Stock → Old Metal (list, filters, totals);
//  - Send for melting: one shop and one metal; scan or tick old stock, tick customer old metal; Save = it has left the shop;
//  - batch detail: what went, print the note, "What came back?" (fine metal, money or both), Admin cancel.
// The server decides what is allowed.
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { format, startOfMonth, subYears } from "date-fns";
import { ArrowLeft, Ban, CheckCircle, Eye, Flame, Loader2, Plus, Printer, ScanLine, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { DateInput } from "@/components/ui/DatePicker";
import { SearchableSelect } from "@/components/ui/SearchableSelect";
import { PageHeader } from "@/components/ui/PageHeader";
import { CommonTable, type Column } from "@/components/ui/table";
import { toast } from "@/components/ui/toast";
import { useAuth } from "@/contexts/AuthContext";
import { useShops } from "@/hooks/useShop";
import { useAllVendors } from "@/hooks/useVendor";
import { grams, oldMetalError, rupees } from "@/hooks/useOldMetal";
import {
    BATCH_STATUS_CLASS, BATCH_STATUS_LABEL, canManageOldMetal, openOldMetalBatchPrint,
    useCancelOldMetalBatch, useCreateOldMetalBatch, useOldMetalBatch, useOldMetalBatchCandidates, useOldMetalBatches,
    useMeltingStockCandidates, useMeltingStockLookup, useRecordOldMetalBatchResult,
    type MeltingStockCandidate, type OldMetalBatchListFilters, type OldMetalBatchRow,
} from "@/hooks/useOldMetalBatch";

const day = (s: string | null | undefined) => (s ? format(new Date(s), "dd MMM yyyy") : "");
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`);
const num = (s: string) => (s.trim() === "" ? null : Number(s));
const printBatch = (id: number) => { if (!openOldMetalBatchPrint(id)) toast.error("Allow pop-ups for this site to open the print page."); };

export const BatchStatusChip = ({ status }: { status: string }) => (
    <span className={`text-xs border rounded px-1.5 py-0.5 whitespace-nowrap ${BATCH_STATUS_CLASS[status] ?? "bg-gray-50 text-gray-600 border-gray-200"}`}>
        {BATCH_STATUS_LABEL[status] ?? status}
    </span>
);

/** What went: "3 items + 2 purchases". */
const contents = (stockItems: number, purchases: number) => [
    stockItems > 0 ? `${stockItems} stock item${stockItems === 1 ? "" : "s"}` : null,
    purchases > 0 ? `${purchases} old metal purchase${purchases === 1 ? "" : "s"}` : null,
].filter(Boolean).join(" + ");

/** Negative loss = more came back than the shop estimated. */
const lossText = (percent: number) => (percent >= 0 ? `loss ${percent.toFixed(2)}%` : `${Math.abs(percent).toFixed(2)}% more than expected`);

/** What came back: fine metal, money, or both. */
const Outcome = ({ r }: { r: OldMetalBatchRow }) => {
    if (r.status !== "Settled") return <span className="text-gray-400">–</span>;
    return (
        <span className="whitespace-nowrap">
            {r.fineWeightReturned != null && <div>{grams(r.fineWeightReturned)} fine</div>}
            {r.amountReceived != null && <div>{rupees(r.amountReceived)}</div>}
            {r.lossPercent != null && <div className="text-xs text-gray-600">{lossText(r.lossPercent)}</div>}
        </span>
    );
};

const useRoles = () => {
    const { user } = useAuth();
    return (user?.userRoles ?? []).map((ur) => ur.role?.name).filter((n): n is string => !!n);
};

// ── Batches tab ────────────────────────────────────────────────────────────────

export const OldMetalBatchList = () => {
    const navigate = useNavigate();
    const roles = useRoles();
    const { data: shopsResponse } = useShops({ pageSize: 1000 });
    const shops = shopsResponse?.data || [];
    const first = (): OldMetalBatchListFilters => ({ status: "all", fromDate: format(startOfMonth(new Date()), "yyyy-MM-dd") });
    const [draft, setDraft] = useState<OldMetalBatchListFilters>(first);
    const [filters, setFilters] = useState<OldMetalBatchListFilters>({ ...first(), page: 1, pageSize: 25 });
    const { data, isLoading, isError, error } = useOldMetalBatches(filters);
    const apply = (next: OldMetalBatchListFilters) => setFilters({ ...next, page: 1, pageSize: filters.pageSize ?? 25 });
    const open = (r: OldMetalBatchRow) => navigate(`/admin/old-metal/batches/${r.id}`);

    const columns: Column<OldMetalBatchRow>[] = [
        {
            key: "batchNo", label: "Batch",
            render: (r) => (
                <button className="text-left font-medium text-blue-700 hover:underline whitespace-nowrap" onClick={() => open(r)}>
                    {r.batchNo}<div className="text-xs text-gray-500 font-normal">{day(r.sentDate)}</div>
                </button>
            ),
        },
        { key: "purchases", label: "Sent", render: (r) => contents(r.stockItems, r.purchases) },
        { key: "partyName", label: "Refinery", render: (r) => r.partyName },
        { key: "shopName", label: "Shop", render: (r) => r.shopName ?? "–" },
        { key: "metalType", label: "Metal", render: (r) => r.metalType },
        { key: "grossWeight", label: "Gross", render: (r) => <span className="whitespace-nowrap">{grams(r.grossWeight)}</span> },
        { key: "fineWeight", label: "Fine wt", render: (r) => <span className="whitespace-nowrap">{grams(r.fineWeight)}</span> },
        { key: "amountReceived", label: "Came back", render: (r) => <Outcome r={r} /> },
        { key: "status", label: "Status", render: (r) => <BatchStatusChip status={r.status} /> },
    ];

    const total = data?.totalCount ?? 0;
    const page = filters.page ?? 1;
    const pageSize = filters.pageSize ?? 25;
    const t = data?.totals;

    return (
        <div className="space-y-4">
            <div className="bg-white border rounded-md p-4 grid grid-cols-1 sm:grid-cols-2 md:grid-cols-6 gap-3 items-end">
                <div className="space-y-1 sm:col-span-2"><Label className="text-xs">Search: batch, refinery or slip no</Label>
                    <Input value={draft.search ?? ""} onChange={(e) => setDraft((d) => ({ ...d, search: e.target.value }))}
                        onKeyDown={(e) => e.key === "Enter" && apply(draft)} placeholder="OMB-…, refinery, slip no" /></div>
                <div className="space-y-1"><Label className="text-xs">Status</Label>
                    <SearchableSelect value={draft.status ?? "all"} onChange={(v) => setDraft((d) => ({ ...d, status: v ? String(v) : "all" }))}
                        options={[{ value: "all", label: "All" }, { value: "Sent", label: "At refinery" }, { value: "Settled", label: "Received" }, { value: "Cancelled", label: "Cancelled" }]} /></div>
                <div className="space-y-1"><Label className="text-xs">Shop</Label>
                    <SearchableSelect value={draft.shopId ?? undefined} placeholder="My shops"
                        onChange={(v) => setDraft((d) => ({ ...d, shopId: v ? Number(v) : null }))}
                        options={shops.map((s) => ({ value: s.id, label: s.name }))} /></div>
                <div className="space-y-1"><Label className="text-xs">From</Label>
                    <DateInput value={draft.fromDate ?? null} onValueChange={(v) => setDraft((d) => ({ ...d, fromDate: v }))} /></div>
                <div className="space-y-1"><Label className="text-xs">To</Label>
                    <DateInput value={draft.toDate ?? null} onValueChange={(v) => setDraft((d) => ({ ...d, toDate: v }))} /></div>
                <div className="flex gap-2 sm:col-span-2 md:col-span-6 justify-end">
                    {canManageOldMetal(roles) && (
                        <Button variant="outline" className="mr-auto" onClick={() => navigate("/admin/old-metal/batches/new")}>
                            <Plus className="h-4 w-4 mr-2" /> Send for melting
                        </Button>
                    )}
                    <Button onClick={() => apply(draft)}>Apply</Button>
                    <Button variant="outline" onClick={() => { const reset = { status: "all" }; setDraft(reset); apply(reset); }}>All dates</Button>
                </div>
            </div>

            {isError && <p className="text-sm text-red-600">{oldMetalError(error, "The batches could not be loaded.")}</p>}
            {t && (
                <div className="bg-white border rounded-md px-4 py-2 text-sm flex flex-wrap gap-x-6 gap-y-1">
                    <span><span className="text-gray-500">Batches</span> <b>{t.count}</b></span>
                    <span><span className="text-gray-500">Gross</span> <b>{grams(t.grossWeight)}</b></span>
                    <span><span className="text-gray-500">Fine</span> <b>{grams(t.fineWeight)}</b></span>
                    <span><span className="text-gray-500">Money received</span> <b>{rupees(t.amountReceived)}</b></span>
                </div>
            )}
            <div className="bg-white border rounded-md overflow-x-auto">
                <CommonTable
                    columns={columns}
                    data={data?.data ?? []}
                    loading={isLoading}
                    emptyMessage="No melting batches match these filters"
                    pagination={{
                        page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)),
                        onPageChange: (p) => setFilters((f) => ({ ...f, page: p })),
                        onPageSizeChange: (s) => setFilters((f) => ({ ...f, pageSize: s, page: 1 })),
                    }}
                    actions={[
                        { label: "Open", icon: <Eye />, onClick: (r) => open(r) },
                        { label: "Print dispatch note", icon: <Printer />, onClick: (r) => printBatch(r.id) },
                    ]}
                />
            </div>
        </div>
    );
};

// ── Send for melting ─────────────────────────────────────────────────────────

const METALS = ["Gold", "Silver", "Platinum"];
const AGES = [{ years: 3, label: "Over 3 years" }, { years: 2, label: "Over 2 years" }, { years: 1, label: "Over 1 year" }, { years: 0, label: "All ages" }];

export const OldMetalBatchNewPage = () => {
    const navigate = useNavigate();
    const { data: shopsResponse } = useShops({ pageSize: 1000 });
    const shops = shopsResponse?.data || [];
    const { data: vendorsResponse = [] } = useAllVendors();
    const vendors = (Array.isArray(vendorsResponse) ? vendorsResponse : []).filter((v) => v.isActive !== false);
    const [pickedShop, setPickedShop] = useState<number | null>(null);
    const shopId = pickedShop ?? (shops.length === 1 ? shops[0].id : null);
    const [metal, setMetal] = useState("Gold");
    const [vendorId, setVendorId] = useState<number | null>(null);
    const [partyName, setPartyName] = useState("");
    const [notes, setNotes] = useState("");
    const [requestId] = useState(uid);
    const create = useCreateOldMetalBatch();

    // Old stock: scanned or ticked pieces.
    const [stock, setStock] = useState<MeltingStockCandidate[]>([]);
    const [tag, setTag] = useState("");
    const [tagError, setTagError] = useState<string | null>(null);
    const [age, setAge] = useState<number | null>(null);
    const lookup = useMeltingStockLookup();
    const before = age ? format(subYears(new Date(), age), "yyyy-MM-dd") : null;
    const { data: oldStock = [], isFetching: loadingStock, error: stockError } = useMeltingStockCandidates(shopId, metal, before, age !== null);
    const hasStock = (itemId: number) => stock.some((s) => s.itemId === itemId);
    const toggleStock = (c: MeltingStockCandidate) => setStock((l) => (l.some((s) => s.itemId === c.itemId) ? l.filter((s) => s.itemId !== c.itemId) : [...l, c]));
    const scan = () => {
        const t = tag.trim();
        if (!t || !shopId || lookup.isPending) return;
        setTagError(null);
        lookup.mutate({ shopId, metal, tag: t }, {
            onSuccess: (c) => { setTag(""); setStock((l) => (l.some((s) => s.itemId === c.itemId) ? l : [...l, c])); },
            onError: (e) => setTagError(oldMetalError(e, "This item cannot be added.")),
        });
    };

    // Customer old metal: purchaseId → typed weight ("" = all that is free).
    const [picked, setPicked] = useState<Record<number, string>>({});
    const { data: all = [], isLoading, error: purchasesError } = useOldMetalBatchCandidates(shopId, metal);
    const candidates = all.filter((c) => c.freeGrossWeight > 0);
    const blocked = all.filter((c) => c.freeGrossWeight <= 0);
    const chosen = candidates.filter((c) => c.purchaseId in picked);
    const toggle = (id: number) => setPicked((p) => { const n = { ...p }; if (id in n) delete n[id]; else n[id] = ""; return n; });
    const allPicked = candidates.length > 0 && chosen.length === candidates.length;

    const reset = () => { setStock([]); setPicked({}); setTagError(null); };
    const purchaseTotals = chosen.reduce((s, c) => {
        const g = num(picked[c.purchaseId] ?? "") ?? c.freeGrossWeight;
        return { gross: s.gross + g, fine: s.fine + (c.freeGrossWeight > 0 ? (c.freeFineWeight * g) / c.freeGrossWeight : 0) };
    }, { gross: 0, fine: 0 });
    const gross = purchaseTotals.gross + stock.reduce((s, c) => s + c.grossWeight, 0);
    const fine = purchaseTotals.fine + stock.reduce((s, c) => s + c.fineWeight, 0);
    const errors = chosen.flatMap((c) => {
        const w = num(picked[c.purchaseId] ?? "");
        if (w == null) return [];
        if (!(w > 0)) return [`${c.purchaseNo}: enter a weight above 0 or leave it empty for all.`];
        if (w > c.freeGrossWeight) return [`${c.purchaseNo}: only ${grams(c.freeGrossWeight)} free.`];
        return [];
    });
    const party = vendorId ? "vendor" : partyName.trim();
    const count = stock.length + chosen.length;
    const canSave = !!shopId && count > 0 && errors.length === 0 && party !== "" && !create.isPending;
    const missing = !shopId ? "Choose the shop." : party === "" ? "Choose or type the refinery." : count === 0 ? "Add old stock or customer old metal." : null;

    const save = () => create.mutate({
        clientRequestId: requestId, shopId: shopId!, metalType: metal, partyVendorId: vendorId, partyName: vendorId ? null : partyName.trim(),
        notes: notes.trim() || null,
        lines: chosen.map((c) => ({ purchaseId: c.purchaseId, grossWeight: num(picked[c.purchaseId] ?? "") })),
        stockItemIds: stock.map((s) => s.itemId),
    }, {
        onSuccess: (r) => { toast.success(r.message); navigate(`/admin/old-metal/batches/${r.id}`, { replace: true }); },
        onError: (e) => toast.error(oldMetalError(e, "Nothing was saved.")),
    });

    return (
        <div className="min-h-screen bg-gray-50">
            <PageHeader title="Send for melting" icon={<Flame className="h-6 w-6" />} fullWidth
                rightActions={<Button variant="outline" onClick={() => navigate("/admin/old-metal?tab=batches")}><ArrowLeft className="h-4 w-4 mr-2" /> Melting</Button>} />
            <div className="p-4 md:p-6 space-y-4 max-w-5xl">
                <div className="bg-white border rounded-md p-4 grid grid-cols-1 sm:grid-cols-3 gap-3 items-start">
                    <div className="space-y-1"><Label className="text-xs">Shop *</Label>
                        <SearchableSelect value={shopId ?? undefined} placeholder="Choose shop"
                            onChange={(v) => { setPickedShop(v ? Number(v) : null); reset(); }}
                            options={shops.map((s) => ({ value: s.id, label: s.name }))} /></div>
                    <div className="space-y-1"><Label className="text-xs">Metal *</Label>
                        <div className="flex rounded-md border overflow-hidden" role="radiogroup" aria-label="Metal">
                            {METALS.map((m) => (
                                <button key={m} type="button" role="radio" aria-checked={metal === m} onClick={() => { if (m !== metal) { setMetal(m); reset(); } }}
                                    className={`flex-1 px-2 py-2 text-sm ${metal === m ? "bg-gray-900 text-white" : "bg-white hover:bg-gray-50"}`}>{m}</button>
                            ))}
                        </div></div>
                    <div className="space-y-1"><Label className="text-xs">Refinery *</Label>
                        <SearchableSelect value={vendorId ?? undefined} placeholder="Choose a vendor…"
                            onChange={(v) => setVendorId(v ? Number(v) : null)}
                            options={vendors.map((v) => ({ value: v.id, label: v.name }))} />
                        {!vendorId && <Input value={partyName} maxLength={150} onChange={(e) => setPartyName(e.target.value)} placeholder="…or type the name" />}
                    </div>
                </div>

                {shopId && (
                    <div className="bg-white border rounded-md p-4 space-y-3">
                        <div className="font-semibold">Old stock</div>
                        <div className="flex gap-2 max-w-md">
                            <Input value={tag} onChange={(e) => setTag(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); scan(); } }}
                                placeholder="Scan or type the tag number" aria-label="Tag number" />
                            <Button variant="outline" onClick={scan} disabled={!tag.trim() || lookup.isPending}>
                                {lookup.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <ScanLine className="h-4 w-4" />}<span className="ml-2">Add</span>
                            </Button>
                        </div>
                        {tagError && <p className="text-sm text-red-600">{tagError}</p>}
                        {stock.length > 0 && (
                            <div className="flex flex-wrap gap-2">
                                {stock.map((s) => (
                                    <span key={s.itemId} className="inline-flex items-center gap-2 border rounded-md bg-amber-50 px-2 py-1 text-sm">
                                        <span><b>{s.tagNumber}</b> {s.itemName} · {s.purity} · {grams(s.grossWeight)}</span>
                                        <button type="button" onClick={() => toggleStock(s)} aria-label={`Remove ${s.tagNumber}`}><X className="h-4 w-4 text-gray-500" /></button>
                                    </span>
                                ))}
                            </div>
                        )}
                        <div className="flex flex-wrap items-center gap-2 text-sm">
                            <span className="text-gray-600">Show old unsold items:</span>
                            {AGES.map((a) => (
                                <button key={a.years} type="button" aria-pressed={age === a.years} onClick={() => setAge((x) => (x === a.years ? null : a.years))}
                                    className={`border rounded-full px-3 py-1 ${age === a.years ? "bg-gray-900 text-white" : "bg-white hover:bg-gray-50"}`}>{a.label}</button>
                            ))}
                        </div>
                        {age !== null && (loadingStock ? <Loader2 className="h-5 w-5 animate-spin" />
                            : stockError ? <p className="text-sm text-red-600">{oldMetalError(stockError, "The stock could not be loaded.")}</p>
                            : oldStock.length === 0 ? <p className="text-sm text-gray-500">No unsold {metal.toLowerCase()} pieces of this age in this shop.</p>
                            : (
                                <div className="border rounded-md max-h-80 overflow-auto">
                                    <table className="w-full text-sm">
                                        <thead className="bg-gray-50 text-left text-xs text-gray-600 sticky top-0">
                                            <tr><th className="p-2 w-8"></th><th className="p-2">Tag</th><th className="p-2">Item</th><th className="p-2">In stock since</th>
                                                <th className="p-2">Purity</th><th className="p-2 text-right">Gross</th><th className="p-2 text-right">Fine</th></tr>
                                        </thead>
                                        <tbody className="divide-y">
                                            {oldStock.map((c) => (
                                                <tr key={c.itemId} className={`cursor-pointer ${hasStock(c.itemId) ? "bg-amber-50" : "hover:bg-gray-50"}`} onClick={() => toggleStock(c)}>
                                                    <td className="p-2"><input type="checkbox" checked={hasStock(c.itemId)} onClick={(e) => e.stopPropagation()} onChange={() => toggleStock(c)} aria-label={`Send ${c.tagNumber}`} /></td>
                                                    <td className="p-2 whitespace-nowrap font-medium">{c.tagNumber}</td>
                                                    <td className="p-2">{c.itemName}</td>
                                                    <td className="p-2 whitespace-nowrap">{day(c.inStockSince)}</td>
                                                    <td className="p-2">{c.purity ?? "–"}</td>
                                                    <td className="p-2 text-right whitespace-nowrap">{grams(c.grossWeight)}</td>
                                                    <td className="p-2 text-right whitespace-nowrap">{grams(c.fineWeight)}</td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                    {oldStock.length >= 200 && <p className="p-2 text-xs text-gray-500 border-t">Showing the oldest 200. Scan the tag for any other piece.</p>}
                                </div>
                            ))}
                    </div>
                )}

                {shopId && (
                    <div className="bg-white border rounded-md overflow-x-auto">
                        <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-2">
                            <span className="font-semibold">Customer old metal</span>
                            {candidates.length > 1 && (
                                <Button variant="outline" size="sm" onClick={() => setPicked(allPicked ? {} : Object.fromEntries(candidates.map((c) => [c.purchaseId, picked[c.purchaseId] ?? ""])))}>
                                    {allPicked ? "Clear all" : "Tick all"}
                                </Button>
                            )}
                        </div>
                        {isLoading ? <div className="p-4"><Loader2 className="h-5 w-5 animate-spin" /></div>
                            : purchasesError ? <p className="px-4 pb-4 text-sm text-red-600">{oldMetalError(purchasesError, "The old metal could not be loaded.")}</p>
                            : candidates.length === 0 ? <p className="px-4 pb-4 text-sm text-gray-500">No customer old {metal.toLowerCase()} in this shop.</p>
                            : (
                                <table className="w-full text-sm border-t">
                                    <thead className="bg-gray-50 text-left text-xs text-gray-600">
                                        <tr><th className="p-2 w-8"></th><th className="p-2">Purchase</th><th className="p-2">Customer</th><th className="p-2">Purity</th>
                                            <th className="p-2 text-right">Gross</th><th className="p-2 text-right">Fine</th><th className="p-2 w-36">Send only (g)</th></tr>
                                    </thead>
                                    <tbody className="divide-y">
                                        {candidates.map((c) => {
                                            const on = c.purchaseId in picked;
                                            return (
                                                <tr key={c.purchaseId} className={on ? "bg-amber-50" : ""}>
                                                    <td className="p-2"><input type="checkbox" checked={on} onChange={() => toggle(c.purchaseId)} aria-label={`Send ${c.purchaseNo}`} /></td>
                                                    <td className="p-2 whitespace-nowrap"><Link className="text-blue-700 hover:underline" to={`/admin/old-metal/${c.purchaseId}`} target="_blank">{c.purchaseNo}</Link>
                                                        <div className="text-xs text-gray-500">{day(c.purchaseDate)}</div></td>
                                                    <td className="p-2">{c.customerName ?? "–"}</td>
                                                    <td className="p-2">{c.purity ?? "–"}</td>
                                                    <td className="p-2 text-right whitespace-nowrap">{grams(c.freeGrossWeight)}
                                                        {c.openStockReceiptGross > 0 && <div className="text-xs text-amber-700">{grams(c.openStockReceiptGross)} on open stock receipt</div>}</td>
                                                    <td className="p-2 text-right whitespace-nowrap">{grams(c.freeFineWeight)}</td>
                                                    <td className="p-2">{on && <Input inputMode="decimal" value={picked[c.purchaseId]} placeholder="all"
                                                        onChange={(e) => setPicked((p) => ({ ...p, [c.purchaseId]: e.target.value.replace(/[^0-9.]/g, "") }))} />}</td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            )}
                        {blocked.length > 0 && (
                            <p className="px-4 py-2 text-xs text-gray-500 border-t">
                                Not free: {blocked.map((c) => c.purchaseNo).join(", ")} (all their weight is tagged on an open stock receipt).
                            </p>
                        )}
                    </div>
                )}

                <div className="bg-white border rounded-md p-4 space-y-3 sticky bottom-0">
                    <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1">
                        <span className="text-sm">{count > 0 ? contents(stock.length, chosen.length) : "Nothing added yet"}</span>
                        <span className="text-sm text-gray-600">Gross <b className="text-lg text-gray-900">{grams(gross)}</b></span>
                        <span className="text-sm text-gray-600">Expected fine <b className="text-lg text-gray-900">{grams(fine)}</b></span>
                    </div>
                    <Input value={notes} maxLength={500} onChange={(e) => setNotes(e.target.value)} placeholder="Notes (optional), e.g. carried by, sealed bag no., stones removed" aria-label="Notes" />
                    {errors.map((e) => <p key={e} className="text-sm text-red-600">{e}</p>)}
                    <div className="flex flex-wrap items-center gap-3">
                        <Button disabled={!canSave} onClick={save}>
                            {create.isPending && <Loader2 className="h-4 w-4 mr-2 animate-spin" />} Save: metal has left the shop
                        </Button>
                        {missing && <span className="text-xs text-gray-500">{missing}</span>}
                    </div>
                </div>
            </div>
        </div>
    );
};

// ── Batch detail ─────────────────────────────────────────────────────────────

type CameBack = "metal" | "money" | "both";
const CAME_BACK: [CameBack, string][] = [["metal", "Fine metal"], ["money", "Money"], ["both", "Both"]];

export const OldMetalBatchDetailPage = () => {
    const { id } = useParams();
    const navigate = useNavigate();
    const { data: d, isLoading, error } = useOldMetalBatch(Number(id) || null);
    const result = useRecordOldMetalBatchResult();
    const cancel = useCancelOldMetalBatch();
    const [back, setBack] = useState<CameBack>("metal");
    const [form, setForm] = useState({ date: null as string | null, amount: "", fine: "", bill: "", notes: "" });
    const [cancelling, setCancelling] = useState(false);
    const [reason, setReason] = useState("");

    if (isLoading) return <div className="p-10 flex justify-center"><Loader2 className="h-6 w-6 animate-spin" /></div>;
    if (error || !d) return <div className="p-10 text-center text-red-600">{oldMetalError(error, "Batch not found.")}</div>;

    const wantsMetal = back !== "money";
    const wantsMoney = back !== "metal";
    const fine = wantsMetal ? num(form.fine) : null;
    const amount = wantsMoney ? num(form.amount) : null;
    const fineOk = !wantsMetal || (fine != null && fine > 0 && fine <= d.grossWeight);
    const amountOk = !wantsMoney || (amount != null && amount > 0);
    const higher = fine != null && fine > d.fineWeight;
    const needsNote = higher && !form.notes.trim();
    const loss = back === "metal" && fine != null && d.fineWeight > 0 ? ((d.fineWeight - fine) * 100) / d.fineWeight : null;
    const saveResult = () => result.mutate({
        id: d.id, resultDate: form.date, amountReceived: amount, fineWeightReturned: fine,
        partyBillNo: form.bill.trim() || null, notes: form.notes.trim() || null,
    }, { onSuccess: (r) => toast.success(r.message), onError: (e) => toast.error(oldMetalError(e)) });
    const doCancel = () => cancel.mutate({ id: d.id, reason: reason.trim() }, {
        onSuccess: (r) => { toast.success(r.message); setCancelling(false); },
        onError: (e) => toast.error(oldMetalError(e)),
    });
    const decimal = (v: string) => v.replace(/[^0-9.]/g, "");

    return (
        <div className="min-h-screen bg-gray-50">
            <PageHeader title={d.batchNo} icon={<Flame className="h-6 w-6" />} fullWidth
                rightActions={(
                    <div className="flex gap-2">
                        <Button variant="outline" onClick={() => navigate("/admin/old-metal?tab=batches")}><ArrowLeft className="h-4 w-4 mr-2" /> Melting</Button>
                        <Button variant="outline" onClick={() => printBatch(d.id)}><Printer className="h-4 w-4 mr-2" /> Print note</Button>
                    </div>
                )} />
            <div className="p-4 md:p-6 space-y-4 max-w-5xl">
                <div className="bg-white border rounded-md p-4 space-y-3">
                    <div className="flex flex-wrap items-center gap-3">
                        <BatchStatusChip status={d.status} />
                        <span className="text-sm text-gray-600">Sent {day(d.sentDate)} · {d.shopName ?? "–"} · by {d.createdBy || "–"}</span>
                    </div>
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-sm">
                        <div><div className="text-xs text-gray-500">Refinery</div><div className="font-medium">{d.partyName}</div></div>
                        <div><div className="text-xs text-gray-500">{d.metalType} sent</div><div className="font-medium">{contents(d.stockItems, d.purchases)}</div></div>
                        <div><div className="text-xs text-gray-500">Gross</div><div className="font-medium">{grams(d.grossWeight)}</div></div>
                        <div><div className="text-xs text-gray-500">Expected fine</div><div className="font-medium">{grams(d.fineWeight)}</div></div>
                    </div>
                    {d.notes && <p className="text-sm"><span className="text-gray-500">Notes:</span> {d.notes}</p>}
                    {d.status === "Settled" && (
                        <div className="text-sm bg-emerald-50 border border-emerald-200 rounded p-2">
                            Received {day(d.resultDate)} by {d.settledBy}:
                            {d.fineWeightReturned != null && <> <b>{grams(d.fineWeightReturned)}</b> fine {d.metalType.toLowerCase()}</>}
                            {d.fineWeightReturned != null && d.amountReceived != null && " and"}
                            {d.amountReceived != null && <> <b>{rupees(d.amountReceived)}</b></>}
                            {d.lossPercent != null && <> · {lossText(d.lossPercent)}</>}
                            {d.partyBillNo && <> · slip {d.partyBillNo}</>}{d.resultNotes && <> · {d.resultNotes}</>}
                        </div>
                    )}
                    {d.status === "Cancelled" && (
                        <p className="text-sm bg-gray-50 border rounded p-2">Cancelled {day(d.cancelledAt)} by {d.cancelledBy}: {d.cancelReason}. Everything went back to the shop.</p>
                    )}
                </div>

                {d.canRecordResult && (
                    <div className="bg-white border-2 border-emerald-200 rounded-md p-4 space-y-3">
                        <div className="font-semibold">What came back?</div>
                        <div className="flex rounded-md border overflow-hidden max-w-md" role="radiogroup" aria-label="What came back">
                            {CAME_BACK.map(([k, label]) => (
                                <button key={k} type="button" role="radio" aria-checked={back === k} onClick={() => setBack(k)}
                                    className={`flex-1 px-3 py-2 text-sm ${back === k ? "bg-gray-900 text-white" : "bg-white hover:bg-gray-50"}`}>{label}</button>
                            ))}
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 items-end">
                            {wantsMetal && (
                                <div className="space-y-1"><Label className="text-xs">Fine weight received (g) *</Label>
                                    <Input inputMode="decimal" value={form.fine} onChange={(e) => setForm((f) => ({ ...f, fine: decimal(e.target.value) }))} /></div>
                            )}
                            {wantsMoney && (
                                <div className="space-y-1"><Label className="text-xs">Amount received (₹) *</Label>
                                    <Input inputMode="decimal" value={form.amount} onChange={(e) => setForm((f) => ({ ...f, amount: decimal(e.target.value) }))} /></div>
                            )}
                            <div className="space-y-1"><Label className="text-xs">Date (default today)</Label>
                                <DateInput value={form.date} onValueChange={(v) => setForm((f) => ({ ...f, date: v }))} /></div>
                            <div className="space-y-1"><Label className="text-xs">Slip / bill no (optional)</Label>
                                <Input value={form.bill} maxLength={100} onChange={(e) => setForm((f) => ({ ...f, bill: e.target.value }))} /></div>
                        </div>
                        <Input value={form.notes} maxLength={500} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
                            placeholder={higher ? "Why is it more than expected? *" : "Notes (optional)"} aria-label="Notes" />
                        {fine != null && fine > d.grossWeight
                            ? <p className="text-sm text-red-600">This is more than the gross weight sent ({grams(d.grossWeight)}). Check the weight.</p>
                            : higher && <p className="text-sm text-amber-700">This is more than the expected {grams(d.fineWeight)}. Check it, and write the reason in the notes.</p>}
                        {fine != null && fine > 0 && fineOk && (
                            <p className="text-sm bg-yellow-50 border border-yellow-300 rounded p-2">
                                Fine {d.metalType} in shop: {grams(d.fineMetalInShop)} → <b>{grams(d.fineMetalInShop + fine)}</b>
                                {loss != null && <span className="text-gray-600"> · {lossText(loss)}</span>}
                            </p>
                        )}
                        <Button disabled={result.isPending || !fineOk || !amountOk || needsNote} onClick={saveResult}>
                            {result.isPending ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <CheckCircle className="h-4 w-4 mr-2" />} Save as received
                        </Button>
                    </div>
                )}

                <div className="bg-white border rounded-md overflow-x-auto">
                    <table className="w-full text-sm">
                        <thead className="bg-gray-50 text-left text-xs text-gray-600">
                            <tr><th className="p-2">Sent</th><th className="p-2">Details</th><th className="p-2">Purity</th>
                                <th className="p-2 text-right">Gross</th><th className="p-2 text-right">Fine</th></tr>
                        </thead>
                        <tbody className="divide-y">
                            {d.lines.map((l) => (
                                <tr key={l.id}>
                                    <td className="p-2 whitespace-nowrap">{l.purchaseId
                                        ? <Link className="text-blue-700 hover:underline" to={`/admin/old-metal/${l.purchaseId}`}>{l.purchaseNo}</Link>
                                        : <span className="font-medium">{l.tagNumber}</span>}
                                        <div className="text-xs text-gray-500">{l.purchaseId ? "Customer old metal" : "Old stock"}</div></td>
                                    <td className="p-2">{l.itemName ?? l.customerName ?? "–"}</td>
                                    <td className="p-2">{l.purity ?? "–"}</td>
                                    <td className="p-2 text-right whitespace-nowrap">{grams(l.grossWeight)}</td>
                                    <td className="p-2 text-right whitespace-nowrap">{grams(l.fineWeight)}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>

                {d.canCancel && (
                    <div className="bg-white border rounded-md p-4 space-y-2">
                        {!cancelling ? (
                            <Button variant="outline" className="text-red-700 border-red-200" onClick={() => setCancelling(true)}>
                                <Ban className="h-4 w-4 mr-2" /> Cancel batch (metal did not go)
                            </Button>
                        ) : (
                            <div className="space-y-2 border border-red-200 rounded p-3 bg-red-50/40">
                                <p className="text-sm">Everything in this batch goes back to the shop: stock items become available again, and purchases get their weight back.</p>
                                <textarea className="w-full border rounded p-2 text-sm" rows={2} maxLength={500} value={reason}
                                    onChange={(e) => setReason(e.target.value)} placeholder="Reason, e.g. refinery did not take it" />
                                <div className="flex gap-2">
                                    <Button variant="destructive" disabled={!reason.trim() || cancel.isPending} onClick={doCancel}>
                                        {cancel.isPending && <Loader2 className="h-4 w-4 mr-2 animate-spin" />} Cancel batch
                                    </Button>
                                    <Button variant="outline" onClick={() => { setCancelling(false); setReason(""); }}>Keep it</Button>
                                </div>
                            </div>
                        )}
                    </div>
                )}
            </div>
        </div>
    );
};
