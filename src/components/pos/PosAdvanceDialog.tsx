import { useMemo, useState } from "react";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "@/components/ui/toast";
import { getApiErrorMessage } from "@/utils/formInput";
import { useCheckoutAdvance } from "@/hooks/useOrder";
import { inr } from "@/hooks/usePos";
import { PAYMENT_METHODS, checkPayments, newPaymentRow, type PaymentRow } from "./posPayments";

interface Props {
  open: boolean;
  onClose: () => void;
  cartId: string;
  customerId: number;
  billTotal: number;
  minAdvancePercent: number;
  bankOptions: string[];
  onPlaced: (orderId: number) => void;
}

const tomorrow = () => {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return d.toISOString().slice(0, 10);
};

/** Advance Order through the existing checkout-advance workflow (no Pay Later). */
export const PosAdvanceDialog = (props: Props) => (props.open ? <AdvanceForm {...props} /> : null);

/** Mounted only while open, so every opening starts from fresh values. */
const AdvanceForm = ({ open, onClose, cartId, customerId, billTotal, minAdvancePercent, bankOptions, onPlaced }: Props) => {
  const checkout = useCheckoutAdvance();
  const minAdvance = Number(((billTotal * minAdvancePercent) / 100).toFixed(2));
  const [deliveryDate, setDeliveryDate] = useState(tomorrow());
  const [advance, setAdvance] = useState(minAdvance > 0 ? String(Math.ceil(minAdvance)) : "");
  const [note, setNote] = useState("");
  const [rows, setRows] = useState<PaymentRow[]>([newPaymentRow()]);

  const advanceAmount = Number(advance) || 0;
  const check = useMemo(() => checkPayments(rows, advanceAmount, 0, false), [rows, advanceAmount]);
  const error =
    !deliveryDate ? "Select the delivery date."
    : !(advanceAmount > 0) ? "Enter the advance amount."
    : advanceAmount > billTotal ? "The advance cannot be more than the bill total."
    : check.error ? check.error
    : check.change > 0 || check.remaining > 0 ? "The payments must add up exactly to the advance amount."
    : null;

  const submit = () => {
    if (error) {
      toast.error(error);
      return;
    }
    checkout.mutate(
      {
        cartId,
        customerId,
        deliveryDate: new Date(deliveryDate).toISOString(),
        advanceAmount: Number(advanceAmount.toFixed(2)),
        paymentDetails: { payments: check.entries, exchangeItems: [], adjustAmount: 0 },
        note: note.trim() || undefined,
      },
      {
        onSuccess: (res: { id?: number; orderId?: number; data?: { id?: number } } | undefined) => {
          const orderId = res?.id ?? res?.orderId ?? res?.data?.id ?? null;
          if (!orderId) {
            toast.warning("The advance order was placed, but its number was not returned. Find it under Advance Orders.");
            onClose();
            return;
          }
          onPlaced(Number(orderId));
        },
        onError: (err) => toast.error(getApiErrorMessage(err, "The advance order could not be placed.")),
      }
    );
  };

  const update = (key: string, patch: Partial<PaymentRow>) => setRows(rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !checkout.isPending && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Advance Order — bill {inr(billTotal)}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3 text-sm">
          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1">
              <span>Delivery date *</span>
              <Input type="date" value={deliveryDate} min={new Date().toISOString().slice(0, 10)} onChange={(e) => setDeliveryDate(e.target.value)} />
            </label>
            <label className="space-y-1">
              <span>Advance amount (₹) *</span>
              <Input type="number" inputMode="decimal" min={0} step="0.01" value={advance} onChange={(e) => setAdvance(e.target.value)} />
            </label>
          </div>
          {minAdvance > 0 && (
            <p className="text-xs text-gray-500">
              Suggested minimum ({minAdvancePercent}%): {inr(minAdvance)}. Balance at delivery: {inr(Math.max(0, billTotal - advanceAmount))}.
            </p>
          )}
          {rows.map((r) => {
            const m = PAYMENT_METHODS.find((x) => x.value === r.method)!;
            return (
              <div key={r.key} className="flex flex-wrap gap-2">
                <select className="border rounded-md px-2 h-10" value={r.method} onChange={(e) => update(r.key, { method: Number(e.target.value), machineOrBank: "" })}>
                  {PAYMENT_METHODS.filter((x) => x.value !== 4).map((x) => (
                    <option key={x.value} value={x.value}>
                      {x.label}
                    </option>
                  ))}
                </select>
                <Input className="w-32 text-right" type="number" min={0} step="0.01" placeholder="Amount" value={r.amount} onChange={(e) => update(r.key, { amount: e.target.value })} />
                {m.needsBank && (
                  <Input className="flex-1 min-w-[8rem]" list="pos-advance-banks" placeholder={`${m.bankLabel} *`} value={r.machineOrBank} onChange={(e) => update(r.key, { machineOrBank: e.target.value })} />
                )}
                {rows.length > 1 && (
                  <Button size="sm" variant="ghost" onClick={() => setRows(rows.filter((x) => x.key !== r.key))}>
                    <Trash2 className="text-red-600" />
                  </Button>
                )}
              </div>
            );
          })}
          <datalist id="pos-advance-banks">
            {bankOptions.map((b) => (
              <option key={b} value={b} />
            ))}
          </datalist>
          <Button size="sm" variant="ghost" onClick={() => setRows([...rows, newPaymentRow()])}>
            <Plus /> Add payment
          </Button>
          <label className="block space-y-1">
            <span>Note</span>
            <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
          </label>
          {error && advance !== "" && <p className="text-red-700">{error}</p>}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={checkout.isPending}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={checkout.isPending || !!error}>
            {checkout.isPending && <Loader2 className="animate-spin" />} Place Advance Order
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
