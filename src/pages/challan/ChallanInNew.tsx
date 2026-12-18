// Customer goods IN (JRS docs/Challan/P1_PLAN.md §1.2): a customer's own jewellery received for repair or valuation.
// These goods are NOT shop stock: no tag, no stock entry, no item history. They go back on a linked OUT from the detail page.
// Returns of our own goods are received from the Challan OUT itself ("Receive back"), not here.
import { useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowDownToLine, Loader2, Plus, Trash2 } from "lucide-react";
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
import { useShops } from "@/hooks/useShop";
import { challanError, newRequestId, useChallanPurposes, useCreateCustomerIn } from "@/hooks/useChallan";

interface GoodsLine {
    description: string;
    metalType: string;
    purity: string;
    quantity: string;
    grossWeight: string;
    stoneWeight: string;
    conditionNotes: string;
}

const emptyLine = (): GoodsLine => ({ description: "", metalType: "Gold", purity: "", quantity: "1", grossWeight: "", stoneWeight: "", conditionNotes: "" });

export const ChallanInNew = () => {
    const navigate = useNavigate();
    const { selectedShop } = useAuth();
    const { data: purposes = [] } = useChallanPurposes();
    const inPurposes = purposes.filter((p) => p.direction === "IN" && p.staffCreatable);
    const { data: customers = [] } = useAllCustomer();
    const { data: shopsResponse } = useShops({ pageSize: 1000 });
    const shops = shopsResponse?.data || [];
    const create = useCreateCustomerIn();

    const requestId = useRef(newRequestId());
    const [purposeCode, setPurposeCode] = useState("");
    const [shopId, setShopId] = useState<number | null>(selectedShop?.id ?? null);
    const [customerId, setCustomerId] = useState<number | null>(null);
    const [readyBy, setReadyBy] = useState<string | null>(null);
    const [remarks, setRemarks] = useState("");
    const [lines, setLines] = useState<GoodsLine[]>([emptyLine()]);
    const isRepair = purposeCode === "CUST_REPAIR";

    const set = (i: number, patch: Partial<GoodsLine>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));

    const save = () => {
        if (!purposeCode) { toast.error("Choose repair or valuation."); return; }
        if (!customerId) { toast.error("Select the customer."); return; }
        for (const [i, l] of lines.entries()) {
            if (!l.description.trim()) { toast.error(`Line ${i + 1}: describe the item.`); return; }
            if (!(Number(l.quantity) > 0)) { toast.error(`Line ${i + 1}: enter the pieces.`); return; }
            if (!(Number(l.grossWeight) > 0)) { toast.error(`Line ${i + 1}: weigh the item and enter the gross weight.`); return; }
            if (Number(l.stoneWeight) < 0) { toast.error(`Line ${i + 1}: stone weight cannot be negative.`); return; }
            if (isRepair && !l.conditionNotes.trim()) { toast.error(`Line ${i + 1}: note the condition and the work needed.`); return; }
        }
        create.mutate({
            clientRequestId: requestId.current,
            purpose: purposeCode,
            shopId: selectedShop?.id ?? shopId,
            customerId,
            expectedReturnDate: readyBy,
            remarks: remarks || null,
            lines: lines.map((l) => ({
                description: l.description.trim(),
                metalType: l.metalType || null,
                purity: l.purity || null,
                quantity: Number(l.quantity),
                grossWeight: Number(l.grossWeight),
                stoneWeight: Number(l.stoneWeight) || 0,
                conditionNotes: l.conditionNotes || null,
            })),
        }, {
            onSuccess: (r) => {
                toast.success(`Receipt ${r.movementNo} saved. Print it for the customer.`);
                navigate(`/admin/challan/${r.id}`);
            },
            onError: (e) => toast.error(challanError(e, "The receipt could not be saved. Nothing was changed.")),
        });
    };

    return (
        <div className="min-h-screen bg-gray-50">
            <PageHeader title="Customer goods IN" icon={<ArrowDownToLine className="h-6 w-6" />} fullWidth
                rightActions={<Button variant="outline" onClick={() => navigate("/admin/challan")}>Back to register</Button>} />
            <div className="p-4 md:p-6 space-y-4 max-w-6xl">
                <p className="text-sm text-gray-600">
                    For a customer's own jewellery received for repair or valuation. It is not added to shop stock.
                    To take our own goods back, open the Challan OUT and use <b>Receive back</b>.
                </p>
                <div className="bg-white border rounded-md p-4 grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div className="space-y-1"><Label>Purpose *</Label>
                        <SearchableSelect value={purposeCode || undefined} placeholder="Repair or valuation"
                            onChange={(v) => setPurposeCode(v ? String(v) : "")}
                            options={inPurposes.map((p) => ({ value: p.code, label: p.name }))} /></div>
                    <div className="space-y-1"><Label>Customer *</Label>
                        <SearchableSelect value={customerId ?? undefined} placeholder="Search customer by name or phone"
                            onChange={(v) => setCustomerId(v ? Number(v) : null)}
                            options={customers.map((c) => ({ value: c.id, label: `${c.name}${c.phone ? ` · ${c.phone}` : ""}` }))} /></div>
                    <div className="space-y-1"><Label>At shop</Label>
                        {selectedShop
                            ? <Input value={selectedShop.name} disabled />
                            : <SearchableSelect value={shopId ?? undefined} placeholder="Choose the shop"
                                onChange={(v) => setShopId(v ? Number(v) : null)}
                                options={shops.map((s) => ({ value: s.id, label: s.name }))} />}
                    </div>
                    <div className="space-y-1"><Label>Ready by (promised to customer)</Label>
                        <DateInput value={readyBy} onValueChange={(v) => setReadyBy(v)} /></div>
                    <div className="space-y-1 md:col-span-2"><Label>Remarks</Label>
                        <Textarea value={remarks} maxLength={500} rows={1} onChange={(e) => setRemarks(e.target.value)} /></div>
                </div>

                <div className="bg-white border rounded-md p-4 space-y-3">
                    <table className="w-full text-sm">
                        <thead><tr className="border-b text-left text-gray-600">
                            <th className="py-2">Description *</th><th>Metal</th><th>Purity</th><th className="text-right">Pcs *</th>
                            <th className="text-right">Gross g *</th><th className="text-right">Stone g</th><th>{isRepair ? "Condition / work needed *" : "Condition"}</th><th></th>
                        </tr></thead>
                        <tbody>
                            {lines.map((l, i) => (
                                <tr key={i} className="border-b align-top">
                                    <td className="py-2 pr-2"><Input value={l.description} maxLength={300} placeholder="e.g. Gold ring with red stone" onChange={(e) => set(i, { description: e.target.value })} /></td>
                                    <td className="pr-2"><Input className="w-24" value={l.metalType} maxLength={50} onChange={(e) => set(i, { metalType: e.target.value })} /></td>
                                    <td className="pr-2"><Input className="w-20" value={l.purity} maxLength={50} placeholder="22K" onChange={(e) => set(i, { purity: e.target.value })} /></td>
                                    <td className="pr-2"><Input className="w-16 text-right" type="number" min={1} value={l.quantity} onChange={(e) => set(i, { quantity: e.target.value })} /></td>
                                    <td className="pr-2"><Input className="w-24 text-right" type="number" min={0} step="0.001" value={l.grossWeight} onChange={(e) => set(i, { grossWeight: e.target.value })} /></td>
                                    <td className="pr-2"><Input className="w-24 text-right" type="number" min={0} step="0.001" value={l.stoneWeight} onChange={(e) => set(i, { stoneWeight: e.target.value })} /></td>
                                    <td className="pr-2"><Input value={l.conditionNotes} maxLength={300} placeholder="Scratches, stone missing…" onChange={(e) => set(i, { conditionNotes: e.target.value })} /></td>
                                    <td>{lines.length > 1 && <Button variant="ghost" size="sm" onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4" /></Button>}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                    <Button variant="outline" size="sm" onClick={() => setLines((ls) => [...ls, emptyLine()])}><Plus className="h-4 w-4 mr-1" /> Add item</Button>
                </div>

                <div className="flex justify-end gap-2">
                    <Button variant="outline" onClick={() => navigate("/admin/challan")}>Cancel</Button>
                    <Button onClick={save} disabled={create.isPending}>
                        {create.isPending && <Loader2 className="h-4 w-4 animate-spin mr-2" />} Save receipt
                    </Button>
                </div>
            </div>
        </div>
    );
};

export default ChallanInNew;
