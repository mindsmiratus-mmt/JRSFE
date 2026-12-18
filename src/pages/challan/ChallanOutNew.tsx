// New Challan OUT (JRS docs/Challan/P1_PLAN.md §1.1): store goods leaving the shop on a returnable basis. Saving only
// reserves the pieces (they stay in the shop, not for sale); another staff member checks the goods and dispatches it.
import { useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowUpFromLine, Loader2, ScanBarcode, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { DateInput } from "@/components/ui/DatePicker";
import { SearchableSelect } from "@/components/ui/SearchableSelect";
import { PageHeader } from "@/components/ui/PageHeader";
import { toast } from "@/components/ui/toast";
import { useAuth } from "@/contexts/AuthContext";
import { useAllCustomer } from "@/hooks/useCustomer";
import { useAllVendors } from "@/hooks/useVendor";
import { useAllUser } from "@/hooks/useUser";
import { useActivePorters } from "@/hooks/usePorter";
import { useShops } from "@/hooks/useShop";
import {
    challanError, lookupChallanItem, newRequestId, useChallanPurposes, useCreateChallanOut,
    type ChallanItemLookup,
} from "@/hooks/useChallan";

interface Line {
    item: ChallanItemLookup;
    quantity: string;
    grossWeight: string;
}

const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const addDays = (days: number) => { const d = new Date(); d.setDate(d.getDate() + days); return isoDay(d); };

export const ChallanOutNew = () => {
    const navigate = useNavigate();
    const { selectedShop } = useAuth();
    const { data: purposes = [] } = useChallanPurposes();
    const outPurposes = purposes.filter((p) => p.direction === "OUT" && p.staffCreatable);
    const { data: customers = [] } = useAllCustomer();
    const { data: vendorsResponse = [] } = useAllVendors();
    const vendors = Array.isArray(vendorsResponse) ? vendorsResponse : [];
    const { data: users = [] } = useAllUser();
    const { data: porters = [] } = useActivePorters();
    const { data: shopsResponse } = useShops({ pageSize: 1000 });
    const shops = shopsResponse?.data || [];
    const create = useCreateChallanOut();

    // One id per challan being entered: a retried save (network error) returns the challan already saved.
    const requestId = useRef(newRequestId());
    const [purposeCode, setPurposeCode] = useState<string>("");
    const purpose = useMemo(() => outPurposes.find((p) => p.code === purposeCode), [outPurposes, purposeCode]);
    const [shopId, setShopId] = useState<number | null>(selectedShop?.id ?? null);
    const [customerId, setCustomerId] = useState<number | null>(null);
    const [vendorId, setVendorId] = useState<number | null>(null);
    const [partyUserName, setPartyUserName] = useState<string>("");
    const [partyName, setPartyName] = useState("");
    const [partyPhone, setPartyPhone] = useState("");
    const [partyPlace, setPartyPlace] = useState("");
    const [porterId, setPorterId] = useState<number | null>(null);
    const [returnDate, setReturnDate] = useState<string | null>(null);
    const [reason, setReason] = useState("");
    const [remarks, setRemarks] = useState("");
    const [lines, setLines] = useState<Line[]>([]);
    const [tag, setTag] = useState("");
    const [looking, setLooking] = useState(false);
    const [scanError, setScanError] = useState<string | null>(null);

    const effectiveShop = selectedShop?.id ?? shopId;

    const choosePurpose = (code: string) => {
        setPurposeCode(code);
        const p = outPurposes.find((x) => x.code === code);
        if (p?.defaultReturnDays != null) setReturnDate(addDays(p.defaultReturnDays));
        setCustomerId(null); setVendorId(null); setPartyUserName(""); setPartyName("");
    };

    const scan = async () => {
        const t = tag.trim();
        if (!t) return;
        setScanError(null);
        if (!effectiveShop) { setScanError("Choose the shop the goods leave from first."); return; }
        setLooking(true);
        try {
            const item = await lookupChallanItem(t, effectiveShop);
            if (!item.canIssue) {
                setScanError(`${item.itemName || t}: ${item.reason ?? "cannot be issued."}${item.openOutMovementNo ? ` (on ${item.openOutMovementNo})` : ""}`);
                return;
            }
            if (lines.some((l) => l.item.itemId === item.itemId)) { setScanError(`${item.itemName} is already on this challan.`); return; }
            setLines((ls) => [...ls, { item, quantity: item.isBulk ? "" : "1", grossWeight: item.isBulk ? "" : String(item.grossWeight) }]);
            setTag("");
        } catch (e) {
            setScanError(challanError(e, "Tag not found."));
        } finally {
            setLooking(false);
        }
    };

    const save = () => {
        if (!purpose) { toast.error("Choose what the goods are going out for."); return; }
        if (lines.length === 0) { toast.error("Scan at least one item."); return; }
        for (const l of lines) {
            if (l.item.isBulk && (!(Number(l.quantity) > 0) || !(Number(l.grossWeight) > 0))) {
                toast.error(`${l.item.itemName}: enter the pieces and the weight sent.`);
                return;
            }
        }
        create.mutate({
            clientRequestId: requestId.current,
            purpose: purpose.code,
            shopId: effectiveShop,
            customerId: purpose.partyType === "Customer" ? customerId : null,
            vendorId: purpose.partyType === "Vendor" ? vendorId : null,
            partyUserName: purpose.partyType === "Staff" ? partyUserName || null : null,
            partyName: purpose.partyType === "Other" ? partyName : null,
            partyPhone: partyPhone || null,
            partyPlace: partyPlace || null,
            porterId,
            expectedReturnDate: returnDate,
            reason: reason || null,
            remarks: remarks || null,
            lines: lines.map((l) => ({
                itemId: l.item.itemId,
                quantity: l.item.isBulk ? Number(l.quantity) : 1,
                grossWeight: l.item.isBulk ? Number(l.grossWeight) : null,
            })),
        }, {
            onSuccess: (r) => {
                toast.success(`Challan ${r.movementNo} saved. Another staff member must check the goods and dispatch it.`);
                navigate(`/admin/challan/${r.id}`);
            },
            onError: (e) => toast.error(challanError(e, "The challan could not be saved. Nothing was changed.")),
        });
    };

    const totalPcs = lines.reduce((s, l) => s + (l.item.isBulk ? Number(l.quantity) || 0 : 1), 0);
    const totalWt = lines.reduce((s, l) => s + (Number(l.grossWeight) || 0), 0);

    return (
        <div className="min-h-screen bg-gray-50">
            <PageHeader title="New Challan OUT" icon={<ArrowUpFromLine className="h-6 w-6" />} fullWidth
                rightActions={<Button variant="outline" onClick={() => navigate("/admin/challan")}>Back to register</Button>} />
            <div className="p-4 md:p-6 space-y-4 max-w-6xl">
                <div className="bg-white border rounded-md p-4 grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div className="space-y-1"><Label>Purpose *</Label>
                        <SearchableSelect value={purposeCode || undefined} placeholder="What are the goods going out for?"
                            onChange={(v) => choosePurpose(v ? String(v) : "")}
                            options={outPurposes.map((p) => ({ value: p.code, label: p.name }))} />
                        {purpose?.adminDispatchOnly && <p className="text-xs text-amber-700">An Admin must dispatch this challan.</p>}
                    </div>
                    <div className="space-y-1"><Label>From shop</Label>
                        {selectedShop
                            ? <Input value={selectedShop.name} disabled />
                            : <SearchableSelect value={shopId ?? undefined} placeholder="Choose the shop"
                                onChange={(v) => { setShopId(v ? Number(v) : null); setLines([]); }}
                                options={shops.map((s) => ({ value: s.id, label: s.name }))} />}
                    </div>
                    <div className="space-y-1"><Label>Expected return *</Label>
                        <DateInput value={returnDate} min={isoDay(new Date())} onValueChange={(v) => setReturnDate(v)} /></div>

                    {purpose && (
                        <>
                            <div className="space-y-1"><Label>{purpose.partyLabel} *</Label>
                                {purpose.partyType === "Customer" && (
                                    <SearchableSelect value={customerId ?? undefined} placeholder="Search customer by name or phone"
                                        onChange={(v) => {
                                            const id = v ? Number(v) : null;
                                            setCustomerId(id);
                                            const c = customers.find((x) => x.id === id);
                                            if (c?.phone) setPartyPhone(c.phone);
                                        }}
                                        options={customers.map((c) => ({ value: c.id, label: `${c.name}${c.phone ? ` · ${c.phone}` : ""}` }))} />
                                )}
                                {purpose.partyType === "Vendor" && (
                                    <SearchableSelect value={vendorId ?? undefined} placeholder="Karigar / repairer / hallmarking centre"
                                        onChange={(v) => {
                                            const id = v ? Number(v) : null;
                                            setVendorId(id);
                                            const x = vendors.find((y) => y.id === id);
                                            if (x?.phone) setPartyPhone(x.phone);
                                        }}
                                        options={vendors.map((x) => ({ value: x.id, label: x.name }))} />
                                )}
                                {purpose.partyType === "Staff" && (
                                    <SearchableSelect value={partyUserName || undefined} placeholder="Staff member carrying the goods"
                                        onChange={(v) => {
                                            setPartyUserName(v ? String(v) : "");
                                            const u = users.find((x) => x.username === v);
                                            if (u?.phone) setPartyPhone(u.phone);
                                        }}
                                        options={users.map((u) => ({ value: u.username, label: `${u.fullName || u.username} (${u.username})` }))} />
                                )}
                                {purpose.partyType === "Other" && (
                                    <Input value={partyName} maxLength={200} onChange={(e) => setPartyName(e.target.value)} placeholder={`${purpose.partyLabel} name`} />
                                )}
                            </div>
                            <div className="space-y-1"><Label>Phone</Label>
                                <Input value={partyPhone} maxLength={20} onChange={(e) => setPartyPhone(e.target.value)} /></div>
                            <div className="space-y-1"><Label>{purpose.placeRequired ? "Venue (place, city, state) *" : "Place"}</Label>
                                <Input value={partyPlace} maxLength={200} onChange={(e) => setPartyPlace(e.target.value)} /></div>
                            <div className="space-y-1"><Label>Carried by (porter)</Label>
                                <SearchableSelect value={porterId ?? undefined} placeholder="Optional"
                                    onChange={(v) => setPorterId(v ? Number(v) : null)}
                                    options={porters.map((p) => ({ value: p.id, label: p.name }))} /></div>
                            <div className="space-y-1"><Label>{purpose.reasonRequired ? "Reason *" : "Reason"}</Label>
                                <Input value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} /></div>
                            <div className="space-y-1"><Label>Remarks</Label>
                                <Textarea value={remarks} maxLength={500} rows={1} onChange={(e) => setRemarks(e.target.value)} /></div>
                        </>
                    )}
                </div>

                <div className="bg-white border rounded-md p-4 space-y-3">
                    <div className="flex gap-2 items-end">
                        <div className="space-y-1 flex-1 max-w-md"><Label>Scan or type tag number</Label>
                            <Input value={tag} autoFocus onChange={(e) => setTag(e.target.value)}
                                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void scan(); } }} /></div>
                        <Button onClick={() => void scan()} disabled={looking}>
                            {looking ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <ScanBarcode className="h-4 w-4 mr-2" />} Add
                        </Button>
                    </div>
                    {scanError && <p className="text-sm text-red-600">{scanError}</p>}
                    <table className="w-full text-sm">
                        <thead><tr className="border-b text-left text-gray-600">
                            <th className="py-2">Tag</th><th>Item</th><th>Metal / purity</th><th className="text-right">Pcs</th><th className="text-right">Gross g</th><th></th>
                        </tr></thead>
                        <tbody>
                            {lines.map((l, i) => (
                                <tr key={l.item.itemId} className="border-b">
                                    <td className="py-2 font-medium">{l.item.tagNumber}</td>
                                    <td>{l.item.itemName}<div className="text-xs text-gray-500">{l.item.category}{l.item.isBulk && ` · bulk: ${l.item.availableQuantity} pcs / ${(l.item.availableWeight ?? 0).toFixed(3)} g available`}</div></td>
                                    <td>{l.item.metal} {l.item.purity}</td>
                                    <td className="text-right">
                                        {l.item.isBulk
                                            ? <Input className="w-20 ml-auto text-right" type="number" min={1} max={l.item.availableQuantity} value={l.quantity}
                                                onChange={(e) => setLines((ls) => ls.map((x, j) => (j === i ? { ...x, quantity: e.target.value } : x)))} />
                                            : 1}
                                    </td>
                                    <td className="text-right">
                                        {l.item.isBulk
                                            ? <Input className="w-28 ml-auto text-right" type="number" min={0} step="0.001" value={l.grossWeight}
                                                onChange={(e) => setLines((ls) => ls.map((x, j) => (j === i ? { ...x, grossWeight: e.target.value } : x)))} />
                                            : l.item.grossWeight.toFixed(3)}
                                    </td>
                                    <td className="text-right">
                                        <Button variant="ghost" size="sm" onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4" /></Button>
                                    </td>
                                </tr>
                            ))}
                            {lines.length === 0 && <tr><td colSpan={6} className="py-6 text-center text-gray-500">Scan the items going out.</td></tr>}
                        </tbody>
                        {lines.length > 0 && (
                            <tfoot><tr className="font-medium"><td className="py-2" colSpan={3}>{lines.length} item(s)</td>
                                <td className="text-right">{totalPcs}</td><td className="text-right">{totalWt.toFixed(3)}</td><td></td></tr></tfoot>
                        )}
                    </table>
                </div>

                <div className="flex justify-end gap-2">
                    <Button variant="outline" onClick={() => navigate("/admin/challan")}>Cancel</Button>
                    <Button onClick={save} disabled={create.isPending}>
                        {create.isPending && <Loader2 className="h-4 w-4 animate-spin mr-2" />} Save challan (reserve items)
                    </Button>
                </div>
            </div>
        </div>
    );
};

export default ChallanOutNew;
