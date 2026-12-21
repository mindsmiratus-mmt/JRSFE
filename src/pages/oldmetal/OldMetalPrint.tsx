// Old metal purchase voucher (JRS docs/OldMetal/OLD_METAL_PLAN.md, OM1). Opens in its own tab and is printed by the browser
// (no server PDF). Staff choose the copies and the paper size, then press Print.
import { useState } from "react";
import { useParams } from "react-router-dom";
import { Loader2, Printer, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { grams, oldMetalError, rupees, useOldMetalPurchaseDetail, type OldMetalDetail } from "@/hooks/useOldMetal";

type Copies = "both" | "customer" | "shop";
type Paper = "A4" | "A5";

const COPY_OPTIONS: { value: Copies; label: string }[] = [
    { value: "both", label: "Customer + shop" },
    { value: "customer", label: "Customer only" },
    { value: "shop", label: "Shop only" },
];

const day = (s?: string | null) => (s ? new Date(s).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : "");

const Copy = ({ d, label }: { d: OldMetalDetail; label: string }) => (
    <section className="om-copy bg-white text-[11px] leading-snug text-gray-900 p-6 shadow-sm print:shadow-none print:p-0">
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
            OLD METAL PURCHASE VOUCHER
            {d.status === "Cancelled" && <span className="ml-2 text-red-700">– CANCELLED</span>}
        </h1>

        <div className="grid grid-cols-2 gap-4 border border-gray-300 rounded p-2 mb-3">
            <dl className="grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5">
                <dt className="text-gray-500">No.</dt><dd className="font-semibold">{d.purchaseNo}</dd>
                <dt className="text-gray-500">Date</dt><dd>{day(d.purchaseDate)}</dd>
            </dl>
            <dl className="grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5">
                <dt className="text-gray-500">Customer</dt><dd className="font-semibold">{d.customerName}</dd>
                {d.customerPhone && <><dt className="text-gray-500">Phone</dt><dd>{d.customerPhone}</dd></>}
            </dl>
        </div>

        <table className="w-full border-collapse">
            <thead>
                <tr className="bg-gray-100">
                    {["Metal", "Purity"].map((h) => <th key={h} className="border border-gray-400 px-1.5 py-1 text-left">{h}</th>)}
                    {["Gross wt", "Fine wt", "Rate / g", "Amount"].map((h) => <th key={h} className="border border-gray-400 px-1.5 py-1 text-right">{h}</th>)}
                </tr>
            </thead>
            <tbody>
                <tr>
                    <td className="border border-gray-400 px-1.5 py-1">{d.metalType}</td>
                    <td className="border border-gray-400 px-1.5 py-1">{d.purity}{d.purityPercent ? ` (${d.purityPercent}%)` : ""}</td>
                    <td className="border border-gray-400 px-1.5 py-1 text-right">{grams(d.grossWeight)}</td>
                    <td className="border border-gray-400 px-1.5 py-1 text-right">{grams(d.fineWeight)}</td>
                    <td className="border border-gray-400 px-1.5 py-1 text-right">{d.rate > 0 ? rupees(d.rate) : "–"}</td>
                    <td className="border border-gray-400 px-1.5 py-1 text-right font-semibold">{rupees(d.totalCost)}</td>
                </tr>
            </tbody>
        </table>

        {d.remarks && <p className="mt-2"><span className="font-semibold">Remarks:</span> {d.remarks}</p>}
        <p className="mt-2 text-[10px] text-gray-600 italic">
            The amount above is credited to the customer's wallet (Return Balance) and can be used against a purchase or paid out.
            I confirm that the metal described above is my own property and I have sold it to the shop.
        </p>

        <div className="grid grid-cols-2 gap-10 mt-12 text-center">
            <div className="border-t border-gray-500 pt-1">For the shop: {d.createdBy}</div>
            <div className="border-t border-gray-500 pt-1">Customer signature</div>
        </div>
    </section>
);

export const OldMetalPrintPage = () => {
    const { id } = useParams();
    const { data: d, isLoading, error } = useOldMetalPurchaseDetail(Number(id) || null);
    const [copies, setCopies] = useState<Copies>("both");
    const [paper, setPaper] = useState<Paper>("A5");

    if (isLoading) return <div className="p-10 flex justify-center"><Loader2 className="h-6 w-6 animate-spin" /></div>;
    if (error || !d) return <div className="p-10 text-center text-red-600">{oldMetalError(error, "Purchase not found.")}</div>;

    const labels = [copies !== "shop" ? "CUSTOMER COPY" : null, copies !== "customer" ? "SHOP COPY" : null].filter((x): x is string => x != null);

    return (
        <div className="om-print min-h-screen bg-gray-100 print:bg-white">
            {/* The global print rule hides everything but marked areas; this page shows its own copies, one per sheet. */}
            <style>{`
                @page { size: ${paper}; margin: 10mm; }
                @media print {
                    .om-print, .om-print * { visibility: visible; }
                    .om-print { position: absolute; inset: 0 auto auto 0; width: 100%; }
                    .om-copy { page-break-after: always; break-after: page; }
                    .om-copy:last-child { page-break-after: auto; break-after: auto; }
                }
            `}</style>

            <div className="print:hidden sticky top-0 z-10 bg-white border-b shadow-sm">
                <div className="max-w-4xl mx-auto px-4 py-3 flex flex-wrap items-center gap-3">
                    <div className="font-semibold mr-auto">Print {d.purchaseNo}</div>
                    <div className="flex rounded-md border overflow-hidden" role="radiogroup" aria-label="Copies">
                        {COPY_OPTIONS.map((o) => (
                            <button key={o.value} type="button" role="radio" aria-checked={copies === o.value} onClick={() => setCopies(o.value)}
                                className={`px-3 py-1.5 text-sm ${copies === o.value ? "bg-gray-900 text-white" : "bg-white hover:bg-gray-50"}`}>{o.label}</button>
                        ))}
                    </div>
                    <div className="flex rounded-md border overflow-hidden" role="radiogroup" aria-label="Paper">
                        {(["A5", "A4"] as Paper[]).map((p) => (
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

export default OldMetalPrintPage;
