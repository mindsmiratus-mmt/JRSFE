import { useState } from "react";
import { Loader2, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "@/components/ui/toast";
import { getApiErrorMessage } from "@/utils/formInput";
import { useCancelInvoice } from "@/hooks/useInvoice";

interface Props {
  /** The bill to cancel; null = closed. */
  bill: { id: number; invoiceNo: string; totalAmount?: number; customerName?: string } | null;
  onClose: () => void;
}

const inr = (n: number) => `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/**
 * Admin "Cancel bill" (bill of this month only). The bill is kept with its number and marked Cancelled; pieces go back in
 * stock; the money paid goes to the customer's Return Balance; reward used is given back and reward earned taken back.
 * A reason is required. An older bill is handled with Return.
 */
export const CancelBillDialog = ({ bill, onClose }: Props) => {
  const [reason, setReason] = useState("");
  const cancel = useCancelInvoice();
  // The reason is cleared whenever the dialog closes, so the next bill starts empty.
  const close = () => {
    setReason("");
    onClose();
  };

  const submit = () => {
    if (!bill) return;
    cancel.mutate(
      { id: bill.id, reason: reason.trim() },
      {
        onSuccess: (r) => {
          const parts = [`${r.piecesBack} piece(s) back in stock`];
          if (r.returnBalanceCredited > 0) parts.push(`${inr(r.returnBalanceCredited)} to Return Balance`);
          if (r.rewardGivenBack > 0) parts.push(`reward ${inr(r.rewardGivenBack)} given back`);
          if (r.rewardTakenBack > 0) parts.push(`reward ${inr(r.rewardTakenBack)} taken back`);
          toast.success(`Bill ${r.invoiceNo} cancelled: ${parts.join(" · ")}.`);
          close();
        },
        onError: (err) => toast.error(getApiErrorMessage(err, "The bill could not be cancelled.")),
      },
    );
  };

  return (
    <Dialog open={!!bill} onOpenChange={(o) => !o && !cancel.isPending && close()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Cancel bill {bill?.invoiceNo}</DialogTitle>
          <DialogDescription>
            {bill?.customerName ? `${bill.customerName} · ` : ""}
            {bill?.totalAmount != null ? inr(bill.totalAmount) : ""}
          </DialogDescription>
        </DialogHeader>
        <ul className="text-sm text-gray-700 list-disc pl-5 space-y-1">
          <li>The bill stays with its number, marked <b>Cancelled</b> (not counted as a sale).</li>
          <li>Its pieces go back in stock.</li>
          <li>The money paid goes to the customer's <b>Return Balance</b> for the next purchase.</li>
          <li>Reward used is given back; reward earned on this bill is taken back.</li>
        </ul>
        <label className="block text-sm font-medium text-gray-800 mt-2" htmlFor="cancel-bill-reason">
          Why is it cancelled? <span className="text-red-600">*</span>
        </label>
        <textarea
          id="cancel-bill-reason"
          className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-red-300"
          rows={3}
          maxLength={200}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="e.g. Customer changed the design, new bill made"
          autoFocus
        />
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={close} disabled={cancel.isPending}>
            Keep bill
          </Button>
          <Button variant="destructive" onClick={submit} disabled={cancel.isPending || reason.trim().length < 5}>
            {cancel.isPending ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <XCircle className="h-4 w-4 mr-2" />}
            Cancel bill
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
