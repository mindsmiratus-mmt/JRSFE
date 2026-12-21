// New Challan OUT (JRS docs/Challan/P1_PLAN.md §1.1): store goods leaving the shop. Staff first say whether the goods
// come back (Returnable: approval, display, repair…) or are given away (Non-returnable: gift, owner use, sample). Saving
// only reserves the pieces (they stay in the shop, not for sale); another staff member (an Admin for some purposes)
// checks the goods and dispatches it. A non-returnable dispatch removes the pieces from stock for good (no invoice).
import { useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowUpFromLine, Loader2, ScanBarcode, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
/** yyyy-MM-dd plus whole days (local dates, no time-zone shift). */
const plusDays = (iso: string, days: number) => { const [y, m, d] = iso.split("-").map(Number); return isoDay(new Date(y, m - 1, d + days)); };
const monthsBack = (months: number) => { const d = new Date(); return isoDay(new Date(d.getFullYear(), d.getMonth() - months, d.getDate())); };

/** Quick choices for the expected return, counted from the challan date. */
const RETURN_DAYS = [3, 7, 15, 30];
/** Same roles as the API (BackDatedBill.AllowedRoles) and the POS back-dated bill. */
const BACK_DATE_ROLES = ["Admin", "Store Manager", "Manager"];

type Movement = "returnable" | "permanent";

const MOVEMENTS: { value: Movement; title: string; hint: string }[] = [
    { value: "returnable", title: "Returnable", hint: "Goods come back: approval, display, exhibition, repair, hallmarking" },
    { value: "permanent", title: "Non-returnable", hint: "Given away for good: gift, owner use, sample / donation" },
];

export const ChallanOutNew = () => {
    const navigate = useNavigate();
    const { selectedShop, user } = useAuth();
    const roleNames = (user as { userRoles?: { role?: { name?: string } }[] } | null)?.userRoles?.map((ur) => ur.role?.name ?? "") ?? [];
    const canBackDate = roleNames.some((r) => BACK_DATE_ROLES.includes(r));
    const today = isoDay(new Date());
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
    // Most challans are returnable: it is chosen when the form opens.
    const [movement, setMovement] = useState<Movement | null>("returnable");
    const [challanDate, setChallanDate] = useState<string>(isoDay(new Date()));
    const returnable = movement === "returnable";
    // Purposes of the chosen movement only (a gift can never be picked as returnable, nor an approval as a gift).
    const movementPurposes = outPurposes.filter((p) => movement != null && (p.returnable !== false) === returnable);
    const [purposeCode, setPurposeCode] = useState<string>("");
    const purpose = outPurposes.find((p) => p.code === purposeCode);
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
    const [lines, setLines] = useState<Line[]>([]);
    const [tag, setTag] = useState("");
    const [looking, setLooking] = useState(false);
    const [scanError, setScanError] = useState<string | null>(null);

    const effectiveShop = selectedShop?.id ?? shopId;

    const choosePurpose = (code: string) => {
        setPurposeCode(code);
        setCustomerId(null); setVendorId(null); setPartyUserName(""); setPartyName("");
    };

    const chooseMovement = (m: Movement) => {
        if (m === movement) return;
        setMovement(m);
        setPurposeCode("");
        setReturnDate(null);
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
        if (!movement) { toast.error("Choose Returnable or Non-returnable."); return; }
        if (!purpose) { toast.error("Choose what the goods are going out for."); return; }
        if (returnable && !returnDate) { toast.error("Choose the expected return date."); return; }
        if (returnable && returnDate && returnDate < challanDate) { toast.error("The expected return date cannot be before the challan date."); return; }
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
            challanDate: challanDate === today ? null : challanDate,
            expectedReturnDate: returnable ? returnDate : null,
            reason: reason || null,
            lines: lines.map((l) => ({
                itemId: l.item.itemId,
                quantity: l.item.isBulk ? Number(l.quantity) : 1,
                grossWeight: l.item.isBulk ? Number(l.grossWeight) : null,
            })),
        }, {
            onSuccess: (r) => {
                toast.success(`Challan ${r.movementNo} saved. ${purpose.adminDispatchOnly ? "An Admin" : "Another staff member or an Admin"} must check the goods and dispatch it.`);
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
                rightActions={<Button variant="outline" onClick={() => navigate("/admin/challan")}>All challans</Button>} />
            <div className="p-4 md:p-6 space-y-4 max-w-6xl">
                <div className="bg-white border rounded-md p-4 space-y-2">
                    <Label>Will the goods come back? *</Label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2" role="radiogroup">
                        {MOVEMENTS.map((m) => (
                            <button key={m.value} type="button" role="radio" aria-checked={movement === m.value}
                                onClick={() => chooseMovement(m.value)}
                                className={`text-left border rounded-md px-3 py-2 transition-colors ${movement === m.value
                                    ? m.value === "returnable" ? "border-violet-500 bg-violet-50 ring-1 ring-violet-500" : "border-gray-700 bg-gray-100 ring-1 ring-gray-700"
                                    : "border-gray-200 hover:bg-gray-50"}`}>
                                <div className="font-medium">{m.title}</div>
                                <div className="text-xs text-gray-600">{m.hint}</div>
                            </button>
                        ))}
                    </div>
                    {movement && (
                        <p className="text-xs text-gray-600">
                            {returnable
                                ? "After saving, the items are reserved (not for sale). Another staff member checks and dispatches them; they then show as Out on Challan until received back."
                                : "After saving, the items are reserved (not for sale). An Admin checks and dispatches them; they are then removed from stock for good. No sale invoice or wallet entry is made."}
                        </p>
                    )}
                </div>

                <div className="bg-white border rounded-md p-4 grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div className="space-y-1"><Label>Purpose *</Label>
                        <SearchableSelect value={purposeCode || undefined}
                            placeholder={movement ? "What are the goods going out for?" : "Choose Returnable or Non-returnable first"}
                            disabled={!movement}
                            onChange={(v) => choosePurpose(v ? String(v) : "")}
                            options={movementPurposes.map((p) => ({ value: p.code, label: p.name }))} />
                        {purpose?.adminDispatchOnly && <p className="text-xs text-amber-700">An Admin must dispatch this challan.</p>}
                    </div>
                    <div className="space-y-1"><Label>From shop</Label>
                        {selectedShop
                            ? <Input value={selectedShop.name} disabled />
                            : <SearchableSelect value={shopId ?? undefined} placeholder="Choose the shop"
                                onChange={(v) => { setShopId(v ? Number(v) : null); setLines([]); }}
                                options={shops.map((s) => ({ value: s.id, label: s.name }))} />}
                    </div>
                    <div className="space-y-1"><Label>Challan date</Label>
                        <DateInput value={challanDate} min={monthsBack(3)} max={today} disabled={!canBackDate}
                            onValueChange={(v) => {
                                const d = v ?? today;
                                setChallanDate(d);
                                if (returnDate && returnDate < d) setReturnDate(null);
                            }} />
                        <p className="text-xs text-gray-500">
                            {canBackDate ? "Change it only for goods that went out on an earlier day (up to 3 months back)." : "Today. An Admin or Manager can enter an earlier date."}
                        </p>
                    </div>

                    {returnable && (
                        <div className="space-y-1 md:col-span-3">
                            <Label>Expected return *</Label>
                            <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                                <div className="flex flex-wrap gap-1.5">
                                    {RETURN_DAYS.map((d) => {
                                        const date = plusDays(challanDate, d);
                                        return (
                                            <button key={d} type="button" onClick={() => setReturnDate(date)}
                                                className={`px-3 py-1.5 text-sm rounded-md border ${returnDate === date ? "bg-violet-600 text-white border-violet-600" : "bg-white hover:bg-gray-50 border-gray-300"}`}>
                                                {d} days
                                            </button>
                                        );
                                    })}
                                </div>
                                <div className="sm:w-56">
                                    <DateInput value={returnDate} min={challanDate} max={plusDays(today, 365)} placeholder="or pick a date"
                                        onValueChange={(v) => setReturnDate(v)} />
                                </div>
                            </div>
                            {purpose?.defaultReturnDays != null && (
                                <p className="text-xs text-gray-500">Usually {purpose.defaultReturnDays} days for {purpose.name.toLowerCase()}; choose what was agreed.</p>
                            )}
                        </div>
                    )}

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
                            {/* One field for the reason and any notes (it prints on the challan). */}
                            <div className="space-y-1"><Label>{purpose.reasonRequired ? "Reason *" : "Reason / notes"}</Label>
                                <Input value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)}
                                    placeholder={returnable ? "Optional, e.g. ring resizing, customer to decide by Monday" : "Why is it given away? e.g. Diwali gift to supplier"} /></div>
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
                        {create.isPending && <Loader2 className="h-4 w-4 animate-spin mr-2" />} {returnable ? "Save challan" : "Save issue note"}
                    </Button>
                </div>
            </div>
        </div>
    );
};

export default ChallanOutNew;
