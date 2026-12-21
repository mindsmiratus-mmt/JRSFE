// The old-metal purchase form (popup), shared by the customer wallet page and the POS counter (JRS docs/OldMetal/
// OLD_METAL_PLAN.md, OM2). Same fields, rate (Rate Center current rate for the purity) and API as before
// (POST api/Wallet/old-metal-purchase: purchase + Return Balance credit in one transaction).
import { useEffect, useRef } from "react";
import { useForm } from "react-hook-form";
import { Loader2, X } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useAllLookUp } from "@/hooks/useLookup";
import { useCurrentRate } from "@/hooks/useCurruntrate";
import { useOldMetalPurchase } from "@/hooks/useWallet";

interface OldMetalPurchaseFormValues {
  customerId: number;
  metalType: string;
  grossWeight: number;
  netWeight: number;
  purity: string;
  purityPercent: number;
  rate: number;
  totalCost: number;
  remarks: string;
  purchaseDate: string;
  shopId: number;
}

/** What the server saved: the POS adds a Return Balance payment for it. */
export interface SavedOldMetalPurchase {
  id: number;
  purchaseNo: string;
  totalCost: number;
}

interface Props {
  customerId: number;
  open: boolean;
  onClose: () => void;
  onSaved?: (purchase: SavedOldMetalPurchase) => void;
  title?: string;
  /** Shown at the top of the form. */
  note?: string;
}

export function OldMetalPurchaseDialog({ customerId, open, onClose, onSaved, title = "Record Old Metal Purchase", note }: Props) {
  const { user, selectedShop } = useAuth();
  const { data: lookupData, isLoading: isLoadingLookup } = useAllLookUp();
  const purchaseMutation = useOldMetalPurchase();

  const activeShopId = selectedShop?.id || user?.shop?.id || 0;

  const { register, watch, setValue, handleSubmit, getValues, reset, formState: { errors } } = useForm<OldMetalPurchaseFormValues>({
    defaultValues: {
      customerId: customerId,
      metalType: "",
      grossWeight: 0,
      netWeight: 0,
      purity: "",
      purityPercent: 0,
      rate: 0,
      totalCost: 0,
      remarks: "",
      purchaseDate: new Date().toISOString(),
      shopId: activeShopId,
    },
  });

  const selectedMetalType = watch("metalType");
  const selectedPurity = watch("purity");
  const purityPercent = watch("purityPercent");
  const grossWeight = watch("grossWeight");
  const rate = watch("rate");

  const { data: activeRate } = useCurrentRate(selectedPurity || null);

  useEffect(() => {
  if (activeRate?.rate && activeRate?.metalType === selectedMetalType) {
    setValue("rate", activeRate.rate, { shouldValidate: true });

    if (activeRate?.purity) {
      const numericPurity = parseFloat(activeRate.purity);
      if (!isNaN(numericPurity)) {
        setValue("purityPercent", numericPurity, { shouldValidate: true });
      }
    }
  } else {
    setValue("rate", 0, { shouldValidate: true });
  }
}, [activeRate, selectedMetalType, setValue]);

  useEffect(() => {
  if (grossWeight > 0 && purityPercent > 0) {
    const calculatedNetWeight = (Number(grossWeight) * Number(purityPercent)) / 100;
    setValue("netWeight", parseFloat(calculatedNetWeight.toFixed(3)), { shouldValidate: true });
  } else {
    setValue("netWeight", 0, { shouldValidate: true });
  }
}, [grossWeight, purityPercent, setValue]);

  // Total value: suggested as gross × rate only until staff type their own; the typed value is saved unchanged (P1a).
  const totalEdited = useRef(false);
  useEffect(() => {
    if (totalEdited.current) return;
    const calculatedCost = (Number(grossWeight) || 0) * (Number(rate) || 0);
    setValue("totalCost", parseFloat(calculatedCost.toFixed(3)), { shouldValidate: true });
  }, [grossWeight, rate, setValue]);

  const onSubmit = (values: OldMetalPurchaseFormValues) => {
    totalEdited.current = false;   // next purchase starts with the suggestion again
    const cleanValues = {
      ...values,
      grossWeight: values.grossWeight || 0,
      netWeight: values.netWeight || 0,
      rate: values.rate || 0,
      purityPercent: values.purityPercent || 0,
    };

    purchaseMutation.mutate(cleanValues, {
      onSuccess: (data: { id: number; purchaseNo: string; totalCost: number }) => {
        onSaved?.({ id: data.id, purchaseNo: data.purchaseNo, totalCost: Number(data.totalCost) });
        reset({ 
          ...getValues(), 
          grossWeight: 0, 
          netWeight: 0, 
          purityPercent: 0,
          totalCost: 0, 
          remarks: "", 
          purchaseDate: new Date().toISOString() 
        });
        onClose();
      },
    });
  };

  const getPurityOptions = () => {
    if (selectedMetalType?.toLowerCase() === "gold") return lookupData?.goldPurity || [];
    if (selectedMetalType?.toLowerCase() === "silver") return lookupData?.silverPurity || [];
    if (selectedMetalType?.toLowerCase() === "diamond") return lookupData?.diamondPurity || [];
    return [];
  };

  const inputClass = "w-full rounded-md border border-gray-300 bg-white px-3 py-1.5 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-transparent disabled:bg-gray-100 disabled:text-gray-500";
  const labelClass = "block text-sm font-medium text-gray-700 mb-1";

  if (!open) return null;

  return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-4xl rounded-lg bg-white shadow-xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b p-4">
              <h3 className="text-lg font-semibold text-gray-900">{title}</h3>
              <button onClick={() => onClose()} className="h-5 w-5 rounded-md text-gray-400 hover:text-gray-500 focus:outline-none">
               <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-4 sm:p-5">
              {isLoadingLookup ? (
                <div className="flex justify-center p-8"><Loader2 className="animate-spin text-blue-600" /></div>
              ) : (
                <form onSubmit={handleSubmit(onSubmit)} className="space-y-5">
                  {note && <p className="text-sm text-gray-600 bg-blue-50 border border-blue-100 rounded p-2">{note}</p>}
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">

                    <div className="md:col-span-2 lg:col-span-1">
                      <label className={labelClass}>Metal Type</label>
                      <select {...register("metalType", { required: "Required" })} className={inputClass}>
                        <option value="">Select</option>
                        {lookupData?.metalTypes?.map((metal: string) => <option key={metal} value={metal}>{metal}</option>)}
                      </select>
                      {errors.metalType && <p className="text-xs text-red-500 mt-1">{errors.metalType.message}</p>}
                    </div>

                    <div>
                      <label className={labelClass}>Purity (ID)</label>
                      <select {...register("purity", { required: "Required" })} disabled={!selectedMetalType} className={inputClass}>
                        <option value="">Select</option>
                        {getPurityOptions().map((p: string) => <option key={p} value={p}>{p}</option>)}
                      </select>
                      {errors.purity && <p className="text-xs text-red-500 mt-1">{errors.purity.message}</p>}
                    </div>

                    <div>
                      <label className={labelClass}>Purity %</label>
                      <input 
                        type="number" step="0.01" 
                        {...register("purityPercent", { required: "Required", valueAsNumber: true, min: { value: 0.01, message: "> 0" }, max: { value: 100, message: "Max 100" } })} 
                        className={inputClass} 
                      />
                      <div className="flex justify-between items-start mt-0.5">
                        <p className="text-[10px] text-gray-500 leading-tight">Editable %</p>
                        {errors.purityPercent && <p className="text-xs text-red-500 leading-tight">{errors.purityPercent.message}</p>}
                      </div>
                    </div>

                    <div>
                      <label className={labelClass}>Rate (per gram, optional)</label>
                      <input 
                        type="number" step="0.01" 
                        {...register("rate", { setValueAs: (v) => (v === "" || v == null ? 0 : Number(v)), min: { value: 0, message: "Cannot be negative" } })} 
                        className={inputClass} 
                      />
                      <div className="flex justify-between items-start mt-0.5">
                        <p className="text-[10px] text-gray-500 leading-tight">{activeRate ? "Auto-filled." : "Select purity."}</p>
                        {errors.rate && <p className="text-xs text-red-500 leading-tight">{errors.rate.message}</p>}
                      </div>
                    </div>

                    <div>
                      <label className={labelClass}>Gross Weight (g)</label>
                      <input 
                        type="number" step="0.001" 
                        {...register("grossWeight", { required: "Required", valueAsNumber: true, min: { value: 0.001, message: "Must be > 0" } })} 
                        className={inputClass} 
                      />
                      {errors.grossWeight && <p className="text-xs text-red-500 mt-1">{errors.grossWeight.message}</p>}
                    </div>

                    <div>
                      <label className={labelClass}>Pure Weight (g)</label>
                      <input 
                        type="number" step="0.001" readOnly 
                        {...register("netWeight", { required: "Required", valueAsNumber: true, min: { value: 0.001, message: "Must be > 0" }})} 
                        className={`${inputClass} bg-gray-50`} 
                      />
                      <div className="flex justify-between items-start mt-0.5">
                        <p className="text-[10px] text-gray-500 leading-tight">Auto-calculated.</p>
                        {errors.netWeight && <p className="text-xs text-red-500 leading-tight">{errors.netWeight.message}</p>}
                      </div>
                    </div>

                    <div className="md:col-span-2">
                      <label className={labelClass}>Total Cost</label>
                      {/* UPDATE: step="0.001" applied here to match the 3 decimals rule */}
                      <input type="number" step="0.001" {...register("totalCost", { valueAsNumber: true, required: "Enter the total value", min: { value: 0.001, message: "Must be > 0" }, onChange: () => { totalEdited.current = true; } })} className={inputClass} />
                      {errors.totalCost && <p className="text-xs text-red-500 mt-1">{errors.totalCost.message}</p>}
                    </div>
                  </div>

                  <div>
                    <label className={labelClass}>Remarks</label>
                    <input type="text" placeholder="Condition of item, description, etc." {...register("remarks")} className={inputClass} />
                  </div>

                  <div className="flex justify-end space-x-3 pt-4 border-t">
                    <button type="button" onClick={() => onClose()} className="px-4 py-2 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-md hover:bg-gray-50">
                      Cancel
                    </button>
                    <button type="submit" disabled={purchaseMutation.isPending} className="flex items-center justify-center rounded-md bg-blue-600 px-5 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:bg-blue-400">
                      {purchaseMutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Submit Purchase
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        </div>
  );
}

export default OldMetalPurchaseDialog;
