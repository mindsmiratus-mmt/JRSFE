// Challan print page (opens in its own tab from the challan screen or the register). It is printed by the browser:
// nothing is generated or stored on the server. Staff choose the copies and the paper size, then press Print.
import { useState } from "react";
import { useParams } from "react-router-dom";
import { Loader2, Printer, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { challanError, useChallan, type ChallanDetail } from "@/hooks/useChallan";

type Copies = "both" | "original" | "duplicate";
type Paper = "A4" | "A5";

const COPY_OPTIONS: { value: Copies; label: string }[] = [
    { value: "both", label: "Original + duplicate" },
    { value: "original", label: "Original only" },
    { value: "duplicate", label: "Duplicate only" },
];

const g = (n: number) => n.toFixed(3);
const day = (s?: string | null) => (s ? new Date(s).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : "");

/** The closing note that says what this document is (and is not). */
const footNote = (c: ChallanDetail, customerGoods: boolean) => {
    if (customerGoods && c.direction === "IN") return "These goods belong to the customer and are held for the stated purpose. Please bring this receipt when collecting.";
    if (c.direction === "OUT" && !customerGoods && c.returnable === false) return "Goods issued permanently without payment; not returnable. This is not a sale invoice.";
    if (c.direction === "OUT" && !customerGoods) return "Goods sent on a returnable basis; they remain the property of the shop until invoiced.";
    return "";
};

const Copy = ({ c, label }: { c: ChallanDetail; label: string }) => {
    const customerGoods = c.lines.some((l) => l.lineKind === "CustomerGoods");
    const draft = c.status === "PendingDispatch";
    const cancelled = c.status === "Cancelled";
    const against = c.linked.find((x) => x.id === c.linkedMovementId);
    const totalQty = c.lines.reduce((s, l) => s + l.quantity, 0);
    const totalGross = c.lines.reduce((s, l) => s + l.grossWeight, 0);
    const totalOther = c.lines.reduce((s, l) => s + (customerGoods ? l.stoneWeight : l.netWeight), 0);
    const note = footNote(c, customerGoods);

    return (
        <section className="challan-copy bg-white text-[11px] leading-snug text-gray-900 p-6 shadow-sm print:shadow-none print:p-0">
            <header className="flex items-start justify-between border-b-2 border-gray-800 pb-2">
                <div>
                    <div className="text-lg font-bold tracking-wide">{c.shopDisplayName || c.shopName}</div>
                    {c.shopAddress && <div>{c.shopAddress}</div>}
                    <div>
                        {c.shopPhone && <>Ph: {c.shopPhone}</>}
                        {c.shopPhone && c.shopGstNo && " · "}
                        {c.shopGstNo && <>GSTIN: {c.shopGstNo}</>}
                    </div>
                </div>
                <div className="text-[10px] font-semibold border border-gray-700 rounded px-2 py-0.5 whitespace-nowrap">{label}</div>
            </header>

            <h1 className="text-center text-sm font-bold tracking-wide my-3">
                {c.documentTitle}
                {draft && <span className="ml-2 text-amber-700">– DRAFT, NOT DISPATCHED</span>}
                {cancelled && <span className="ml-2 text-red-700">– CANCELLED</span>}
            </h1>

            <div className="grid grid-cols-2 gap-4 border border-gray-300 rounded p-2 mb-3">
                <dl className="grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5">
                    <dt className="text-gray-500">No.</dt><dd className="font-semibold">{c.movementNo}</dd>
                    <dt className="text-gray-500">Date</dt><dd>{day(c.challanDate || c.createDate)}</dd>
                    <dt className="text-gray-500">Purpose</dt><dd>{c.purposeName}</dd>
                    {against && <><dt className="text-gray-500">Against</dt><dd>{against.movementNo}</dd></>}
                    {c.expectedReturnDate && <><dt className="text-gray-500">{c.direction === "OUT" ? "Return by" : "Ready by"}</dt><dd className="font-semibold">{day(c.expectedReturnDate)}</dd></>}
                    {c.direction === "OUT" && c.returnable === false && <><dt className="text-gray-500">Return</dt><dd className="font-semibold">Not returnable</dd></>}
                </dl>
                <dl className="grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5">
                    <dt className="text-gray-500">{c.partyLabel}</dt><dd className="font-semibold">{c.partyName}</dd>
                    {c.partyPhone && <><dt className="text-gray-500">Phone</dt><dd>{c.partyPhone}</dd></>}
                    {c.partyPlace && <><dt className="text-gray-500">Place</dt><dd>{c.partyPlace}</dd></>}
                    {c.porterName && <><dt className="text-gray-500">Carried by</dt><dd>{c.porterName}</dd></>}
                </dl>
            </div>

            <table className="w-full border-collapse">
                <thead>
                    <tr className="bg-gray-100">
                        {["#", "Tag", "Description", "Metal", "Purity"].map((h) => <th key={h} className="border border-gray-400 px-1.5 py-1 text-left">{h}</th>)}
                        {["Pcs", "Gross g", customerGoods ? "Stone g" : "Net g"].map((h) => <th key={h} className="border border-gray-400 px-1.5 py-1 text-right">{h}</th>)}
                    </tr>
                </thead>
                <tbody>
                    {c.lines.map((l, i) => {
                        const extra = [l.condition === "Damaged" ? "DAMAGED" : null, l.conditionNotes].filter(Boolean).join("; ");
                        return (
                            <tr key={l.id} className="break-inside-avoid">
                                <td className="border border-gray-400 px-1.5 py-1">{i + 1}</td>
                                <td className="border border-gray-400 px-1.5 py-1">{customerGoods ? "" : l.tagNumber}</td>
                                <td className="border border-gray-400 px-1.5 py-1">
                                    {customerGoods ? l.description : <>{l.itemName}{l.categoryName && <span className="text-gray-500"> ({l.categoryName})</span>}</>}
                                    {extra && <div className="text-[10px] text-gray-600">{extra}</div>}
                                </td>
                                <td className="border border-gray-400 px-1.5 py-1">{l.metalType}</td>
                                <td className="border border-gray-400 px-1.5 py-1">{l.purity}</td>
                                <td className="border border-gray-400 px-1.5 py-1 text-right">{l.quantity}</td>
                                <td className="border border-gray-400 px-1.5 py-1 text-right">{g(l.grossWeight)}</td>
                                <td className="border border-gray-400 px-1.5 py-1 text-right">{g(customerGoods ? l.stoneWeight : l.netWeight)}</td>
                            </tr>
                        );
                    })}
                </tbody>
                <tfoot>
                    <tr className="font-semibold bg-gray-50">
                        <td colSpan={5} className="border border-gray-400 px-1.5 py-1">Total ({c.lines.length} item{c.lines.length === 1 ? "" : "s"})</td>
                        <td className="border border-gray-400 px-1.5 py-1 text-right">{totalQty}</td>
                        <td className="border border-gray-400 px-1.5 py-1 text-right">{g(totalGross)}</td>
                        <td className="border border-gray-400 px-1.5 py-1 text-right">{g(totalOther)}</td>
                    </tr>
                </tfoot>
            </table>

            {c.reason && <p className="mt-2"><span className="font-semibold">Reason:</span> {c.reason}</p>}
            {c.remarks && <p className="mt-1"><span className="font-semibold">Remarks:</span> {c.remarks}</p>}
            {note && <p className="mt-2 text-[10px] text-gray-600 italic">{note}</p>}

            <div className="grid grid-cols-3 gap-6 mt-12 text-center">
                <div className="border-t border-gray-500 pt-1">Prepared by: {c.createdBy}</div>
                <div className="border-t border-gray-500 pt-1">{c.dispatchedBy ? `Dispatched by: ${c.dispatchedBy}` : "Checked / dispatched by"}</div>
                <div className="border-t border-gray-500 pt-1">{c.partyLabel} signature</div>
            </div>
        </section>
    );
};

export const ChallanPrintPage = () => {
    const { id } = useParams();
    const { data: c, isLoading, error } = useChallan(Number(id) || null);
    const [copies, setCopies] = useState<Copies>("both");
    const [paper, setPaper] = useState<Paper>("A4");

    if (isLoading) return <div className="p-10 flex justify-center"><Loader2 className="h-6 w-6 animate-spin" /></div>;
    if (error || !c) return <div className="p-10 text-center text-red-600">{challanError(error, "Challan not found.")}</div>;

    const labels = [
        copies !== "duplicate" ? `ORIGINAL – ${c.partyLabel.toUpperCase()}` : null,
        copies !== "original" ? "DUPLICATE – SHOP" : null,
    ].filter((x): x is string => x != null);

    return (
        <div className="challan-print min-h-screen bg-gray-100 print:bg-white">
            {/* The global print rule hides everything but marked areas; this page shows its own copies, one per sheet. */}
            <style>{`
                @page { size: ${paper}; margin: 10mm; }
                @media print {
                    .challan-print, .challan-print * { visibility: visible; }
                    .challan-print { position: absolute; inset: 0 auto auto 0; width: 100%; }
                    .challan-copy { page-break-after: always; break-after: page; }
                    .challan-copy:last-child { page-break-after: auto; break-after: auto; }
                }
            `}</style>

            <div className="print:hidden sticky top-0 z-10 bg-white border-b shadow-sm">
                <div className="max-w-4xl mx-auto px-4 py-3 flex flex-wrap items-center gap-3">
                    <div className="font-semibold mr-auto">Print {c.movementNo}</div>
                    <div className="flex rounded-md border overflow-hidden" role="radiogroup" aria-label="Copies">
                        {COPY_OPTIONS.map((o) => (
                            <button key={o.value} type="button" role="radio" aria-checked={copies === o.value} onClick={() => setCopies(o.value)}
                                className={`px-3 py-1.5 text-sm ${copies === o.value ? "bg-gray-900 text-white" : "bg-white hover:bg-gray-50"}`}>{o.label}</button>
                        ))}
                    </div>
                    <div className="flex rounded-md border overflow-hidden" role="radiogroup" aria-label="Paper">
                        {(["A4", "A5"] as Paper[]).map((p) => (
                            <button key={p} type="button" role="radio" aria-checked={paper === p} onClick={() => setPaper(p)}
                                className={`px-3 py-1.5 text-sm ${paper === p ? "bg-gray-900 text-white" : "bg-white hover:bg-gray-50"}`}>{p}</button>
                        ))}
                    </div>
                    <Button onClick={() => window.print()}><Printer className="h-4 w-4 mr-2" /> Print</Button>
                    <Button variant="outline" onClick={() => window.close()}><X className="h-4 w-4 mr-2" /> Close</Button>
                </div>
            </div>

            <div className={`mx-auto py-6 space-y-6 print:py-0 print:space-y-0 ${paper === "A5" ? "max-w-[148mm]" : "max-w-[210mm]"}`}>
                {labels.map((label) => <Copy key={label} c={c} label={label} />)}
            </div>
        </div>
    );
};

export default ChallanPrintPage;
