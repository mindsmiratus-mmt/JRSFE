// Old metal melt / sell batches, OM4 (JRS docs/OldMetal/OLD_METAL_PLAN.md §2.4 C, §2.5):
//  - the Batches tab of Stock → Old Metal (list, filters, totals);
//  - New batch: one shop and one metal; tick purchases (all their free weight, or less); Save = the metal has left the shop;
//  - batch detail: lines, print dispatch note, and for an Admin while Sent: record the result or cancel.
// The server decides what is allowed; the sale invoice is made in the accounts software, not here.
import { useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { format, startOfMonth } from "date-fns";
import { ArrowLeft, Ban, CheckCircle, Eye, Flame, Loader2, Plus, Printer } from "lucide-react";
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
    BATCH_KIND_LABEL, BATCH_STATUS_CLASS, BATCH_STATUS_LABEL, canManageOldMetal, openOldMetalBatchPrint,
    useCancelOldMetalBatch, useCreateOldMetalBatch, useOldMetalBatch, useOldMetalBatchCandidates, useOldMetalBatches,
    useRecordOldMetalBatchResult, type OldMetalBatchKind, type OldMetalBatchListFilters, type OldMetalBatchRow,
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

/** Sale: gain / loss against the purchase value. Refining: fine weight lost. */
const Outcome = ({ r }: { r: OldMetalBatchRow }) => {
    if (r.status !== "Settled") return <span className="text-gray-400">–</span>;
    if (r.kind === "Sale")
        return (
            <span className="whitespace-nowrap">
                {rupees(r.amountReceived)}
                {r.gain != null && <div className={`text-xs ${r.gain >= 0 ? "text-emerald-700" : "text-red-700"}`}>{r.gain >= 0 ? "gain " : "loss "}{rupees(Math.abs(r.gain))}</div>}
            </span>
        );
    return (
        <span className="whitespace-nowrap">
            {grams(r.fineWeightReturned)} back
            {r.lossPercent != null && <div className="text-xs text-gray-600">loss {r.lossPercent}%</div>}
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
        { key: "kind", label: "Kind", render: (r) => <span className="whitespace-nowrap">{BATCH_KIND_LABEL[r.kind] ?? r.kind}</span> },
        { key: "partyName", label: "Buyer / refinery", render: (r) => r.partyName },
        { key: "shopName", label: "Shop", render: (r) => r.shopName ?? "–" },
        { key: "metalType", label: "Metal", render: (r) => r.metalType },
        { key: "grossWeight", label: "Gross", render: (r) => <span className="whitespace-nowrap">{grams(r.grossWeight)}</span> },
        { key: "fineWeight", label: "Fine wt", render: (r) => <span className="whitespace-nowrap">{grams(r.fineWeight)}</span> },
        { key: "cost", label: "Cost", render: (r) => <span className="whitespace-nowrap">{rupees(r.cost)}</span> },
        { key: "amountReceived", label: "Result", render: (r) => <Outcome r={r} /> },
        { key: "status", label: "Status", render: (r) => <BatchStatusChip status={r.status} /> },
    ];

    const total = data?.totalCount ?? 0;
    const page = filters.page ?? 1;
    const pageSize = filters.pageSize ?? 25;
    const t = data?.totals;

    return (
        <div className="space-y-4">
            <div className="bg-white border rounded-md p-4 grid grid-cols-1 sm:grid-cols-2 md:grid-cols-6 gap-3 items-end">
                <div className="space-y-1 sm:col-span-2"><Label className="text-xs">Search: batch, buyer or bill no</Label>
                    <Input value={draft.search ?? ""} onChange={(e) => setDraft((d) => ({ ...d, search: e.target.value }))}
                        onKeyDown={(e) => e.key === "Enter" && apply(draft)} placeholder="OMB-…, buyer, bill no" /></div>
                <div className="space-y-1"><Label className="text-xs">Status</Label>
                    <SearchableSelect value={draft.status ?? "all"} onChange={(v) => setDraft((d) => ({ ...d, status: v ? String(v) : "all" }))}
                        options={[{ value: "all", label: "All" }, { value: "Sent", label: "Sent (result pending)" }, { value: "Settled", label: "Settled" }, { value: "Cancelled", label: "Cancelled" }]} /></div>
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
                            <Plus className="h-4 w-4 mr-2" /> New batch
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
                    <span><span className="text-gray-500">Cost</span> <b>{rupees(t.cost)}</b></span>
                    <span><span className="text-gray-500">Received</span> <b>{rupees(t.amountReceived)}</b></span>
                </div>
            )}
            <div className="bg-white border rounded-md overflow-x-auto">
                <CommonTable
                    columns={columns}
                    data={data?.data ?? []}
                    loading={isLoading}
                    emptyMessage="No batches match these filters"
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

// ── New batch ──────────────────────────────────────────────────────────────────

export const OldMetalBatchNewPage = () => {
    const navigate = useNavigate();
    const { data: shopsResponse } = useShops({ pageSize: 1000 });
    const shops = shopsResponse?.data || [];
    const { data: vendorsResponse = [] } = useAllVendors();
    const vendors = (Array.isArray(vendorsResponse) ? vendorsResponse : []).filter((v) => v.isActive !== false);
    const [shopId, setShopId] = useState<number | null>(null);
    const [metal, setMetal] = useState<string | null>(null);
    const [kind, setKind] = useState<OldMetalBatchKind>("Sale");
    const [vendorId, setVendorId] = useState<number | null>(null);
    const [partyName, setPartyName] = useState("");
    const [notes, setNotes] = useState("");
    /** purchaseId → typed weight ("" = all that is free). */
    const [picked, setPicked] = useState<Record<number, string>>({});
    const [requestId] = useState(uid);
    const create = useCreateOldMetalBatch();

    const { data: all = [], isLoading } = useOldMetalBatchCandidates(shopId, null);
    const metals = useMemo(() => Array.from(new Set(all.map((c) => c.metalType))).sort(), [all]);
    const candidates = all.filter((c) => c.metalType === metal && c.freeGrossWeight > 0);
    const blocked = all.filter((c) => c.metalType === metal && c.freeGrossWeight <= 0);

    const chosen = candidates.filter((c) => c.purchaseId in picked);
    const lineGross = (id: number, free: number) => { const w = num(picked[id] ?? ""); return w == null ? free : w; };
    const totals = chosen.reduce((s, c) => {
        const g = lineGross(c.purchaseId, c.freeGrossWeight);
        const share = c.freeGrossWeight > 0 ? g / c.freeGrossWeight : 0;
        return { gross: s.gross + g, fine: s.fine + c.freeFineWeight * share, cost: s.cost + c.freeCost * share };
    }, { gross: 0, fine: 0, cost: 0 });
    const errors = chosen.flatMap((c) => {
        const w = num(picked[c.purchaseId] ?? "");
        if (w == null) return [];
        if (!(w > 0)) return [`${c.purchaseNo}: enter a weight above 0 or leave it empty for all.`];
        if (w > c.freeGrossWeight) return [`${c.purchaseNo}: only ${grams(c.freeGrossWeight)} free.`];
        return [];
    });
    const party = vendorId ? vendors.find((v) => v.id === vendorId)?.name ?? "" : partyName.trim();
    const canSave = !!shopId && !!metal && chosen.length > 0 && errors.length === 0 && party !== "" && !create.isPending;

    const toggle = (id: number) => setPicked((p) => { const n = { ...p }; if (id in n) delete n[id]; else n[id] = ""; return n; });
    const save = () => create.mutate({
        clientRequestId: requestId, shopId: shopId!, metalType: metal!, kind, partyVendorId: vendorId, partyName: vendorId ? null : partyName.trim(),
        notes: notes.trim() || null,
        lines: chosen.map((c) => ({ purchaseId: c.purchaseId, grossWeight: num(picked[c.purchaseId] ?? "") })),
    }, {
        onSuccess: (r) => { toast.success(r.message); navigate(`/admin/old-metal/batches/${r.id}`, { replace: true }); },
        onError: (e) => toast.error(oldMetalError(e, "The batch was not saved.")),
    });

    return (
        <div className="min-h-screen bg-gray-50">
            <PageHeader title="New old metal batch" icon={<Flame className="h-6 w-6" />} fullWidth
                rightActions={<Button variant="outline" onClick={() => navigate("/admin/old-metal?tab=batches")}><ArrowLeft className="h-4 w-4 mr-2" /> Batches</Button>} />
            <div className="p-4 md:p-6 space-y-4 max-w-6xl">
                <div className="bg-white border rounded-md p-4 grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 items-end">
                    <div className="space-y-1"><Label className="text-xs">Shop *</Label>
                        <SearchableSelect value={shopId ?? undefined} placeholder="Choose shop"
                            onChange={(v) => { setShopId(v ? Number(v) : null); setMetal(null); setPicked({}); }}
                            options={shops.map((s) => ({ value: s.id, label: s.name }))} /></div>
                    <div className="space-y-1"><Label className="text-xs">Metal * (one per batch)</Label>
                        <SearchableSelect value={metal ?? undefined} placeholder={shopId ? (metals.length ? "Choose metal" : "No old metal in this shop") : "Choose the shop first"}
                            onChange={(v) => { setMetal(v ? String(v) : null); setPicked({}); }}
                            options={metals.map((m) => ({ value: m, label: m }))} /></div>
                    <div className="space-y-1"><Label className="text-xs">What happens to it *</Label>
                        <div className="flex rounded-md border overflow-hidden" role="radiogroup">
                            {(["Sale", "Refine"] as OldMetalBatchKind[]).map((k) => (
                                <button key={k} type="button" role="radio" aria-checked={kind === k} onClick={() => setKind(k)}
                                    className={`flex-1 px-3 py-2 text-sm ${kind === k ? "bg-gray-900 text-white" : "bg-white hover:bg-gray-50"}`}>{BATCH_KIND_LABEL[k]}</button>
                            ))}
                        </div></div>
                    <div className="space-y-1"><Label className="text-xs">{kind === "Refine" ? "Refinery *" : "Buyer *"} (vendor, or type a name)</Label>
                        <SearchableSelect value={vendorId ?? undefined} placeholder="Choose a vendor…"
                            onChange={(v) => setVendorId(v ? Number(v) : null)}
                            options={vendors.map((v) => ({ value: v.id, label: v.name }))} />
                        {!vendorId && <Input value={partyName} maxLength={150} onChange={(e) => setPartyName(e.target.value)} placeholder="…or type the name" />}
                    </div>
                </div>

                {shopId && metal && (
                    <div className="bg-white border rounded-md overflow-x-auto">
                        <div className="px-4 py-2 text-sm font-semibold border-b">Tick the purchases going out. Leave the weight empty to send all that is free.</div>
                        {isLoading ? <div className="p-4"><Loader2 className="h-5 w-5 animate-spin" /></div> : candidates.length === 0
                            ? <p className="p-4 text-sm text-gray-500">No {metal} with free weight in this shop.</p>
                            : (
                                <table className="w-full text-sm">
                                    <thead className="bg-gray-50 text-left text-xs text-gray-600">
                                        <tr><th className="p-2 w-8"></th><th className="p-2">Purchase</th><th className="p-2">Customer</th><th className="p-2">Purity</th>
                                            <th className="p-2 text-right">Free gross</th><th className="p-2 text-right">Free fine</th><th className="p-2 text-right">Cost</th><th className="p-2 w-36">Send (g)</th></tr>
                                    </thead>
                                    <tbody className="divide-y">
                                        {candidates.map((c) => {
                                            const on = c.purchaseId in picked;
                                            return (
                                                <tr key={c.purchaseId} className={on ? "bg-amber-50/50" : ""}>
                                                    <td className="p-2"><input type="checkbox" checked={on} onChange={() => toggle(c.purchaseId)} aria-label={`Send ${c.purchaseNo}`} /></td>
                                                    <td className="p-2 whitespace-nowrap"><Link className="text-blue-700 hover:underline" to={`/admin/old-metal/${c.purchaseId}`} target="_blank">{c.purchaseNo}</Link>
                                                        <div className="text-xs text-gray-500">{day(c.purchaseDate)}</div></td>
                                                    <td className="p-2">{c.customerName ?? "–"}</td>
                                                    <td className="p-2">{c.purity ?? "–"}</td>
                                                    <td className="p-2 text-right whitespace-nowrap">{grams(c.freeGrossWeight)}
                                                        {c.openStockReceiptGross > 0 && <div className="text-xs text-amber-700">{grams(c.openStockReceiptGross)} on open stock receipt</div>}</td>
                                                    <td className="p-2 text-right whitespace-nowrap">{grams(c.freeFineWeight)}</td>
                                                    <td className="p-2 text-right whitespace-nowrap">{rupees(c.freeCost)}</td>
                                                    <td className="p-2">{on && <Input inputMode="decimal" value={picked[c.purchaseId]} placeholder={`all ${c.freeGrossWeight.toFixed(3)}`}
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

                <div className="bg-white border rounded-md p-4 space-y-3">
                    <div className="text-sm flex flex-wrap gap-x-6 gap-y-1">
                        <span><span className="text-gray-500">Purchases</span> <b>{chosen.length}</b></span>
                        <span><span className="text-gray-500">Gross</span> <b>{grams(totals.gross)}</b></span>
                        <span><span className="text-gray-500">Fine (about)</span> <b>{grams(totals.fine)}</b></span>
                        <span><span className="text-gray-500">Cost (about)</span> <b>{rupees(totals.cost)}</b></span>
                    </div>
                    <div className="space-y-1"><Label className="text-xs">Notes</Label>
                        <Input value={notes} maxLength={500} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. carried by Ramesh, sealed bag no. 12" /></div>
                    {errors.map((e) => <p key={e} className="text-sm text-red-600">{e}</p>)}
                    <div className="flex items-center gap-3">
                        <Button disabled={!canSave} onClick={save}>
                            {create.isPending && <Loader2 className="h-4 w-4 mr-2 animate-spin" />} Save: metal has left the shop
                        </Button>
                        <span className="text-xs text-gray-500">The weight is taken off these purchases now. The result (amount or fine weight) is recorded later by an Admin.</span>
                    </div>
                </div>
            </div>
        </div>
    );
};

// ── Batch detail ───────────────────────────────────────────────────────────────

export const OldMetalBatchDetailPage = () => {
    const { id } = useParams();
    const navigate = useNavigate();
    const { data: d, isLoading, error } = useOldMetalBatch(Number(id) || null);
    const result = useRecordOldMetalBatchResult();
    const cancel = useCancelOldMetalBatch();
    const [form, setForm] = useState({ date: null as string | null, amount: "", rate: "", fine: "", bill: "", notes: "" });
    const [cancelling, setCancelling] = useState(false);
    const [reason, setReason] = useState("");

    if (isLoading) return <div className="p-10 flex justify-center"><Loader2 className="h-6 w-6 animate-spin" /></div>;
    if (error || !d) return <div className="p-10 text-center text-red-600">{oldMetalError(error, "Batch not found.")}</div>;

    const isSale = d.kind === "Sale";
    const amount = num(form.amount);
    const fine = num(form.fine);
    const previewGain = isSale && amount != null ? amount - d.cost : null;
    const previewLoss = !isSale && fine != null && d.fineWeight > 0 ? ((d.fineWeight - fine) * 100) / d.fineWeight : null;
    const saveResult = () => result.mutate({
        id: d.id, resultDate: form.date, amountReceived: isSale ? amount : null, rate: isSale ? num(form.rate) : null,
        fineWeightReturned: isSale ? null : fine, partyBillNo: form.bill.trim() || null, notes: form.notes.trim() || null,
    }, { onSuccess: (r) => toast.success(r.message), onError: (e) => toast.error(oldMetalError(e)) });
    const doCancel = () => cancel.mutate({ id: d.id, reason: reason.trim() }, {
        onSuccess: (r) => { toast.success(r.message); setCancelling(false); },
        onError: (e) => toast.error(oldMetalError(e)),
    });

    return (
        <div className="min-h-screen bg-gray-50">
            <PageHeader title={d.batchNo} icon={<Flame className="h-6 w-6" />} fullWidth
                rightActions={(
                    <div className="flex gap-2">
                        <Button variant="outline" onClick={() => navigate("/admin/old-metal?tab=batches")}><ArrowLeft className="h-4 w-4 mr-2" /> Batches</Button>
                        <Button onClick={() => printBatch(d.id)}><Printer className="h-4 w-4 mr-2" /> Print dispatch note</Button>
                    </div>
                )} />
            <div className="p-4 md:p-6 space-y-4 max-w-5xl">
                <div className="bg-white border rounded-md p-4 space-y-3">
                    <div className="flex flex-wrap items-center gap-3">
                        <BatchStatusChip status={d.status} />
                        <span className="text-sm text-gray-600">{BATCH_KIND_LABEL[d.kind]} · sent {day(d.sentDate)} · {d.shopName ?? "–"} · by {d.createdBy || "–"}</span>
                    </div>
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-sm">
                        <div><div className="text-xs text-gray-500">{isSale ? "Buyer" : "Refinery"}</div><div className="font-medium">{d.partyName}</div></div>
                        <div><div className="text-xs text-gray-500">Metal</div><div className="font-medium">{d.metalType}</div></div>
                        <div><div className="text-xs text-gray-500">Gross / fine</div><div className="font-medium">{grams(d.grossWeight)} / {grams(d.fineWeight)}</div></div>
                        <div><div className="text-xs text-gray-500">Cost (purchase value)</div><div className="font-medium">{rupees(d.cost)}</div></div>
                    </div>
                    {d.notes && <p className="text-sm"><span className="text-gray-500">Notes:</span> {d.notes}</p>}
                    {d.status === "Settled" && (
                        <div className="text-sm bg-emerald-50 border border-emerald-200 rounded p-2">
                            Settled {day(d.resultDate)} by {d.settledBy}: {isSale
                                ? <>received <b>{rupees(d.amountReceived)}</b>{d.rate ? ` at ${rupees(d.rate)}/g` : ""}{d.gain != null && <> · {d.gain >= 0 ? "gain" : "loss"} <b>{rupees(Math.abs(d.gain))}</b></>}</>
                                : <>fine weight returned <b>{grams(d.fineWeightReturned)}</b>{d.lossPercent != null && <> · loss <b>{d.lossPercent}%</b></>}</>}
                            {d.partyBillNo && <> · bill {d.partyBillNo}</>}{d.resultNotes && <> · {d.resultNotes}</>}
                        </div>
                    )}
                    {d.status === "Cancelled" && (
                        <p className="text-sm bg-gray-50 border rounded p-2">Cancelled {day(d.cancelledAt)} by {d.cancelledBy}: {d.cancelReason}. The weight went back to the purchases.</p>
                    )}
                </div>

                <div className="bg-white border rounded-md overflow-x-auto">
                    <table className="w-full text-sm">
                        <thead className="bg-gray-50 text-left text-xs text-gray-600">
                            <tr><th className="p-2">Purchase</th><th className="p-2">Customer</th><th className="p-2">Purity</th>
                                <th className="p-2 text-right">Gross</th><th className="p-2 text-right">Fine</th><th className="p-2 text-right">Cost</th></tr>
                        </thead>
                        <tbody className="divide-y">
                            {d.lines.map((l) => (
                                <tr key={l.purchaseId}>
                                    <td className="p-2 whitespace-nowrap"><Link className="text-blue-700 hover:underline" to={`/admin/old-metal/${l.purchaseId}`}>{l.purchaseNo}</Link>
                                        <div className="text-xs text-gray-500">{day(l.purchaseDate)}</div></td>
                                    <td className="p-2">{l.customerName ?? "–"}</td>
                                    <td className="p-2">{l.purity ?? "–"}</td>
                                    <td className="p-2 text-right">{grams(l.grossWeight)}</td>
                                    <td className="p-2 text-right">{grams(l.fineWeight)}</td>
                                    <td className="p-2 text-right">{rupees(l.cost)}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>

                {d.canRecordResult && (
                    <div className="bg-white border rounded-md p-4 space-y-3">
                        <div className="font-semibold">Record the result</div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 items-end">
                            <div className="space-y-1"><Label className="text-xs">Date (default today)</Label>
                                <DateInput value={form.date} onValueChange={(v) => setForm((f) => ({ ...f, date: v }))} /></div>
                            {isSale ? (
                                <>
                                    <div className="space-y-1"><Label className="text-xs">Amount received (₹) *</Label>
                                        <Input inputMode="decimal" value={form.amount} onChange={(e) => setForm((f) => ({ ...f, amount: e.target.value.replace(/[^0-9.]/g, "") }))} /></div>
                                    <div className="space-y-1"><Label className="text-xs">Rate / g (optional)</Label>
                                        <Input inputMode="decimal" value={form.rate} onChange={(e) => setForm((f) => ({ ...f, rate: e.target.value.replace(/[^0-9.]/g, "") }))} /></div>
                                </>
                            ) : (
                                <div className="space-y-1"><Label className="text-xs">Fine weight returned (g) *</Label>
                                    <Input inputMode="decimal" value={form.fine} onChange={(e) => setForm((f) => ({ ...f, fine: e.target.value.replace(/[^0-9.]/g, "") }))} /></div>
                            )}
                            <div className="space-y-1"><Label className="text-xs">{isSale ? "Buyer's bill no" : "Refinery slip no"}</Label>
                                <Input value={form.bill} maxLength={100} onChange={(e) => setForm((f) => ({ ...f, bill: e.target.value }))} /></div>
                        </div>
                        <Input value={form.notes} maxLength={500} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} placeholder="Notes (optional)" />
                        {previewGain != null && <p className={`text-sm ${previewGain >= 0 ? "text-emerald-700" : "text-red-700"}`}>{previewGain >= 0 ? "Gain" : "Loss"} against the cost: {rupees(Math.abs(previewGain))}</p>}
                        {previewLoss != null && <p className="text-sm text-gray-700">Fine weight lost: {previewLoss.toFixed(2)}% of {grams(d.fineWeight)} sent</p>}
                        <Button disabled={result.isPending || (isSale ? !(amount && amount > 0) : !(fine && fine > 0))} onClick={saveResult}>
                            {result.isPending ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <CheckCircle className="h-4 w-4 mr-2" />} Save result: settled
                        </Button>
                    </div>
                )}

                {d.canCancel && (
                    <div className="bg-white border rounded-md p-4 space-y-2">
                        {!cancelling ? (
                            <Button variant="outline" className="text-red-700 border-red-200" onClick={() => setCancelling(true)}>
                                <Ban className="h-4 w-4 mr-2" /> Cancel batch (metal did not go)
                            </Button>
                        ) : (
                            <div className="space-y-2 border border-red-200 rounded p-3 bg-red-50/40">
                                <p className="text-sm">Cancelling gives {grams(d.grossWeight)} back to the {d.lines.length} purchase(s). The batch stays listed as Cancelled.</p>
                                <textarea className="w-full border rounded p-2 text-sm" rows={2} maxLength={500} value={reason}
                                    onChange={(e) => setReason(e.target.value)} placeholder="Reason, e.g. buyer did not take it" />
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
