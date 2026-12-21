// Counter POS payment rows and the payment checks the server also applies.
import { inr, type PosPaymentEntry } from "@/hooks/usePos";

export interface PaymentRow {
  key: string;
  method: number;
  amount: string;
  machineOrBank: string;
  reference: string;
  /** OM2: old metal bought at the counter; this Return Balance row is its credit (linked to the bill on Complete Sale). */
  oldMetal?: { id: number; purchaseNo: string; totalCost: number };
}

export const PAYMENT_METHODS = [
  { value: 0, label: "Cash", needsBank: false, bankLabel: "" },
  { value: 1, label: "Card", needsBank: true, bankLabel: "POS machine" },
  { value: 2, label: "UPI", needsBank: true, bankLabel: "UPI gateway / bank" },
  { value: 3, label: "Online Banking", needsBank: true, bankLabel: "Bank" },
  { value: 4, label: "Return Balance", needsBank: false, bankLabel: "" },
];

export const newPaymentRow = (method = 0, amount = ""): PaymentRow => ({
  key: `${Date.now()}-${Math.random()}`,
  method,
  amount,
  machineOrBank: "",
  reference: "",
});

export const paise = (v: number) => Math.round(v * 100);

/** The shared record for anonymous sales (same rule as the server: CustomerIdentity.IsCashCustomer). */
export const isCashCustomer = (name?: string | null) => (name ?? "").trim().toLowerCase() === "cash customer";

export interface PaymentCheck {
  received: number;
  remaining: number;
  change: number;
  error: string | null;
  entries: PosPaymentEntry[];
}

/** Payment rules the server applies too: exact Net Payable, change only from cash, bank/machine for card/UPI/bank. */
export const checkPayments = (rows: PaymentRow[], netPayable: number, returnBalance: number, allowExchange = true): PaymentCheck => {
  const entries: PosPaymentEntry[] = [];
  let error: string | null = null;
  for (const r of rows) {
    const amount = Number(r.amount);
    if (!r.amount.trim() || !(amount > 0)) continue;
    const m = PAYMENT_METHODS.find((x) => x.value === r.method)!;
    if (m.needsBank && !r.machineOrBank.trim()) error ??= `Enter the ${m.bankLabel} for the ${m.label} payment.`;
    if (r.method === 4 && !allowExchange) error ??= "Return Balance cannot be used here.";
    if (r.oldMetal && r.method !== 4) error ??= `Old metal ${r.oldMetal.purchaseNo} must stay a Return Balance payment.`;
    entries.push({
      method: r.method,
      amount: Number(amount.toFixed(2)),
      machineOrBank: m.needsBank ? r.machineOrBank.trim() : undefined,
      reference: r.reference.trim() || undefined,
      oldMetalPurchaseId: r.oldMetal?.id,
    });
  }
  const receivedP = entries.reduce((s, e) => s + paise(e.amount), 0);
  const cashP = entries.filter((e) => e.method === 0).reduce((s, e) => s + paise(e.amount), 0);
  const exchangeP = entries.filter((e) => e.method === 4).reduce((s, e) => s + paise(e.amount), 0);
  const netP = paise(netPayable);
  const diff = receivedP - netP;
  if (exchangeP > paise(returnBalance)) error ??= `Return Balance used (${inr(exchangeP / 100)}) is more than the customer's balance (${inr(returnBalance)}).`;
  if (diff > 0 && diff > cashP) error ??= `${inr(diff / 100)} more than the Net Payable was entered. Change can be returned only from cash — correct the card/UPI amounts.`;
  return {
    received: receivedP / 100,
    remaining: Math.max(0, -diff) / 100,
    change: Math.max(0, diff) / 100,
    error,
    entries,
  };
};

