import { useState, type ReactNode } from "react";
import { Coins, Gift, Plus, Trash2 } from "lucide-react";
import { OldMetalPurchaseDialog, type SavedOldMetalPurchase } from "@/components/oldmetal/OldMetalPurchaseDialog";
import { Button } from "@/components/ui/button";
import { inr } from "@/hooks/usePos";
import { PAYMENT_METHODS, newPaymentRow, paise, type PaymentCheck, type PaymentRow } from "./posPayments";

interface Props {
  rows: PaymentRow[];
  setRows: (rows: PaymentRow[]) => void;
  netPayable: number;
  check: PaymentCheck;
  bankOptions: string[];
  rewardBalance: number;
  returnBalance: number;
  rewardUsed: string;
  setRewardUsed: (v: string) => void;
  billTotal: number;
  disabled?: boolean;
  /** OM2: the bill's customer; old metal is credited to their wallet. Null or the cash customer: no old metal. */
  oldMetalCustomerId?: number | null;
}

// Input group (Bootstrap style): one bordered box holding addons, inputs and attached buttons.
const GROUP =
  "flex h-10 items-stretch rounded-md border border-gray-300 bg-white overflow-hidden focus-within:border-[#3d5f55] focus-within:ring-2 focus-within:ring-[#9fd3c7]/50";
const ADDON = "flex items-center px-3 bg-gray-100 text-gray-600 text-sm border-gray-300 select-none";
const FIELD =
  "min-w-0 flex-1 px-3 text-sm bg-transparent outline-none disabled:opacity-50 [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none";
const ATTACHED =
  "px-4 text-sm font-semibold border-l border-gray-300 bg-[#fadc61] text-[#2b463f] hover:bg-[#f7cf4a] active:bg-[#f0c536] disabled:opacity-50 disabled:pointer-events-none transition-colors";

const Addon = ({ children, right }: { children: ReactNode; right?: boolean }) => (
  <span className={`${ADDON} ${right ? "border-l" : "border-r"}`}>{children}</span>
);

/**
 * Payment entry, below the item list: one input group per payment (method · ₹ amount · Fill), the machine/bank and
 * reference when the method needs them, reward use, and the received / still due / change figures.
 * Complete Sale is in PosCompletePanel.
 */
export const PosPaymentPanel = ({
  rows, setRows, netPayable, check, bankOptions, rewardBalance, returnBalance, rewardUsed, setRewardUsed, billTotal, disabled,
  oldMetalCustomerId,
}: Props) => {
  const [oldMetalOpen, setOldMetalOpen] = useState(false);
  // OM2: the purchase is saved (wallet credit) at once; its credit is added here as a Return Balance payment, capped at
  // what is still due. On Complete Sale the server links the purchase to the bill.
  const addOldMetal = (p: SavedOldMetalPurchase) => {
    const othersP = rows.reduce((sum, r) => sum + paise(Number(r.amount) || 0), 0);
    const single = rows.length === 1 && !rows[0].oldMetal && (rows[0].amount === "" || Number(rows[0].amount) === netPayable);
    const dueP = single ? paise(netPayable) : Math.max(0, paise(netPayable) - othersP);
    const amountP = Math.min(paise(p.totalCost), dueP > 0 ? dueP : paise(p.totalCost));
    const row = { ...newPaymentRow(4, String(amountP / 100)), reference: p.purchaseNo, oldMetal: p };
    if (single) {
      // The one automatic row becomes "the rest": the old metal first, then what is left (blank when nothing is).
      const restP = Math.max(0, paise(netPayable) - amountP);
      setRows([row, { ...rows[0], amount: restP > 0 ? String(restP / 100) : "" }]);
    } else {
      setRows([...rows, row]);
    }
  };
  const maxReward = Math.max(0, Math.min(Math.floor(rewardBalance), Math.floor(billTotal)));

  const update = (key: string, patch: Partial<PaymentRow>) => setRows(rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const fillRemaining = (key: string) => {
    const others = rows.filter((r) => r.key !== key).reduce((s, r) => s + paise(Number(r.amount) || 0), 0);
    const left = Math.max(0, paise(netPayable) - others) / 100;
    update(key, { amount: left ? String(left) : "" });
  };
  const setReward = (v: string) => {
    if (v === "") return setRewardUsed("");
    setRewardUsed(String(Math.min(maxReward, Math.max(0, Math.floor(Number(v) || 0)))));
  };

  return (
    <div className="bg-white rounded-lg border shadow-sm p-3 text-sm">
      <h3 className="font-semibold text-gray-800 mb-3">Payment</h3>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="space-y-2 min-w-0">
          {rows.map((r) => {
            const m = PAYMENT_METHODS.find((x) => x.value === r.method)!;
            return (
              <div key={r.key} className="space-y-1">
                <div className="flex flex-wrap gap-2 items-center">
                  <div className={`${GROUP} w-full sm:w-[26rem]`}>
                    <select
                      className="px-3 text-sm bg-gray-100 border-r border-gray-300 outline-none cursor-pointer disabled:opacity-50"
                      value={r.method}
                      disabled={disabled || !!r.oldMetal}
                      aria-label="Payment method"
                      onChange={(e) => update(r.key, { method: Number(e.target.value), machineOrBank: "" })}
                    >
                      {PAYMENT_METHODS.filter((x) => x.value !== 4 || returnBalance > 0 || r.method === 4).map((x) => (
                        <option key={x.value} value={x.value}>
                          {x.label}
                        </option>
                      ))}
                    </select>
                    <Addon>₹</Addon>
                    <input
                      className={`${FIELD} text-right font-medium`}
                      type="number"
                      inputMode="decimal"
                      min={0}
                      step="0.01"
                      placeholder="Amount"
                      aria-label="Amount"
                      value={r.amount}
                      disabled={disabled}
                      onChange={(e) => update(r.key, { amount: e.target.value })}
                    />
                    <button type="button" className={ATTACHED} title="Fill the remaining amount" disabled={disabled} onClick={() => fillRemaining(r.key)}>
                      Fill
                    </button>
                  </div>
                  {m.needsBank && (
                    <div className={`${GROUP} flex-1 min-w-[16rem]`}>
                      <input
                        className={FIELD}
                        list="pos-bank-options"
                        placeholder={`${m.bankLabel} *`}
                        aria-label={m.bankLabel}
                        value={r.machineOrBank}
                        disabled={disabled}
                        onChange={(e) => update(r.key, { machineOrBank: e.target.value })}
                      />
                      <input
                        className={`${FIELD} border-l border-gray-300`}
                        placeholder="Reference"
                        aria-label="Reference"
                        value={r.reference}
                        disabled={disabled}
                        onChange={(e) => update(r.key, { reference: e.target.value })}
                      />
                    </div>
                  )}
                  {rows.length > 1 && (
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      className="h-10 w-10 border-red-200 hover:bg-red-50"
                      title="Remove this payment"
                      disabled={disabled}
                      onClick={() => setRows(rows.filter((x) => x.key !== r.key))}
                    >
                      <Trash2 className="text-red-600" />
                    </Button>
                  )}
                </div>
                {r.oldMetal ? (
                  <p className="text-xs text-amber-800">
                    Old metal {r.oldMetal.purchaseNo}: {inr(r.oldMetal.totalCost)} credited to the customer's Return Balance
                    {paise(Number(r.amount) || 0) < paise(r.oldMetal.totalCost) &&
                      ` · ${inr((paise(r.oldMetal.totalCost) - paise(Number(r.amount) || 0)) / 100)} stays in Return Balance`}
                  </p>
                ) : (
                  r.method === 4 && <p className="text-xs text-gray-500">Return balance available: {inr(returnBalance)}</p>
                )}
              </div>
            );
          })}
          <datalist id="pos-bank-options">
            {bankOptions.map((b) => (
              <option key={b} value={b} />
            ))}
          </datalist>
          <Button
            type="button"
            variant="outline"
            className="h-9 border-dashed border-[#3d5f55]/50 text-[#2b463f] hover:bg-[#9fd3c7]/20"
            disabled={disabled}
            onClick={() => setRows([...rows, newPaymentRow()])}
          >
            <Plus /> Add payment
          </Button>
          <Button
            type="button"
            variant="outline"
            className="h-9 ml-2 border-dashed border-amber-400 text-amber-900 hover:bg-amber-50"
            disabled={disabled || !oldMetalCustomerId}
            title={oldMetalCustomerId ? "Buy the customer's old gold / silver and use it on this bill" : "Select the customer first: old metal is credited to the customer's wallet."}
            onClick={() => setOldMetalOpen(true)}
          >
            <Coins /> Old metal
          </Button>
          {oldMetalCustomerId ? (
            <OldMetalPurchaseDialog
              key={oldMetalCustomerId}
              customerId={oldMetalCustomerId}
              open={oldMetalOpen}
              onClose={() => setOldMetalOpen(false)}
              onSaved={addOldMetal}
              title="Old metal from the customer"
              note="Saving records the purchase and credits the customer's Return Balance now; the amount is added below as a payment on this bill. If the bill is not completed, the credit stays in the customer's wallet."
            />
          ) : null}
        </div>

        <div className="space-y-3">
          {rewardBalance >= 1 && (
            <div className="rounded-md border border-amber-200 bg-amber-50 p-2 space-y-1.5">
              <div className="flex items-center justify-between text-amber-900">
                <span className="flex items-center gap-1.5 font-medium">
                  <Gift className="h-4 w-4" /> Reward
                </span>
                <span className="text-xs">
                  Balance <b>{inr(rewardBalance)}</b> · max {inr(maxReward, 0)} on this bill
                </span>
              </div>
              <div className={GROUP}>
                <Addon>₹</Addon>
                <input
                  className={`${FIELD} text-right font-medium`}
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={maxReward}
                  step="1"
                  placeholder="0"
                  aria-label="Reward to use"
                  value={rewardUsed}
                  disabled={disabled}
                  onChange={(e) => setReward(e.target.value)}
                />
                {Number(rewardUsed) > 0 ? (
                  <button type="button" className={`${ATTACHED} bg-white hover:bg-gray-100`} disabled={disabled} onClick={() => setRewardUsed("")}>
                    Clear
                  </button>
                ) : (
                  <button type="button" className={ATTACHED} disabled={disabled || maxReward < 1} onClick={() => setReward(String(maxReward))}>
                    Use max
                  </button>
                )}
              </div>
            </div>
          )}
          <div className="rounded-md bg-gray-50 border p-2 space-y-1">
            <div className="flex justify-between">
              <span>Net Payable</span>
              <b>{inr(netPayable, 0)}</b>
            </div>
            <div className="flex justify-between">
              <span>Received</span>
              <span>{inr(check.received)}</span>
            </div>
            {check.remaining > 0 && (
              <div className="flex justify-between text-red-700">
                <span>Still due</span>
                <b>{inr(check.remaining)}</b>
              </div>
            )}
            {check.change > 0 && !check.error && (
              <div className="flex justify-between text-blue-700">
                <span>Change to return (cash)</span>
                <b>{inr(check.change)}</b>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
