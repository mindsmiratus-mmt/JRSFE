// Old metal batch dispatch note (JRS docs/OldMetal/OLD_METAL_PLAN.md, OM4). Opens in its own tab and is printed by the
// browser (no server PDF): one copy for the buyer / refinery and one for the shop. It is a dispatch record, not a tax
// invoice (the sale invoice is made in the accounts software).
import { useState } from "react";
import { useParams } from "react-router-dom";
import { Loader2, Printer, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { grams, oldMetalError } from "@/hooks/useOldMetal";
import { BATCH_KIND_LABEL, useOldMetalBatch, type OldMetalBatchDetail } from "@/hooks/useOldMetalBatch";

type Paper = "A4" | "A5";
const day = (s?: string | null) => (s ? new Date(s).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : "");

const Copy = ({ d, label }: { d: OldMetalBatchDetail; label: string }) => (
    <section className="omb-copy bg-white text-[11px] leading-snug text-gray-900 p-6 shadow-sm print:shadow-none print:p-0">
        <header className="flex items-start justify-between border-b-2 border-gray-800 pb-2">
            <div>
                <div className="text-lg font-bold tracking-wide">{d.shopDisplayName || d.shopName}</div>
                {d.shopAddress && <div>{d.shopAddress}</div>}
                <div>
                    {d.shopPhone && <>Ph: {d.shopPhone}</>}
                    {d.shopPhone && d.shopGstNo && " · "}
                    {d.shopGstNo && <>GSTIN: {d.shopGstNo}</>}
                </div>
            </div>
            <div className="text-[10px] font-semibold border border-gray-700 rounded px-2 py-0.5 whitespace-nowrap">{label}</div>
        </header>

        <h1 className="text-center text-sm font-bold tracking-wide my-3">
            OLD METAL DISPATCH NOTE
            {d.status === "Cancelled" && <span className="ml-2 text-red-700">– CANCELLED</span>}
        </h1>

        <div className="grid grid-cols-2 gap-4 border border-gray-300 rounded p-2 mb-3">
            <dl className="grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5">
                <dt className="text-gray-500">No.</dt><dd className="font-semibold">{d.batchNo}</dd>
                <dt className="text-gray-500">Date</dt><dd>{day(d.sentDate)}</dd>
                <dt className="text-gray-500">Purpose</dt><dd>{BATCH_KIND_LABEL[d.kind] ?? d.kind}</dd>
            </dl>
            <dl className="grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5">
                <dt className="text-gray-500">{d.kind === "Refine" ? "Refinery" : "Buyer"}</dt><dd className="font-semibold">{d.partyName}</dd>
                <dt className="text-gray-500">Metal</dt><dd>{d.metalType}</dd>
            </dl>
        </div>

        <table className="w-full border-collapse">
            <thead>
                <tr className="bg-gray-100">
                    {["#", "Ref", "Purity"].map((h) => <th key={h} className="border border-gray-400 px-1.5 py-1 text-left">{h}</th>)}
                    {["Gross wt", "Fine wt"].map((h) => <th key={h} className="border border-gray-400 px-1.5 py-1 text-right">{h}</th>)}
                </tr>
            </thead>
            <tbody>
                {d.lines.map((l, i) => (
                    <tr key={l.purchaseId}>
                        <td className="border border-gray-400 px-1.5 py-1">{i + 1}</td>
                        <td className="border border-gray-400 px-1.5 py-1">{l.purchaseNo}</td>
                        <td className="border border-gray-400 px-1.5 py-1">{l.purity ?? ""}</td>
                        <td className="border border-gray-400 px-1.5 py-1 text-right">{grams(l.grossWeight)}</td>
                        <td className="border border-gray-400 px-1.5 py-1 text-right">{grams(l.fineWeight)}</td>
                    </tr>
                ))}
                <tr className="font-semibold">
                    <td className="border border-gray-400 px-1.5 py-1" colSpan={3}>Total ({d.lines.length})</td>
                    <td className="border border-gray-400 px-1.5 py-1 text-right">{grams(d.grossWeight)}</td>
                    <td className="border border-gray-400 px-1.5 py-1 text-right">{grams(d.fineWeight)}</td>
                </tr>
            </tbody>
        </table>

        {d.notes && <p className="mt-2"><span className="font-semibold">Notes:</span> {d.notes}</p>}
        <p className="mt-2 text-[10px] text-gray-600 italic">
            Fine weight is the shop's estimate (gross × purity). This note records the metal handed over; it is not a tax invoice.
        </p>

        <div className="grid grid-cols-2 gap-10 mt-12 text-center">
            <div className="border-t border-gray-500 pt-1">Handed over for the shop: {d.createdBy}</div>
            <div className="border-t border-gray-500 pt-1">Received by ({d.partyName})</div>
        </div>
    </section>
);

export const OldMetalBatchPrintPage = () => {
    const { id } = useParams();
    const { data: d, isLoading, error } = useOldMetalBatch(Number(id) || null);
    const [paper, setPaper] = useState<Paper>("A4");
    const [both, setBoth] = useState(true);

    if (isLoading) return <div className="p-10 flex justify-center"><Loader2 className="h-6 w-6 animate-spin" /></div>;
    if (error || !d) return <div className="p-10 text-center text-red-600">{oldMetalError(error, "Batch not found.")}</div>;

    const labels = both ? [d.kind === "Refine" ? "REFINERY COPY" : "BUYER COPY", "SHOP COPY"] : ["SHOP COPY"];

    return (
        <div className="omb-print min-h-screen bg-gray-100 print:bg-white">
            {/* The global print rule hides everything but marked areas; this page shows its own copies, one per sheet. */}
            <style>{`
                @page { size: ${paper}; margin: 10mm; }
                @media print {
                    .omb-print, .omb-print * { visibility: visible; }
                    .omb-print { position: absolute; inset: 0 auto auto 0; width: 100%; }
                    .omb-copy { page-break-after: always; break-after: page; }
                    .omb-copy:last-child { page-break-after: auto; break-after: auto; }
                }
            `}</style>

            <div className="print:hidden sticky top-0 z-10 bg-white border-b shadow-sm">
                <div className="max-w-4xl mx-auto px-4 py-3 flex flex-wrap items-center gap-3">
                    <div className="font-semibold mr-auto">Print {d.batchNo}</div>
                    <label className="text-sm flex items-center gap-2"><input type="checkbox" checked={both} onChange={(e) => setBoth(e.target.checked)} /> Two copies</label>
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
                {labels.map((label) => <Copy key={label} d={d} label={label} />)}
            </div>
        </div>
    );
};

export default OldMetalBatchPrintPage;
