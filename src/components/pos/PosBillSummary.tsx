import { billBreakdown, inr, roundOffFor, signedInr, type PosCart } from "@/hooks/usePos";

interface Props {
  cart: PosCart | undefined;
  rewardUsed: number;
}

/**
 * Final bill summary (server figures regrouped): Metal Value, Making Charges, Making Charge Discount, Diamond/Stone
 * discounts, Extra Bill Discount, Taxable Value, GST, Bill Total, Round Off, Net Payable. Round Off uses the server's rule
 * (nearest rupee, ₹0.50 up) on the amount after any reward used; the sale is refused if the server's figure differs.
 */
export const PosBillSummary = ({ cart, rewardUsed }: Props) => {
  const b = billBreakdown(cart);
  const billTotal = Number((cart?.grandTotal ?? b.billTotal).toFixed(2));
  const { netPayable, roundOff } = roundOffFor(billTotal - rewardUsed);

  return (
    <div className="bg-white rounded-lg border shadow-sm p-3 text-sm">
      <h3 className="font-semibold text-gray-800 mb-2">Bill Summary</h3>
      <dl className="space-y-1">
        <Line label="Metal Value" value={inr(b.metalValue)} />
        {b.diamondValue > 0 && <Line label="Diamond Value" value={inr(b.diamondValue)} />}
        {b.stoneValue > 0 && <Line label="Stone Value" value={inr(b.stoneValue)} />}
        <Line label="Making Charges" value={inr(b.makingCharges)} />
        {b.makingDiscount > 0.004 && <Line label="Making Charge Discount" value={`− ${inr(b.makingDiscount)}`} green />}
        {b.diamondStoneDiscount > 0.004 && <Line label="Diamond / Stone Discount" value={`− ${inr(b.diamondStoneDiscount)}`} green />}
        {b.extraBillDiscount > 0.004 && <Line label="Extra Bill Discount" value={`− ${inr(b.extraBillDiscount)}`} green strong />}
        {b.couponDiscount > 0.004 && <Line label="Coupon" value={`− ${inr(b.couponDiscount)}`} green />}
        {b.mrpTaxable > 0 && <Line label="MRP Items (excl. GST)" value={inr(b.mrpTaxable)} />}
        <Line label="Taxable Value" value={inr(b.taxable)} border />
        <Line label="GST" value={inr(b.gst)} />
        <Line label="Bill Total" value={inr(billTotal)} border strong />
        {rewardUsed > 0 && <Line label="Reward Used" value={`− ${inr(rewardUsed)}`} green />}
        <Line label="Round Off" value={signedInr(roundOff)} />
      </dl>
      <div className="mt-2 pt-2 border-t-2 border-[#2b463f] flex justify-between items-baseline">
        <span className="font-semibold text-gray-900">Net Payable</span>
        <span className="text-2xl font-bold text-[#2b463f]">{inr(netPayable, 0)}</span>
      </div>
    </div>
  );
};

const Line = ({ label, value, green, strong, border }: { label: string; value: string; green?: boolean; strong?: boolean; border?: boolean }) => (
  <div className={`flex justify-between gap-3 ${border ? "pt-1 border-t" : ""}`}>
    <dt className="text-gray-600">{label}</dt>
    <dd className={`${green ? "text-emerald-700" : "text-gray-900"} ${strong ? "font-semibold" : ""}`}>{value}</dd>
  </div>
);
