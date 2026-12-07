import { useState } from "react";
import { Loader2, Pencil, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "@/components/ui/toast";
import { getApiErrorMessage } from "@/utils/formInput";
import { inr, isMrpLine, useEditPosItemCost, type EditCostPayload, type PosCartItem } from "@/hooks/usePos";

interface Props {
  cartId: string;
  items: PosCartItem[];
  canEditCost: boolean;
  removingId: string | null;
  onRemove: (item: PosCartItem) => void;
  disabled?: boolean;
}

const TYPES = ["FIXED", "%"];
const typeOptions = (current: string) => (current && !TYPES.includes(current) ? [...TYPES, current] : TYPES);

/** Bill lines. Admin / Store Manager / Manager / Sales Manager / Sales may edit a line's making charge and discounts (the existing Cart Edit Cost). */
export const PosCartTable = ({ cartId, items, canEditCost, removingId, onRemove, disabled }: Props) => {
  const [editing, setEditing] = useState<PosCartItem | null>(null);
  const [form, setForm] = useState<EditCostPayload | null>(null);
  const editCost = useEditPosItemCost();

  const openEdit = (item: PosCartItem) => {
    const d = item.itemCostDetails;
    if (!d) return;
    // The same payload the old Sale screen sends: every value as it stands, so only what the user changes moves.
    setForm({
      goldMakingCharge: d.goldMakingChargeRaw || 0,
      goldMakingChargeType: d.goldMakingChargeType || "FIXED",
      goldDiscount: d.goldDiscountRaw || 0,
      goldDiscountType: d.goldDiscountType || "FIXED",
      diamondMakingCharge: d.diamondMakingChargeRaw || 0,
      diamondMakingChargeType: d.diamondMakingChargeType || "FIXED",
      diamondDiscount: d.diamondDiscountRaw || 0,
      diamondDiscountType: d.diamondDiscountType || "FIXED",
      stoneDiscount: d.stoneDiscountRaw || 0,
      stoneDiscountType: d.stoneDiscountType || "FIXED",
    });
    setEditing(item);
  };

  const save = () => {
    if (!editing || !form) return;
    editCost.mutate(
      { cartId, cartItemId: editing.id, body: form },
      {
        onSuccess: () => {
          toast.success("Line updated.");
          setEditing(null);
        },
        onError: (err) => toast.error(getApiErrorMessage(err, "The line could not be updated.")),
      }
    );
  };

  if (items.length === 0) {
    return (
      <div className="bg-white rounded-lg border border-dashed p-10 text-center text-gray-500">
        Scan a tag to start the bill.
      </div>
    );
  }

  const d = editing?.itemCostDetails;
  const hasDiamond = (d?.diamondCost ?? 0) > 0 || (editing?.diamondCarat ?? 0) > 0;
  const hasStone = (d?.stoneCost ?? 0) > 0 || (editing?.stoneWeight ?? 0) > 0;

  const numberField = (key: keyof EditCostPayload, typeKey: keyof EditCostPayload, label: string) =>
    form && (
      <label className="text-sm text-gray-700 space-y-1 block">
        <span>{label}</span>
        <div className="flex gap-2">
          <Input
            type="number"
            inputMode="decimal"
            min={0}
            step="0.01"
            value={String(form[key])}
            onChange={(e) => setForm({ ...form, [key]: e.target.value === "" ? 0 : Number(e.target.value) })}
          />
          <select
            className="border rounded-md px-2 text-sm"
            value={String(form[typeKey])}
            onChange={(e) => setForm({ ...form, [typeKey]: e.target.value })}
          >
            {typeOptions(String(form[typeKey])).map((t) => (
              <option key={t} value={t}>
                {t === "%" ? "%" : t === "FIXED" ? "₹ fixed" : t}
              </option>
            ))}
          </select>
        </div>
      </label>
    );

  return (
    <div className="bg-white rounded-lg border shadow-sm overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="bg-gray-50 text-gray-600 text-xs uppercase">
          <tr>
            <th className="text-left px-3 py-2">Item</th>
            <th className="text-right px-3 py-2">Net wt</th>
            <th className="text-right px-3 py-2">Metal / MRP</th>
            <th className="text-right px-3 py-2">Making</th>
            <th className="text-right px-3 py-2">Discounts</th>
            <th className="text-right px-3 py-2">GST</th>
            <th className="text-right px-3 py-2">Total</th>
            <th className="px-2 py-2" />
          </tr>
        </thead>
        <tbody className="divide-y">
          {items.map((item) => {
            const c = item.itemCostDetails;
            const mrp = isMrpLine(item);
            const extra = item.billDiscount?.amount ?? 0;
            const makingDiscount = (c?.discountOnMaking ?? 0) - extra;
            const otherDiscount = (c?.diamondDiscount ?? 0) + (c?.stoneDiscount ?? 0);
            return (
              <tr key={item.id} className="align-top">
                <td className="px-3 py-2">
                  <div className="font-mono font-semibold">{item.tagNumber}</div>
                  <div className="text-gray-700">{item.itemName}</div>
                  <div className="text-xs text-gray-400">
                    {[item.metal, item.purityPercent, item.category].filter(Boolean).join(" · ")}
                    {item.quantity > 1 ? ` · Qty ${item.quantity}` : ""}
                  </div>
                  {mrp && <span className="text-[10px] uppercase tracking-wide bg-gray-100 text-gray-600 rounded px-1">MRP — no discount</span>}
                </td>
                <td className="px-3 py-2 text-right whitespace-nowrap">{mrp ? "—" : `${Number(item.netWeight || 0).toFixed(3)} g`}</td>
                <td className="px-3 py-2 text-right whitespace-nowrap">
                  {mrp ? inr(c?.totalSalePriceBeforeTax) : inr((c?.goldCost ?? 0) + (c?.diamondCost ?? 0) + (c?.stoneCost ?? 0))}
                </td>
                <td className="px-3 py-2 text-right whitespace-nowrap">{mrp ? "—" : inr(c?.makingCharges)}</td>
                <td className="px-3 py-2 text-right whitespace-nowrap text-emerald-700">
                  {makingDiscount > 0 && <div>Making −{inr(makingDiscount)}</div>}
                  {extra > 0 && <div className="font-medium">Extra −{inr(extra)}</div>}
                  {otherDiscount > 0 && <div>Dia/Stone −{inr(otherDiscount)}</div>}
                  {mrp && (c?.discount ?? 0) > 0 && <div>MRP −{inr(c?.discount)}</div>}
                </td>
                <td className="px-3 py-2 text-right whitespace-nowrap">{inr(c?.igst)}</td>
                <td className="px-3 py-2 text-right whitespace-nowrap font-semibold">{inr(c?.totalSalePrice)}</td>
                <td className="px-2 py-2 whitespace-nowrap text-right">
                  {canEditCost && !mrp && c && (
                    <Button size="sm" variant="ghost" title="Edit making charge / discounts" disabled={disabled} onClick={() => openEdit(item)}>
                      <Pencil />
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="ghost"
                    title="Remove from bill"
                    disabled={disabled || removingId === item.id}
                    onClick={() => onRemove(item)}
                  >
                    {removingId === item.id ? <Loader2 className="animate-spin" /> : <Trash2 className="text-red-600" />}
                  </Button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>

      <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>
              Edit {editing?.tagNumber} {editing?.itemName}
            </DialogTitle>
          </DialogHeader>
          {form && (
            <div className="space-y-3">
              <p className="text-xs text-gray-500">
                Making charge now {inr(d?.makingCharges)} on metal value {inr(d?.goldCost)}. The making discount cannot be more than the
                making charge.
              </p>
              {numberField("goldMakingCharge", "goldMakingChargeType", "Making charge")}
              {numberField("goldDiscount", "goldDiscountType", "Making discount")}
              {hasDiamond && numberField("diamondDiscount", "diamondDiscountType", "Diamond discount")}
              {hasStone && numberField("stoneDiscount", "stoneDiscountType", "Stone discount")}
              {(editing?.billDiscount?.amount ?? 0) > 0 && (
                <p className="text-xs text-amber-700 bg-amber-50 rounded p-2">
                  This line carries {inr(editing?.billDiscount?.amount)} of the extra bill discount (included in the making discount above).
                  Saving makes these values the line's own and takes the line out of the bill discount.
                </p>
              )}
            </div>
          )}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setEditing(null)}>
              Cancel
            </Button>
            <Button onClick={save} disabled={editCost.isPending}>
              {editCost.isPending && <Loader2 className="animate-spin" />} Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};
