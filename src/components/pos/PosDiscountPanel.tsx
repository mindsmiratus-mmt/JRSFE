import { useState } from "react";
import { BadgePercent, Eye, Loader2, Lock, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";
import { getApiErrorMessage } from "@/utils/formInput";
import {
  inr,
  signedInr,
  useApplyBillDiscount,
  usePreviewBillDiscount,
  useRemoveBillDiscount,
  type BillDiscountMode,
  type BillDiscountPreview,
  type BillDiscountState,
} from "@/hooks/usePos";

interface Props {
  cartId: string;
  /** Changes whenever the bill changes; a preview of an older bill cannot be applied. */
  cartVersion: string;
  state: BillDiscountState | undefined;
  hasItems: boolean;
  disabled?: boolean;
}

const MODES: { mode: BillDiscountMode; label: string; input: string; hint: string }[] = [
  {
    mode: "Extra",
    label: "Extra Discount",
    input: "Extra Discount (₹)",
    hint: "Discount before GST. Taken from making charge first; only beyond that, up to 10% of the metal value (also for items with no making charge).",
  },
  {
    mode: "AgreedAmount",
    label: "Customer Agreed Amount",
    input: "Customer Agreed Amount (₹)",
    hint: "The whole-rupee amount the customer will pay. The discount needed (GST included) is worked out for you: making charge first, then up to 10% of the metal value.",
  },
];

/**
 * Discount section: Extra Discount ₹ or Customer Agreed Amount ₹ → Preview → Apply, and Remove. The server places the
 * discount on making charge left after the items' own making discounts first, and only beyond that on up to 10% of each
 * item's metal value (never diamond, stone, MRP items or GST), through each line's existing making-discount override. Admin, Store Manager, Manager, Sales Manager and Sales (server decides: canApply).
 */
export const PosDiscountPanel = ({ cartId, cartVersion, state, hasItems, disabled }: Props) => {
  const [mode, setMode] = useState<BillDiscountMode>("Extra");
  const [amount, setAmount] = useState("");
  const [preview, setPreview] = useState<(BillDiscountPreview & { version: string }) | null>(null);
  const previewMutation = usePreviewBillDiscount();
  const apply = useApplyBillDiscount();
  const remove = useRemoveBillDiscount();

  const canApply = state?.canApply ?? false;
  const applied = state?.applied && state.appliedExtraDiscount > 0 ? state : null;
  const current = MODES.find((m) => m.mode === mode)!;

  // A changed bill (item added/removed, rate change, line edit) makes a shown preview stale: it is hidden (render checks version).

  const parsed = Number(amount);
  const amountValid = amount.trim() !== "" && Number.isFinite(parsed) && parsed > 0;

  const runPreview = () => {
    if (!amountValid) {
      toast.error(`Enter the ${current.input.toLowerCase()}.`);
      return;
    }
    previewMutation.mutate(
      { cartId, mode, amount: parsed },
      {
        onSuccess: (p) => setPreview({ ...p, version: cartVersion }),
        onError: (err) => toast.error(getApiErrorMessage(err, "The discount could not be previewed.")),
      }
    );
  };

  const runApply = () => {
    if (!preview?.succeeded) return;
    apply.mutate(
      { cartId, mode: preview.mode, amount: preview.requestedAmount },
      {
        onSuccess: (res) => {
          toast.success(`Extra discount of ${inr(res.preview.extraDiscount)} applied. Net Payable ${inr(res.preview.netPayable, 0)}.`);
          setPreview(null);
          setAmount("");
        },
        onError: (err) => {
          const p = (err as { response?: { data?: { preview?: BillDiscountPreview } } })?.response?.data?.preview;
          if (p) setPreview({ ...p, version: cartVersion });
          toast.error(getApiErrorMessage(err, "The discount could not be applied."));
        },
      }
    );
  };

  const runRemove = () => {
    remove.mutate(cartId, {
      onSuccess: () => {
        toast.success("Extra discount removed. The items' own discounts are restored.");
        setPreview(null);
      },
      onError: (err) => toast.error(getApiErrorMessage(err, "The discount could not be removed.")),
    });
  };

  const locked = !canApply;
  const busy = previewMutation.isPending || apply.isPending || remove.isPending;
  const previewIsCurrent = preview && preview.version === cartVersion && preview.mode === mode && preview.requestedAmount === parsed;
  const agreedDrift =
    applied?.applied?.mode === "AgreedAmount" && Math.abs((state?.netPayable ?? 0) - (applied.applied.requestedAmount ?? 0)) >= 0.5;

  return (
    <div className="bg-white rounded-lg border shadow-sm p-3 space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="font-semibold text-gray-800 flex items-center gap-2">
          <BadgePercent className="h-4 w-4" /> Discount
        </h3>
        {state && hasItems && (
          <span className="text-xs text-gray-500">Most discount possible: {inr(state.maxExtraDiscount)}</span>
        )}
      </div>

      {locked && (
        <div className="flex items-start gap-2 rounded-md bg-gray-50 border p-2 text-sm text-gray-600">
          <Lock className="h-4 w-4 mt-0.5 shrink-0" />
          <span>
            Extra Discount and Customer Agreed Amount can be applied only by <b>Admin</b>, <b>Store Manager</b>, <b>Manager</b>,{" "}
            <b>Sales Manager</b> or <b>Sales</b>. Your account does not have any of these roles — ask a manager to apply the discount.
          </span>
        </div>
      )}

      {applied && (
        <div className="rounded-md bg-emerald-50 border border-emerald-200 p-2 text-sm text-emerald-900 space-y-1">
          <div>
            Extra discount <b>{inr(applied.appliedExtraDiscount)}</b> on {applied.linesDiscounted} item{applied.linesDiscounted === 1 ? "" : "s"}
            {applied.applied?.mode === "AgreedAmount" ? ` (agreed amount ${inr(applied.applied.requestedAmount, 0)})` : ""}
            {applied.applied?.appliedBy ? ` — by ${applied.applied.appliedBy}` : ""}.
          </div>
          {agreedDrift && (
            <div className="text-amber-800">
              The bill changed after the agreed amount was applied: Net Payable is now {inr(state?.netPayable, 0)}. Apply the agreed amount
              again, or remove the discount.
            </div>
          )}
          {canApply && (
            <Button size="sm" variant="outline" onClick={runRemove} disabled={busy || disabled}>
              {remove.isPending ? <Loader2 className="animate-spin" /> : <Undo2 />} Remove Discount
            </Button>
          )}
        </div>
      )}

      <div className="grid grid-cols-2 gap-1 rounded-md bg-gray-100 p-1">
        {MODES.map((m) => (
          <button
            key={m.mode}
            type="button"
            disabled={locked || disabled}
            onClick={() => {
              setMode(m.mode);
              setPreview(null);
            }}
            className={`rounded px-2 py-1.5 text-sm font-medium transition ${
              mode === m.mode ? "bg-white shadow text-[#2b463f]" : "text-gray-500 hover:text-gray-700"
            } disabled:opacity-60`}
          >
            {m.label}
          </button>
        ))}
      </div>

      <label className="block text-sm text-gray-700 space-y-1">
        <span>{current.input}</span>
        <div className="flex gap-2">
          <Input
            type="number"
            inputMode="decimal"
            min={0}
            step={mode === "AgreedAmount" ? "1" : "0.01"}
            value={amount}
            disabled={locked || disabled || !hasItems}
            onChange={(e) => setAmount(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && runPreview()}
            placeholder={mode === "AgreedAmount" && state ? `e.g. ${Math.max(0, Math.floor((state.netPayable || 0) / 100) * 100)}` : "0.00"}
          />
          <Button variant="outline" onClick={runPreview} disabled={locked || disabled || !hasItems || busy || !amountValid}>
            {previewMutation.isPending ? <Loader2 className="animate-spin" /> : <Eye />} Preview
          </Button>
        </div>
        <span className="block text-xs text-gray-400">{current.hint}</span>
      </label>

      {preview && preview.version === cartVersion && (
        <div className={`rounded-md border p-2 text-sm ${preview.succeeded ? "border-amber-200 bg-amber-50" : "border-red-200 bg-red-50"}`}>
          {!preview.succeeded ? (
            <div className="text-red-700 space-y-1">
              <div>{preview.message}</div>
              {preview.error === "BelowMinimum" && (
                <div className="text-xs">
                  Lowest possible Net Payable: <b>{inr(preview.minNetPayable, 0)}</b>. Nothing was applied.
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-1">
              <Row label="Extra discount" value={`− ${inr(preview.extraDiscount)}`} strong />
              {(preview.metalDiscount ?? 0) > 0 && (
                <Row
                  label="Split"
                  value={`making ${inr(preview.extraDiscount - (preview.metalDiscount ?? 0))} + metal ${inr(preview.metalDiscount)}`}
                />
              )}
              <Row label="GST" value={`${inr(preview.gstBefore)} → ${inr(preview.gstAfter)}`} />
              <Row label="Bill Total" value={`${inr(preview.billTotalBefore)} → ${inr(preview.billTotalAfter)}`} />
              <Row label="Round Off" value={signedInr(preview.roundOff)} />
              <Row label="Revised Net Payable" value={inr(preview.netPayable, 0)} strong />
              <details className="text-xs text-gray-600">
                <summary className="cursor-pointer">Per item</summary>
                <table className="w-full mt-1">
                  <tbody>
                    {preview.lines
                      .filter((l) => l.extraDiscount > 0)
                      .map((l) => (
                        <tr key={l.cartItemId}>
                          <td className="pr-2 font-mono">{l.tagNumber}</td>
                          <td className="pr-2 text-right">making {inr(l.makingCharge)}</td>
                          <td className="pr-2 text-right">
                            discount {inr(l.makingDiscountBefore)} → {inr(l.makingDiscountAfter)}
                            {(l.metalDiscount ?? 0) > 0 && <span className="text-amber-700"> (metal {inr(l.metalDiscount)})</span>}
                          </td>
                          <td className="text-right">{inr(l.totalBefore)} → {inr(l.totalAfter)}</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </details>
              <div className="flex justify-end gap-2 pt-1">
                <Button size="sm" variant="ghost" onClick={() => setPreview(null)} disabled={busy}>
                  Cancel
                </Button>
                <Button size="sm" onClick={runApply} disabled={busy || disabled || !previewIsCurrent}>
                  {apply.isPending && <Loader2 className="animate-spin" />} Apply
                </Button>
              </div>
              {applied && <p className="text-xs text-gray-500">Applying replaces the extra discount already on the bill.</p>}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

const Row = ({ label, value, strong }: { label: string; value: string; strong?: boolean }) => (
  <div className="flex justify-between gap-3">
    <span className="text-gray-600">{label}</span>
    <span className={strong ? "font-semibold text-gray-900" : "text-gray-800"}>{value}</span>
  </div>
);
