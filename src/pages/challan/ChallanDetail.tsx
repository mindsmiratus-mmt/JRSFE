// One challan (JRS docs/Challan/P1_PLAN.md §2.2): header, linked challans, items, actions and the complete timeline.
// Every action is decided by the server (the flags below come from it); the screen only shows what this user may do.
import { useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { format } from "date-fns";
import { ClipboardCheck, Loader2, Printer, Truck, Undo2, CalendarClock, XCircle, PackageCheck, ShieldCheck, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { DateInput } from "@/components/ui/DatePicker";
import { PageHeader } from "@/components/ui/PageHeader";
import { toast } from "@/components/ui/toast";
import { stockStateClass, stockStateLabel } from "@/lib/stock/availabilityLabel";
import {
    LINE_STATE_LABEL, STATUS_CLASS, STATUS_LABEL, challanError, newRequestId, openChallanPrint, useCancelChallan, useChallan,
    useDispatchChallan, useExtendChallan, useReceiveBack, useReleaseChallanLine, useReturnToCustomer, useReverseIssue,
    type ChallanDetail, type ChallanDetailLine,
} from "@/hooks/useChallan";

const when = (s: string | null) => (s ? format(new Date(s), "dd MMM yyyy, hh:mm a") : "");
const day = (s: string | null) => (s ? format(new Date(s), "dd MMM yyyy") : "");

type Panel = null | "cancel" | "extend" | "return" | "toCustomer" | { reverseLine: number };

interface ReturnRow { take: boolean; quantity: string; grossWeight: string; condition: "Good" | "Damaged"; conditionNotes: string; weightReason: string; }

export const ChallanDetailPage = () => {
    const { id } = useParams();
    const challanId = Number(id) || null;
    const { data: c, isLoading, isError, error } = useChallan(challanId);

    if (isLoading) return <div className="p-6"><Loader2 className="h-5 w-5 animate-spin" /></div>;
    if (isError || !c) return <div className="p-6 text-sm text-red-600">{challanError(error, "Challan not found.")}</div>;
    return <ChallanView c={c} />;
};

const ChallanView = ({ c }: { c: ChallanDetail }) => {
    const navigate = useNavigate();
    const dispatch = useDispatchChallan();
    const cancel = useCancelChallan();
    const extend = useExtendChallan();
    const receive = useReceiveBack();
    const reverse = useReverseIssue();
    const release = useReleaseChallanLine();
    const toCustomer = useReturnToCustomer();

    const [panel, setPanel] = useState<Panel>(null);
    const [reason, setReason] = useState("");
    const [newDate, setNewDate] = useState<string | null>(c.expectedReturnDate?.slice(0, 10) ?? null);
    const [returns, setReturns] = useState<Record<number, ReturnRow>>({});
    const [handBack, setHandBack] = useState<Record<number, boolean>>({});
    const [collectedBy, setCollectedBy] = useState("");
    const [collectedPhone, setCollectedPhone] = useState("");
    // One id per return / hand-back being entered: a retried save returns the document already saved.
    const returnRequestId = useRef(newRequestId());
    const handBackRequestId = useRef(newRequestId());

    const busy = dispatch.isPending || cancel.isPending || extend.isPending || receive.isPending || reverse.isPending || release.isPending || toCustomer.isPending;
    const fail = (fallback: string) => (e: unknown) => toast.error(challanError(e, fallback));
    const close = () => { setPanel(null); setReason(""); };

    const openLines = c.lines.filter((l) => l.lineKind === "StoreItem" && (l.lineState === "Out" || l.lineState === "PartlyReturned"));
    const customerLines = c.lines.filter((l) => l.lineKind === "CustomerGoods" && l.lineState === "Received");
    const isCustomerGoods = c.lines.some((l) => l.lineKind === "CustomerGoods");

    const startReturn = () => {
        const init: Record<number, ReturnRow> = {};
        for (const l of openLines)
            init[l.id] = { take: !l.isBulk, quantity: String(l.outstandingQuantity), grossWeight: l.isBulk ? "" : l.grossWeight.toFixed(3), condition: "Good", conditionNotes: "", weightReason: "" };
        setReturns(init);
        returnRequestId.current = newRequestId();
        setPanel("return");
    };

    const submitReturn = () => {
        const chosen = openLines.filter((l) => returns[l.id]?.take);
        if (chosen.length === 0) { toast.error("Tick the items that came back."); return; }
        receive.mutate({
            id: c.id,
            request: {
                clientRequestId: returnRequestId.current,
                lines: chosen.map((l) => {
                    const r = returns[l.id];
                    return {
                        outLineId: l.id,
                        quantity: l.isBulk ? Number(r.quantity) : 1,
                        grossWeight: r.grossWeight === "" ? null : Number(r.grossWeight),
                        condition: r.condition,
                        conditionNotes: r.conditionNotes || null,
                        weightReason: r.weightReason || null,
                    };
                }),
            },
        }, {
            onSuccess: (res) => {
                toast.success(`Received back on ${res.movementNo}.`);
                close();
                navigate(`/admin/challan/${res.id}`);
            },
            onError: fail("The return could not be saved. Nothing was changed."),
        });
    };

    const submitHandBack = () => {
        const ids = customerLines.filter((l) => handBack[l.id]).map((l) => l.id);
        if (ids.length === 0) { toast.error("Tick the items handed back."); return; }
        toCustomer.mutate({
            id: c.id,
            request: { clientRequestId: handBackRequestId.current, lineIds: ids, collectedBy: collectedBy || null, collectedPhone: collectedPhone || null },
        }, {
            onSuccess: (res) => { toast.success(`Handed back on ${res.movementNo}.`); close(); navigate(`/admin/challan/${res.id}`); },
            onError: fail("The hand-back could not be saved. Nothing was changed."),
        });
    };

    const setRet = (lineId: number, patch: Partial<ReturnRow>) => setReturns((r) => ({ ...r, [lineId]: { ...r[lineId], ...patch } }));

    return (
        <div className="min-h-screen bg-gray-50">
            <PageHeader
                title={`${c.direction === "OUT" ? "Challan OUT" : "Challan IN"} ${c.movementNo}`}
                icon={<ClipboardCheck className="h-6 w-6" />}
                fullWidth
                rightActions={
                    <div className="flex gap-2">
                        <Button variant="outline" onClick={() => { if (!openChallanPrint(c.id)) toast.error("Allow pop-ups for this site to open the print page."); }}>
                            <Printer className="h-4 w-4 mr-2" /> Print
                        </Button>
                        <Button variant="outline" onClick={() => navigate("/admin/challan")}>All challans</Button>
                    </div>
                }
            />
            <div className="p-4 md:p-6 space-y-4 max-w-6xl">
                {/* Header */}
                <div className="bg-white border rounded-md p-4 grid grid-cols-2 md:grid-cols-4 gap-3 text-sm">
                    <div><div className="text-gray-500 text-xs">Status</div>
                        <span className={`text-xs border rounded px-1.5 py-0.5 ${STATUS_CLASS[c.status] ?? ""}`}>{STATUS_LABEL[c.status] ?? c.status}</span>
                        {c.isOverdue && <span className="ml-1 text-xs border rounded px-1.5 py-0.5 bg-red-50 text-red-700 border-red-200">Overdue</span>}</div>
                    <div><div className="text-gray-500 text-xs">Purpose</div>{c.purposeName}</div>
                    <div><div className="text-gray-500 text-xs">{c.partyLabel}</div>{c.partyName}{c.partyPhone && <div className="text-xs text-gray-500">{c.partyPhone}</div>}{c.partyPlace && <div className="text-xs text-gray-500">{c.partyPlace}</div>}</div>
                    <div><div className="text-gray-500 text-xs">Shop</div>{c.shopName}</div>
                    <div><div className="text-gray-500 text-xs">Challan date</div>{day(c.challanDate)}</div>
                    <div><div className="text-gray-500 text-xs">Created</div>{when(c.createDate)}<div className="text-xs text-gray-500">by {c.createdBy}</div></div>
                    {c.dispatchedAt && <div><div className="text-gray-500 text-xs">Dispatched</div>{when(c.dispatchedAt)}<div className="text-xs text-gray-500">by {c.dispatchedBy}</div></div>}
                    {c.expectedReturnDate && <div><div className="text-gray-500 text-xs">{c.direction === "OUT" ? "Return by" : "Ready by"}</div>{day(c.expectedReturnDate)}</div>}
                    {c.direction === "OUT" && c.returnable === false && (
                        <div><div className="text-gray-500 text-xs">Return</div>Not returnable
                            <div className="text-xs text-gray-500">{c.status === "PendingDispatch" ? "Removed from stock for good when an Admin dispatches it" : "Given away permanently; no invoice"}</div></div>
                    )}
                    {c.porterName && <div><div className="text-gray-500 text-xs">Carried by</div>{c.porterName}</div>}
                    {c.cancelledAt && <div className="col-span-2"><div className="text-gray-500 text-xs">Cancelled</div>{when(c.cancelledAt)} by {c.cancelledBy}: {c.cancelReason}</div>}
                    {c.reason && <div className="col-span-2"><div className="text-gray-500 text-xs">Reason</div>{c.reason}</div>}
                    {c.remarks && <div className="col-span-2"><div className="text-gray-500 text-xs">Remarks</div>{c.remarks}</div>}
                    {c.linked.length > 0 && (
                        <div className="col-span-2 md:col-span-4"><div className="text-gray-500 text-xs">Linked</div>
                            <div className="flex flex-wrap gap-2">
                                {c.linked.map((l) => (
                                    <Link key={l.id} to={`/admin/challan/${l.id}`} className="text-blue-700 hover:underline">
                                        {l.movementNo} <span className="text-gray-500">({l.direction}, {STATUS_LABEL[l.status] ?? l.status}, {day(l.date)})</span>
                                    </Link>
                                ))}
                            </div>
                        </div>
                    )}
                </div>

                {/* Actions */}
                <div className="flex flex-wrap gap-2 items-center">
                    {c.canDispatch && (
                        <Button disabled={busy} onClick={() => dispatch.mutate(c.id, {
                            onSuccess: () => toast.success(c.returnable === false
                                ? `${c.movementNo} dispatched. The items are permanently issued and removed from stock.`
                                : `${c.movementNo} dispatched. The items are now out of the shop.`),
                            onError: fail("The challan could not be dispatched. Nothing was changed."),
                        })}><Truck className="h-4 w-4 mr-2" /> {c.returnable === false ? "Goods checked – issue permanently" : "Goods checked – dispatch"}</Button>
                    )}
                    {c.status === "PendingDispatch" && !c.canDispatch && c.dispatchNote && <span className="text-sm text-amber-700">{c.dispatchNote}</span>}
                    {c.canReceiveBack && <Button disabled={busy} onClick={startReturn}><Undo2 className="h-4 w-4 mr-2" /> Receive back</Button>}
                    {c.canExtend && <Button variant="outline" disabled={busy} onClick={() => setPanel("extend")}><CalendarClock className="h-4 w-4 mr-2" /> Extend return date</Button>}
                    {c.canReturnToCustomer && <Button disabled={busy} onClick={() => { handBackRequestId.current = newRequestId(); setHandBack({}); setPanel("toCustomer"); }}><PackageCheck className="h-4 w-4 mr-2" /> Hand back to customer</Button>}
                    {c.canCancel && <Button variant="outline" disabled={busy} onClick={() => setPanel("cancel")}><XCircle className="h-4 w-4 mr-2" /> Cancel challan</Button>}
                </div>

                {/* Inline action panels */}
                {panel === "cancel" && (
                    <div className="bg-white border rounded-md p-4 space-y-2">
                        <Label>Why is this challan cancelled? The reserved items go back to stock.</Label>
                        <Input value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} autoFocus />
                        <div className="flex gap-2">
                            <Button variant="destructive" disabled={busy || !reason.trim()} onClick={() => cancel.mutate({ id: c.id, reason }, {
                                onSuccess: () => { toast.success(`${c.movementNo} cancelled.`); close(); }, onError: fail("The challan could not be cancelled."),
                            })}>Cancel challan</Button>
                            <Button variant="outline" onClick={close}>Back</Button>
                        </div>
                    </div>
                )}
                {panel === "extend" && (
                    <div className="bg-white border rounded-md p-4 grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
                        <div className="space-y-1"><Label>New return date</Label><DateInput value={newDate} onValueChange={setNewDate} /></div>
                        <div className="space-y-1"><Label>Reason</Label><Input value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} /></div>
                        <div className="flex gap-2">
                            <Button disabled={busy || !newDate || !reason.trim()} onClick={() => extend.mutate({ id: c.id, expectedReturnDate: newDate!, reason }, {
                                onSuccess: () => { toast.success("Return date extended."); close(); }, onError: fail("The return date could not be changed."),
                            })}>Save</Button>
                            <Button variant="outline" onClick={close}>Back</Button>
                        </div>
                    </div>
                )}
                {panel === "return" && (
                    <div className="bg-white border rounded-md p-4 space-y-3">
                        <p className="text-sm text-gray-600">Tick what came back. Each return gets its own Challan IN number; anything not ticked stays outstanding.
                            A damaged piece goes <b>on hold</b> (not for sale) until another staff member releases it.</p>
                        <table className="w-full text-sm">
                            <thead><tr className="border-b text-left text-gray-600">
                                <th className="py-2">Back</th><th>Item</th><th className="text-right">Outstanding</th><th className="text-right">Pcs back</th>
                                <th className="text-right">Weight back g</th><th>Condition</th><th>Notes / weight reason</th>
                            </tr></thead>
                            <tbody>
                                {openLines.map((l) => {
                                    const r = returns[l.id];
                                    if (!r) return null;
                                    return (
                                        <tr key={l.id} className="border-b align-top">
                                            <td className="py-2"><input type="checkbox" checked={r.take} onChange={(e) => setRet(l.id, { take: e.target.checked })} /></td>
                                            <td>{l.tagNumber} · {l.itemName}</td>
                                            <td className="text-right whitespace-nowrap">{l.outstandingQuantity} pcs / {l.outstandingWeight.toFixed(3)} g</td>
                                            <td className="text-right">{l.isBulk
                                                ? <Input className="w-20 ml-auto text-right" type="number" min={1} max={l.outstandingQuantity} value={r.quantity} onChange={(e) => setRet(l.id, { quantity: e.target.value })} />
                                                : 1}</td>
                                            <td className="text-right"><Input className="w-28 ml-auto text-right" type="number" min={0} step="0.001" value={r.grossWeight}
                                                placeholder={l.isBulk ? "required" : ""} onChange={(e) => setRet(l.id, { grossWeight: e.target.value })} /></td>
                                            <td>
                                                <select className="border rounded px-2 py-1" value={r.condition} disabled={l.isBulk}
                                                    onChange={(e) => setRet(l.id, { condition: e.target.value as "Good" | "Damaged" })}>
                                                    <option value="Good">Good</option>
                                                    <option value="Damaged">Damaged</option>
                                                </select>
                                            </td>
                                            <td className="space-y-1">
                                                {r.condition === "Damaged" && <Input placeholder="Describe the damage *" maxLength={300} value={r.conditionNotes} onChange={(e) => setRet(l.id, { conditionNotes: e.target.value })} />}
                                                <Input placeholder="Reason if the weight differs" maxLength={200} value={r.weightReason} onChange={(e) => setRet(l.id, { weightReason: e.target.value })} />
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                        <div className="flex gap-2">
                            <Button disabled={busy} onClick={submitReturn}>{receive.isPending && <Loader2 className="h-4 w-4 animate-spin mr-2" />} Save return</Button>
                            <Button variant="outline" onClick={close}>Back</Button>
                        </div>
                    </div>
                )}
                {panel === "toCustomer" && (
                    <div className="bg-white border rounded-md p-4 space-y-3">
                        <p className="text-sm text-gray-600">Tick the items handed back. A delivery acknowledgement (Challan OUT) is created for the customer to sign.</p>
                        {customerLines.map((l) => (
                            <label key={l.id} className="flex gap-2 items-center text-sm">
                                <input type="checkbox" checked={!!handBack[l.id]} onChange={(e) => setHandBack((h) => ({ ...h, [l.id]: e.target.checked }))} />
                                {l.description} · {l.quantity} pcs · {l.grossWeight.toFixed(3)} g
                            </label>
                        ))}
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                            <div className="space-y-1"><Label>Collected by (blank = the customer)</Label><Input value={collectedBy} maxLength={200} onChange={(e) => setCollectedBy(e.target.value)} /></div>
                            <div className="space-y-1"><Label>Their phone</Label><Input value={collectedPhone} maxLength={20} onChange={(e) => setCollectedPhone(e.target.value)} /></div>
                        </div>
                        <div className="flex gap-2">
                            <Button disabled={busy} onClick={submitHandBack}>Save hand-back</Button>
                            <Button variant="outline" onClick={close}>Back</Button>
                        </div>
                    </div>
                )}
                {panel !== null && typeof panel === "object" && (
                    <div className="bg-white border rounded-md p-4 space-y-2">
                        <Label>Reverse the issue of this line (recorded in error: the item never left). It goes back to stock and the history keeps both steps.</Label>
                        <Input value={reason} maxLength={180} placeholder="Reason" onChange={(e) => setReason(e.target.value)} autoFocus />
                        <div className="flex gap-2">
                            <Button variant="destructive" disabled={busy || !reason.trim()} onClick={() => reverse.mutate({ id: c.id, lineId: panel.reverseLine, reason }, {
                                onSuccess: () => { toast.success("Issue reversed."); close(); }, onError: fail("The issue could not be reversed."),
                            })}>Reverse issue</Button>
                            <Button variant="outline" onClick={close}>Back</Button>
                        </div>
                    </div>
                )}

                {/* Lines */}
                <div className="bg-white border rounded-md p-4">
                    <table className="w-full text-sm">
                        <thead><tr className="border-b text-left text-gray-600">
                            <th className="py-2">{isCustomerGoods ? "Description" : "Tag / item"}</th><th>Metal / purity</th>
                            <th className="text-right">Pcs</th><th className="text-right">Gross g</th>
                            {!isCustomerGoods && c.direction === "OUT" && <th className="text-right">Back</th>}
                            <th>State</th>{!isCustomerGoods && <th>Stock now</th>}<th></th>
                        </tr></thead>
                        <tbody>
                            {c.lines.map((l) => <LineRow key={l.id} c={c} l={l} isCustomerGoods={isCustomerGoods} busy={busy}
                                onReverse={() => { setReason(""); setPanel({ reverseLine: l.id }); }}
                                onRelease={() => release.mutate({ id: c.id, lineId: l.id }, {
                                    onSuccess: () => toast.success(`${l.tagNumber ?? "Item"} released for sale.`), onError: fail("The item could not be released."),
                                })} />)}
                        </tbody>
                    </table>
                </div>

                {/* Timeline */}
                <div className="bg-white border rounded-md p-4">
                    <h3 className="font-medium mb-2">Timeline</h3>
                    <ol className="space-y-2 text-sm">
                        {c.timeline.map((t, i) => (
                            <li key={i} className="flex gap-3">
                                <span className="text-gray-500 whitespace-nowrap w-44">{when(t.occurredAt)}</span>
                                <span>
                                    <span className="font-medium">{t.title}</span>
                                    {t.tagNumber && <span className="text-gray-500"> · {t.tagNumber}</span>}
                                    {t.note && <span className="text-gray-700"> – {t.note}</span>}
                                    {t.recordedBy && <span className="text-gray-500"> ({t.recordedBy})</span>}
                                </span>
                            </li>
                        ))}
                        {c.timeline.length === 0 && <li className="text-gray-500">Nothing recorded yet.</li>}
                    </ol>
                </div>
            </div>
        </div>
    );
};

const LineRow = ({ c, l, isCustomerGoods, busy, onReverse, onRelease }: {
    c: ChallanDetail; l: ChallanDetailLine; isCustomerGoods: boolean; busy: boolean; onReverse: () => void; onRelease: () => void;
}) => (
    <tr className="border-b align-top">
        <td className="py-2">
            {isCustomerGoods ? l.description : <><span className="font-medium">{l.tagNumber}</span> · {l.itemName}</>}
            {l.condition === "Damaged" && <div className="text-xs text-red-700">Damaged: {l.conditionNotes}</div>}
            {l.condition !== "Damaged" && l.conditionNotes && <div className="text-xs text-gray-500">{l.conditionNotes}</div>}
        </td>
        <td>{l.metalType} {l.purity}</td>
        <td className="text-right">{l.quantity}</td>
        <td className="text-right">{l.grossWeight.toFixed(3)}{isCustomerGoods && l.stoneWeight > 0 && <div className="text-xs text-gray-500">stone {l.stoneWeight.toFixed(3)}</div>}</td>
        {!isCustomerGoods && c.direction === "OUT" && <td className="text-right whitespace-nowrap">{l.returnedQuantity > 0 ? `${l.returnedQuantity} pcs / ${l.returnedWeight.toFixed(3)} g` : "–"}</td>}
        <td>{LINE_STATE_LABEL[l.lineState] ?? l.lineState}</td>
        {!isCustomerGoods && <td>{l.currentStatus && <span className={`text-xs border rounded px-1.5 py-0.5 ${stockStateClass(l.currentStatus)}`}>{stockStateLabel(l.currentStatus)}</span>}</td>}
        <td className="text-right whitespace-nowrap">
            {l.canRelease && <Button size="sm" disabled={busy} onClick={onRelease}><ShieldCheck className="h-4 w-4 mr-1" /> Checked – release for sale</Button>}
            {l.canReverse && <Button size="sm" variant="ghost" disabled={busy} onClick={onReverse}><RotateCcw className="h-4 w-4 mr-1" /> Reverse issue</Button>}
        </td>
    </tr>
);

export default ChallanDetailPage;
