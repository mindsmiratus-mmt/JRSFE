import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { AlertTriangle, CheckCircle2, FileText, Loader2, Plus, RefreshCw, ScanBarcode, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/PageHeader";
import { toast } from "@/components/ui/toast";
import { useAuth } from "@/contexts/AuthContext";
import { useAllLookUp } from "@/hooks/useLookup";
import { useWalletByCustomerId } from "@/hooks/useWallet";
import { getApiErrorMessage } from "@/utils/formInput";
import {
  billDateRate,
  fetchAdvanceReceiptPdf,
  fetchInvoicePdf,
  formatDay,
  inr,
  requiredRateIds,
  roundOffFor,
  invoiceCounterKey,
  posCartKey,
  reopenOrderInPos,
  type ReopenInPosResult,
  useAddPosItem,
  useBillDiscountState,
  useClosePosSession,
  usePosCart,
  usePosSale,
  useRemovePosItem,
  useStartPosSession,
  type AddPosItemPayload,
  type PosCartItem,
  type PosSaleResult,
  BACK_DATE_ROLES,
} from "@/hooks/usePos";
import { PosItemEntry, type PosItemEntryHandle } from "@/components/pos/PosItemEntry";
import { PosCartTable } from "@/components/pos/PosCartTable";
import { PosCustomerPanel, type PosCustomer } from "@/components/pos/PosCustomerPanel";
import { PosDiscountPanel } from "@/components/pos/PosDiscountPanel";
import { PosBillSummary } from "@/components/pos/PosBillSummary";
import { PosPaymentPanel } from "@/components/pos/PosPaymentPanel";
import { PosCompletePanel } from "@/components/pos/PosCompletePanel";
import { checkPayments, isCashCustomer, newPaymentRow, type PaymentRow } from "@/components/pos/posPayments";
import { PosAdvanceDialog } from "@/components/pos/PosAdvanceDialog";
import { PosBillDateInput, PosBillDateRates } from "@/components/pos/PosBillDate";
import { PosInvoiceNo } from "@/components/pos/PosInvoiceNo";
import { openPdf, preparingTab } from "@/components/pos/posPdf";

/** Advance order placed: the screen shows the receipt / New Sale box. */
type Done = { kind: "advance"; orderId: number; customer: string };

/** The sale just completed: its invoice opens in a new tab and the POS goes straight to a fresh bill with this strip on top. */
type LastSale = { result: PosSaleResult; customer: string; shownNo: string | null };


/**
 * Counter POS — scanner-first sale screen: scan/search items → cart → customer → discount → bill summary → payment →
 * Complete Sale (one all-or-nothing server call) → invoice PDF. Advance Order uses the existing advance workflow.
 * The old Sale screen (/admin/sale/new) is unchanged; both use the user's one open sale session for the shop.
 */
export const CounterPos = () => {
  const { user, selectedShop } = useAuth();
  const { data: lookup } = useAllLookUp();
  const startSession = useStartPosSession();
  const closeSession = useClosePosSession();
  const [session, setSession] = useState<{ sessionId: string; cartId: string } | null>(null);
  const [sessionError, setSessionError] = useState<string | null>(null);
  const cartId = session?.cartId ?? null;
  const cartQuery = usePosCart(cartId);
  const cart = cartQuery.data;
  const items = useMemo(() => cart?.items ?? [], [cart?.items]);

  const cartVersion = useMemo(
    () =>
      `${cart?.billDate?.date ?? ""}|${cart?.grandTotal ?? 0}|${items
        .map((i) => `${i.id}:${i.itemCostDetails?.totalSalePrice ?? 0}:${i.billDiscount?.amount ?? 0}`)
        .join(",")}`,
    [cart?.billDate?.date, cart?.grandTotal, items]
  );
  // Back-dated bill (Admin, Store Manager, Manager — same list as the API's BackDatedBill.AllowedRoles, in any shop): the bill
  // date and rates are on the cart; the original invoice number is typed. Moving the invoice counter stays Admin only.
  const roleNames = (user as { userRoles?: { role?: { name?: string } }[] } | null)?.userRoles?.map((ur) => ur.role?.name ?? "") ?? [];
  const isAdmin = roleNames.includes("Admin");
  const canBackDate = roleNames.some((r) => BACK_DATE_ROLES.includes(r));
  const billDate = cart?.billDate ?? null;
  const missingRates = useMemo(() => (billDate ? requiredRateIds(items).filter((id) => !billDateRate(billDate, id)) : []), [billDate, items]);
  const [invoiceNo, setInvoiceNo] = useState("");
  // Cash Customer bill: optional buyer name (cleared with the customer).
  const [buyerName, setBuyerName] = useState("");
  const [invoiceNoError, setInvoiceNoError] = useState<string | null>(null);
  const queryClient = useQueryClient();
  const discountState = useBillDiscountState(cartId, cartVersion);

  const [customer, setCustomer] = useState<PosCustomer | null>(null);
  const wallet = useWalletByCustomerId(customer?.id ?? null);
  const [rewardUsed, setRewardUsed] = useState("");
  const [rows, setRows] = useState<PaymentRow[]>([newPaymentRow()]);
  const [advanceOpen, setAdvanceOpen] = useState(false);
  const [done, setDone] = useState<Done | null>(null);
  const [lastSale, setLastSale] = useState<LastSale | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const entryRef = useRef<PosItemEntryHandle>(null);

  const addItem = useAddPosItem();
  const removeItem = useRemovePosItem();
  const sale = usePosSale();

  // Starts (or resumes) the sale session for the signed-in user and shop. State is only set in the callbacks.
  const start = useCallback(() => {
    if (!user?.id || !selectedShop?.id) return;
    startSession.mutate(
      { userId: user.id, shopId: selectedShop.id },
      {
        onSuccess: (s) => {
          setSessionError(null);
          setSession({ sessionId: s.sessionId, cartId: s.cartId });
        },
        onError: (err) => setSessionError(getApiErrorMessage(err, "The sale could not be started.")),
      }
    );
  }, [user?.id, selectedShop?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // On opening the screen and on a shop switch (the new shop's bill).
  useEffect(() => {
    start();
  }, [start]);

  const begin = () => {
    setSessionError(null);
    setSession(null);
    start();
  };

  // F2 → back to the scan box from anywhere on the screen.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "F2") {
        e.preventDefault();
        entryRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Reward is limited to the customer's balance: cleared whenever the customer changes.
  const changeCustomer = (c: PosCustomer | null) => {
    setCustomer(c);
    setBuyerName("");
    setRewardUsed("");
  };

  // "Open in Counter POS" from Sales History (?reopen={orderId}): once this bill is loaded and empty, the unpaid order's
  // pieces are added here (the order is cancelled only when this bill is completed). Runs once per order id (the ref survives StrictMode re-runs).
  const [searchParams, setSearchParams] = useSearchParams();
  const reopenId = Number(searchParams.get("reopen")) || null;
  const reopenStarted = useRef<number | null>(null);
  // Shown while the ?reopen parameter is there (it is removed once the server answered).
  const reopening = !!reopenId;
  const [reopenInfo, setReopenInfo] = useState<ReopenInPosResult | null>(null);
  useEffect(() => {
    if (!reopenId || !cartId || !cart || reopenStarted.current === reopenId) return;
    reopenStarted.current = reopenId;
    const clearParam = () =>
      setSearchParams((p) => {
        const next = new URLSearchParams(p);
        next.delete("reopen");
        return next;
      }, { replace: true });
    if (items.length > 0) {
      toast.error("This POS bill already has items. Complete or clear it, then open the order again from Sales History.");
      clearParam();
      return;
    }
    reopenOrderInPos(reopenId, cartId)
      .then((r) => {
        setReopenInfo(r);
        if (r.customer) changeCustomer({ id: r.customer.id, name: r.customer.name, phone: r.customer.phone });
        if (r.notAdded.length > 0) toast.warning(`Order ${r.orderNo} opened; ${r.notAdded.length} piece(s) could not be added.`);
        else toast.success(`Order ${r.orderNo} opened in the POS. Take the payment and Complete Sale.`);
      })
      .catch((err) => toast.error(getApiErrorMessage(err, "The order could not be opened in the POS.")))
      .finally(() => {
        clearParam();
        queryClient.invalidateQueries({ queryKey: posCartKey(cartId) });
        queryClient.invalidateQueries({ queryKey: ["pos-bill-discount"] });
      });
  }, [reopenId, cartId, cart, items.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const billTotal = Number((cart?.grandTotal ?? 0).toFixed(2));
  const rewardBalance = wallet.data?.rewardBalance ?? 0;
  const returnBalance = wallet.data?.returnBalance ?? 0;
  const reward = Math.min(Number(rewardUsed) || 0, Math.floor(rewardBalance), Math.floor(billTotal));
  const { netPayable } = roundOffFor(billTotal - reward);

  // Keep a single untouched payment row equal to the Net Payable as the bill changes.
  const lastAutoNet = useRef<number | null>(null);
  // The updater must stay pure (StrictMode runs it twice): read the previous Net Payable before it, never inside it.
  useEffect(() => {
    const previous = lastAutoNet.current;
    lastAutoNet.current = netPayable;
    setRows((current) => {
      if (current.length !== 1) return current;
      const r = current[0];
      const untouched = r.amount === "" || (previous != null && Number(r.amount) === previous);
      return untouched ? [{ ...r, amount: netPayable > 0 ? String(netPayable) : "" }] : current;
    });
  }, [netPayable]);

  const onAdd = async (item: AddPosItemPayload, label: string) => {
    if (!cartId) return false;
    try {
      await addItem.mutateAsync({ cartId, item });
      toast.success(`Added ${label}`);
      return true;
    } catch (err) {
      toast.error(getApiErrorMessage(err, `${label} could not be added.`));
      return false;
    }
  };

  const onRemove = (item: PosCartItem) => {
    if (!cartId) return;
    setRemovingId(item.id);
    removeItem.mutate(
      { cartId, cartItemId: item.id },
      {
        onError: (err) => toast.error(getApiErrorMessage(err, "The item could not be removed.")),
        onSettled: () => setRemovingId(null),
      }
    );
  };

  const blockedReason =
    !cart ? "Loading the bill…"
    : items.length === 0 ? "Add items to the bill."
    : !customer ? "Select the customer."
    : billDate && !canBackDate ? "Only an Admin, Store Manager or Manager can complete a back-dated bill."
    : missingRates.length > 0 ? `Enter the ${missingRates.join(", ")} rate of ${formatDay(billDate!.date)} (yellow box above the items).`
    : billDate && !invoiceNo.trim() ? "Type the invoice number of the original bill."
    : billDate && invoiceNoError ? invoiceNoError
    : null;
  const canComplete = !blockedReason && !cartQuery.isFetching && !addItem.isPending && !removeItem.isPending;
  const payCheck = useMemo(() => checkPayments(rows, netPayable, returnBalance), [rows, netPayable, returnBalance]);

  const completeSale = async () => {
    if (!cart || !customer || !cartId) return;
    const check = payCheck;
    if (check.error || check.remaining > 0) {
      toast.error(check.error ?? `${inr(check.remaining)} is still due.`);
      return;
    }
    const tab = preparingTab();
    // The number shown before saving; another counter may take it first (the sale then gets the next one).
    const shownNo = billDate ? null : queryClient.getQueryData<{ nextInvoiceNo?: string }>(invoiceCounterKey(selectedShop?.id))?.nextInvoiceNo ?? null;
    try {
      const result = await sale.mutateAsync({
        cartId,
        customerId: customer.id,
        walletRedeemAmount: reward,
        expectedGrandTotal: billTotal,
        paymentDetail: { payments: check.entries, exchangeItems: [], adjustAmount: check.change > 0 ? -check.change : 0 },
        invoiceNo: billDate ? invoiceNo.trim() : undefined,
        buyerName: isCashCustomer(customer.name) && buyerName.trim() ? buyerName.trim() : undefined,
      });
      // Straight to a fresh bill; the strip on top keeps the change to return and a Reprint button.
      setLastSale({ result, customer: isCashCustomer(customer.name) && buyerName.trim() ? `${buyerName.trim()} (Cash Customer)` : customer.name, shownNo });
      queryClient.invalidateQueries({ queryKey: invoiceCounterKey(selectedShop?.id) });
      newSale();
      const opened = await openPdf(() => fetchInvoicePdf(result.invoiceId), tab);
      if (!opened) toast.warning(`Sale ${result.invoiceNo} is saved, but the invoice PDF could not be opened. Use "Reprint" to try again.`);
    } catch (err) {
      tab?.close();
      if ((err as { response?: { status?: number } })?.response?.status === 409) {
        toast.error(getApiErrorMessage(err, "The bill total changed. Review the bill and complete the sale again."));
        cartQuery.refetch();
      } else {
        toast.error(getApiErrorMessage(err, "The sale could not be completed. Nothing was saved."));
      }
    }
  };

  const onAdvancePlaced = async (orderId: number) => {
    setAdvanceOpen(false);
    setDone({ kind: "advance", orderId, customer: customer?.name ?? "" });
    toast.success("Advance order placed.");
    if (session?.sessionId) closeSession.mutate(session.sessionId);
  };

  const newSale = () => {
    setDone(null);
    setCustomer(null);
    setBuyerName("");
    setRewardUsed("");
    setRows([newPaymentRow()]);
    setInvoiceNo("");
    setInvoiceNoError(null);
    setReopenInfo(null);
    lastAutoNet.current = null;
    setSession(null);
    begin();
  };

  // ── Rendering ───────────────────────────────────────────────────────────────
  const header = (
    <PageHeader
      title="Counter POS"
      subtitle={selectedShop ? `${selectedShop.name} · ${user?.fullName || user?.username || ""} · F2 = scan` : undefined}
      icon={<ScanBarcode className="h-6 w-6" />}
      fullWidth
      rightActions={
        session && !done ? (
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={() => cartQuery.refetch()} disabled={cartQuery.isFetching}>
              <RefreshCw className={cartQuery.isFetching ? "animate-spin" : ""} /> Refresh rates
            </Button>
          </div>
        ) : undefined
      }
    />
  );

  if (!selectedShop?.id) {
    return (
      <div>
        {header}
        <div className="p-6 text-gray-700">Select your shop (top bar) before starting a sale.</div>
      </div>
    );
  }

  if (done) {
    return (
      <div>
        {header}
        <div className="max-w-xl mx-auto mt-10 bg-white rounded-lg border shadow-sm p-6 text-center space-y-4">
          <CheckCircle2 className="h-12 w-12 text-emerald-600 mx-auto" />
          <h2 className="text-xl font-semibold">Advance order #{done.orderId} placed</h2>
          <p className="text-gray-600">{done.customer}. Stock and balance follow the existing Advance Order workflow.</p>
          <div className="flex justify-center gap-2">
            <Button
              variant="outline"
              onClick={async () => {
                if (!(await openPdf(() => fetchAdvanceReceiptPdf(done.orderId))))
                  toast.error("The advance receipt could not be opened. Open it from Advance Orders.");
              }}
            >
              <FileText /> Advance receipt
            </Button>
            <Button onClick={newSale}>
              <Plus /> New Sale
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-full bg-gray-50">
      {header}
      {reopening && (
        <div className="mx-3 md:mx-4 mt-3 rounded-lg border bg-white px-3 py-2 text-sm flex items-center gap-2">
          <Loader2 className="h-4 w-4 animate-spin" /> Opening order #{reopenId} in this bill…
        </div>
      )}
      {!reopenInfo && cart?.reopenOrderNo && items.length > 0 && (
        <div className="mx-3 md:mx-4 mt-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          This bill replaces unpaid order <b>{cart.reopenOrderNo}</b>. The order is cancelled when you Complete Sale; clear the bill to leave it as it is.
        </div>
      )}
      {reopenInfo && (
        <div className="mx-3 md:mx-4 mt-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm space-y-1">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="text-amber-900">
              Order <b>{reopenInfo.orderNo}</b> ({formatDay(reopenInfo.orderDate)}) opened here — it stays unpaid until you Complete Sale ·{" "}
              {reopenInfo.added} piece(s) added{reopenInfo.billDate ? ` · billed on ${formatDay(reopenInfo.billDate)} with its booked rates` : ""}
            </span>
            <button type="button" className="ml-auto text-gray-500 hover:text-gray-800" onClick={() => setReopenInfo(null)} aria-label="Close">
              <X className="h-4 w-4" />
            </button>
          </div>
          {reopenInfo.notAdded.map((p) => (
            <div key={`${p.itemId}-${p.tagNumber}`} className="flex items-start gap-2 text-red-800">
              <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
              <span>Not added: <b>{p.itemName}</b> ({p.tagNumber}) — {p.reason}</span>
            </div>
          ))}
          {reopenInfo.notes.map((n) => (
            <div key={n} className="text-amber-800">{n}</div>
          ))}
        </div>
      )}
      {lastSale && (
        <div className="mx-3 md:mx-4 mt-3 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm flex flex-wrap items-center gap-x-4 gap-y-1">
          <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0" />
          <span className="text-emerald-900">
            Last sale <b>{lastSale.result.invoiceNo}</b> · {lastSale.customer} · Net Payable <b>{inr(lastSale.result.netPayable, 0)}</b>
          </span>
          {lastSale.shownNo && lastSale.shownNo !== lastSale.result.invoiceNo && (
            <span className="text-amber-800">Saved as {lastSale.result.invoiceNo} ({lastSale.shownNo} was taken by another bill first)</span>
          )}
          {lastSale.result.changeAmount > 0 && (
            <span className="text-blue-700 font-semibold text-base">Return change {inr(lastSale.result.changeAmount)}</span>
          )}
          <div className="ml-auto flex items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              className="bg-white"
              onClick={async () => {
                if (!(await openPdf(() => fetchInvoicePdf(lastSale.result.invoiceId))))
                  toast.error("The invoice PDF could not be opened. Reprint it from Invoices.");
              }}
            >
              <FileText /> Reprint
            </Button>
            <Button size="sm" variant="ghost" aria-label="Hide last sale" onClick={() => setLastSale(null)}>
              <X />
            </Button>
          </div>
        </div>
      )}
      {sessionError && (
        <div className="m-4 rounded-md bg-red-50 border border-red-200 p-3 text-red-700 flex items-center justify-between">
          <span>{sessionError}</span>
          <Button size="sm" variant="outline" onClick={begin}>
            Try again
          </Button>
        </div>
      )}
      {!session && !sessionError && (
        <div className="p-10 text-center text-gray-500">
          <Loader2 className="animate-spin inline mr-2" /> Starting the sale…
        </div>
      )}
      {session && (
        <div className="p-3 md:p-4 grid gap-4 xl:grid-cols-[minmax(0,1fr)_420px]">
          <div className="space-y-3 min-w-0">
            <PosItemEntry
              ref={entryRef}
              shopId={selectedShop.id}
              itemIdsOnBill={items.map((i) => i.itemId)}
              adding={addItem.isPending}
              onAdd={onAdd}
              disabled={sale.isPending}
              prefix={
                canBackDate ? <PosBillDateInput cartId={session.cartId} billDate={billDate} items={items} disabled={sale.isPending} /> : undefined
              }
            />
            {billDate && <PosBillDateRates cartId={session.cartId} billDate={billDate} items={items} disabled={sale.isPending || !canBackDate} />}
            {cartQuery.isLoading ? (
              <div className="p-6 text-center text-gray-500">
                <Loader2 className="animate-spin inline mr-2" /> Loading the bill…
              </div>
            ) : cartQuery.isError ? (
              <div className="rounded-md bg-red-50 border border-red-200 p-3 text-red-700">
                {getApiErrorMessage(cartQuery.error, "The bill could not be loaded.")}{" "}
                <Button size="sm" variant="outline" onClick={() => cartQuery.refetch()}>
                  Retry
                </Button>
              </div>
            ) : (
              <PosCartTable
                cartId={session.cartId}
                items={items}
                canEditCost={discountState.data?.canApply ?? false}
                removingId={removingId}
                onRemove={onRemove}
                disabled={sale.isPending}
              />
            )}
            <PosPaymentPanel
              rows={rows}
              setRows={setRows}
              netPayable={netPayable}
              check={payCheck}
              bankOptions={lookup?.bankNames ?? []}
              rewardBalance={customer ? rewardBalance : 0}
              returnBalance={customer ? returnBalance : 0}
              rewardUsed={rewardUsed}
              setRewardUsed={setRewardUsed}
              billTotal={billTotal}
              disabled={sale.isPending}
              oldMetalCustomerId={customer && !isCashCustomer(customer.name) ? customer.id : null}
            />
            <p className="text-xs text-gray-400">
              This bill is your open sale session for {selectedShop.name}; the old Sale screen shows the same bill. Items are held only when
              the sale completes.
            </p>
          </div>

          <div className="space-y-3 xl:sticky xl:top-3 xl:self-start xl:max-h-[calc(100vh-1.5rem)] xl:overflow-y-auto">
            <PosCustomerPanel customer={customer} onChange={changeCustomer} disabled={sale.isPending}
              buyerName={buyerName} onBuyerNameChange={setBuyerName} />
            <PosDiscountPanel
              cartId={session.cartId}
              cartVersion={cartVersion}
              state={discountState.data}
              hasItems={items.length > 0}
              disabled={sale.isPending}
            />
            <PosBillSummary cart={cart} rewardUsed={reward} />
            <PosCompletePanel
              netPayable={netPayable}
              check={payCheck}
              canComplete={canComplete}
              blockedReason={blockedReason}
              completing={sale.isPending}
              onComplete={completeSale}
              onAdvance={() => setAdvanceOpen(true)}
              backDated={!!billDate}
              invoiceNo={
                <PosInvoiceNo
                  shopId={selectedShop.id}
                  isAdmin={isAdmin}
                  disabled={sale.isPending}
                  backDated={billDate ? { date: billDate.date, label: formatDay(billDate.date), invoiceNo, setInvoiceNo } : null}
                  onTypedError={setInvoiceNoError}
                />
              }
            />

          </div>
        </div>
      )}

      {session && customer && (
        <PosAdvanceDialog
          open={advanceOpen}
          onClose={() => setAdvanceOpen(false)}
          cartId={session.cartId}
          customerId={customer.id}
          billTotal={billTotal}
          minAdvancePercent={Number(lookup?.advanceOrderSettings?.minAdvancePercent ?? 0)}
          bankOptions={lookup?.bankNames ?? []}
          onPlaced={onAdvancePlaced}
        />
      )}
    </div>
  );
};

export default CounterPos;
