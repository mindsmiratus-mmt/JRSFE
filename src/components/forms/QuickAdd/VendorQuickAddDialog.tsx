// Add Vendor without leaving the page. The fields, validation, payload and API (useCreateVendor → POST /Vendor) are
// the ones of the Stock → New "Add New Vendor" dialog (StockEntryForm.tsx), which is left untouched.
// Differences, both deliberate: the vendor is always created active (an inactive vendor can't be used on a receipt),
// and a vendor with the same name as an existing one is refused, because the API has no duplicate check.
import { useQueryClient } from "@tanstack/react-query";
import { Formik, Form, Field } from "formik";
import * as Yup from "yup";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "@/components/ui/toast";
import { useCreateVendor, type CreateVendorData, type Vendor } from "@/hooks/useVendor";
import { getApiErrorMessage } from "@/utils/formInput";

// Same rules as the Stock → New VendorSchema.
const VendorSchema = Yup.object().shape({
    name: Yup.string()
        .trim()
        .required("Vendor name is required")
        .min(2, "Minimum 2 characters required"),
    phone: Yup.string()
        .trim()
        .required("Phone number is required")
        .min(10, "Phone number must be at least 10 digits")
        .max(15, "Phone number cannot exceed 15 digits")
        .matches(/^[0-9+\-\s()]+$/, "Enter a valid phone number"),
    email: Yup.string().email("Invalid email").trim().nullable(),
    gstin: Yup.string().trim().nullable(),
    pan: Yup.string().trim().nullable(),
    adharNo: Yup.string().trim().nullable(),
    address: Yup.string().trim().nullable(),
    state: Yup.string().trim().nullable(),
    city: Yup.string().trim().nullable(),
    pinCode: Yup.string().trim().nullable(),
    vendorType: Yup.string().trim().nullable(),
});

const initialValues = {
    name: "", phone: "", email: "", gstin: "", pan: "", adharNo: "",
    address: "", state: "", city: "", pinCode: "", vendorType: "",
};
type VendorFormValues = typeof initialValues;

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export const VendorQuickAddDialog = ({ open, onOpenChange, vendors, onCreated }: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    /** The vendors the page already shows; used for the duplicate-name check and to find the new vendor. */
    vendors: Vendor[];
    /** Called with the new vendor once it is in the vendor list (null if it couldn't be identified). */
    onCreated: (vendor: Vendor | null) => void;
}) => {
    const queryClient = useQueryClient();
    const createVendor = useCreateVendor();

    const submit = async (values: VendorFormValues, { setFieldError, resetForm }: {
        setFieldError: (field: string, message: string) => void; resetForm: () => void;
    }) => {
        const name = values.name.trim();
        const existing = vendors.find((v) => sameName(v.name, name));
        if (existing) {
            setFieldError("name", `"${existing.name}" already exists. Close this and select it from the list.`);
            return;
        }
        const previousIds = new Set(vendors.map((v) => v.id));
        try {
            const created = await createVendor.mutateAsync({
                name,
                phone: values.phone?.trim() || undefined,
                // null, not "", when empty (as Stock → New): the API's [EmailAddress] rejects an empty string.
                email: values.email?.trim() || null,
                gstin: values.gstin?.trim() || undefined,
                pan: values.pan?.trim() || undefined,
                adharNo: values.adharNo?.trim() || undefined,
                address: values.address?.trim() || undefined,
                state: values.state?.trim() || undefined,
                city: values.city?.trim() || undefined,
                pinCode: values.pinCode?.trim() || undefined,
                vendorType: values.vendorType?.trim() || undefined,
                isActive: true,
            } as unknown as CreateVendorData);

            // POST /Vendor answers 201 with no body (only a Location header), so the new vendor is found in the
            // refreshed list: by id if one came back, otherwise the one new row with this name.
            await queryClient.refetchQueries({ queryKey: ["all_vendor"] });
            const fresh = queryClient.getQueryData<Vendor[]>(["all_vendor"]) ?? [];
            const match = (created as Vendor | undefined)?.id
                ? fresh.find((v) => v.id === (created as Vendor).id)
                : fresh.filter((v) => !previousIds.has(v.id) && sameName(v.name, name)).sort((a, b) => b.id - a.id)[0];

            toast.success(match ? `Vendor "${match.name}" created and selected` : "Vendor created. Select it from the list.");
            resetForm();
            onOpenChange(false);
            onCreated(match ?? null);
        } catch (err) {
            toast.error(getApiErrorMessage(err, "Failed to create vendor"));
        }
    };

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="max-w-2xl">
                <DialogHeader>
                    <DialogTitle>Add New Vendor</DialogTitle>
                </DialogHeader>
                <Formik
                    initialValues={initialValues}
                    validationSchema={VendorSchema}
                    validateOnBlur={false}
                    validateOnChange={false}
                    onSubmit={submit}
                >
                    {({ errors, touched, isSubmitting, submitForm }) => (
                        <Form noValidate className="space-y-4">
                            <div className="grid gap-2">
                                <Label htmlFor="qa-vendor-name">Vendor Name *</Label>
                                <Field as={Input} id="qa-vendor-name" name="name" placeholder="e.g. ABC Jewels" disabled={isSubmitting} autoFocus />
                                {touched.name && errors.name && (
                                    <p className="text-sm text-red-500">{errors.name}</p>
                                )}
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                <div className="grid gap-2">
                                    <Label htmlFor="qa-vendor-phone">Phone *</Label>
                                    <Field as={Input} id="qa-vendor-phone" name="phone" placeholder="1234567890" disabled={isSubmitting} />
                                    {touched.phone && errors.phone && <p className="text-sm text-red-500">{errors.phone}</p>}
                                </div>
                                <div className="grid gap-2">
                                    <Label htmlFor="qa-vendor-email">Email</Label>
                                    <Field as={Input} id="qa-vendor-email" name="email" type="email" placeholder="vendor@example.com" disabled={isSubmitting} />
                                    {touched.email && errors.email && <p className="text-sm text-red-500">{errors.email}</p>}
                                </div>
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                <div className="grid gap-2">
                                    <Label htmlFor="qa-vendor-gstin">GSTIN</Label>
                                    <Field as={Input} id="qa-vendor-gstin" name="gstin" placeholder="e.g. 27AAECS9290R1Z5" disabled={isSubmitting} />
                                </div>
                                <div className="grid gap-2">
                                    <Label htmlFor="qa-vendor-pan">PAN</Label>
                                    <Field as={Input} id="qa-vendor-pan" name="pan" placeholder="e.g. AAECS9290R" disabled={isSubmitting} />
                                </div>
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                <div className="grid gap-2">
                                    <Label htmlFor="qa-vendor-adhar">Aadhaar No</Label>
                                    <Field as={Input} id="qa-vendor-adhar" name="adharNo" placeholder="e.g. 1234 5678 9012" disabled={isSubmitting} />
                                </div>
                                <div className="grid gap-2">
                                    <Label htmlFor="qa-vendor-type">Vendor Type</Label>
                                    <Field as={Input} id="qa-vendor-type" name="vendorType" placeholder="e.g. Supplier" disabled={isSubmitting} />
                                </div>
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                                <div className="grid gap-2">
                                    <Label htmlFor="qa-vendor-state">State</Label>
                                    <Field as={Input} id="qa-vendor-state" name="state" placeholder="e.g. Maharashtra" disabled={isSubmitting} />
                                </div>
                                <div className="grid gap-2">
                                    <Label htmlFor="qa-vendor-city">City</Label>
                                    <Field as={Input} id="qa-vendor-city" name="city" placeholder="e.g. Mumbai" disabled={isSubmitting} />
                                </div>
                                <div className="grid gap-2">
                                    <Label htmlFor="qa-vendor-pin">Pin Code</Label>
                                    <Field as={Input} id="qa-vendor-pin" name="pinCode" placeholder="e.g. 400001" disabled={isSubmitting} />
                                </div>
                            </div>
                            <div className="grid gap-2">
                                <Label htmlFor="qa-vendor-address">Address</Label>
                                <Field as={Input} id="qa-vendor-address" name="address" placeholder="Street, area, city" disabled={isSubmitting} />
                            </div>
                            <DialogFooter>
                                <Button type="button" variant="ghost" onClick={() => onOpenChange(false)} disabled={isSubmitting}>Cancel</Button>
                                <Button type="button" onClick={submitForm} disabled={isSubmitting}>
                                    {isSubmitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                                    Create
                                </Button>
                            </DialogFooter>
                        </Form>
                    )}
                </Formik>
            </DialogContent>
        </Dialog>
    );
};

export default VendorQuickAddDialog;
