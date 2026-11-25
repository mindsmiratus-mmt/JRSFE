// Add Category without leaving the page. Fields, validation, payload and API (useCreateCategory → POST /Category) are
// the ones of the Stock → New "Add New Category" dialog (StockEntryForm.tsx), which is left untouched. The server keeps
// enforcing the category rules (unique name, unique 2-character Tag Code, two levels only, valid parent) and its message
// is shown as is.
import { useQueryClient } from "@tanstack/react-query";
import { Formik, Form, Field } from "formik";
import * as Yup from "yup";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "@/components/ui/toast";
import { useCreateCategory, isCategoryActive, getStockCategoryOptions, type Category } from "@/hooks/useCategory";
import { alphanumericUpper, getApiErrorMessage } from "@/utils/formInput";

// Same rules as the Stock → New CategorySchema.
const CategorySchema = Yup.object().shape({
    categoryName: Yup.string()
        .trim()
        .required("Category name is required")
        .min(2, "Minimum 2 characters required"),
    description: Yup.string().trim().nullable(),
    // Optional Tag Code: exactly 2 characters A–Z / 0–9 when given (locked once saved).
    code: Yup.string()
        .test("tag-code", "Tag Code must be exactly 2 characters (A–Z, 0–9)", (v) => !v || /^[A-Z0-9]{2}$/.test(v)),
});

const initialValues = { categoryName: "", description: "", parentId: "", code: "" };
type CategoryFormValues = typeof initialValues;

export const CategoryQuickAddDialog = ({ open, onOpenChange, categories, onCreated }: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    categories: Category[];
    /** Called with the new category's name when it can take new stock (an active leaf), otherwise null. */
    onCreated: (categoryName: string | null) => void;
}) => {
    const queryClient = useQueryClient();
    const createCategory = useCreateCategory();

    const submit = async (values: CategoryFormValues, { resetForm }: { resetForm: () => void }) => {
        try {
            const created = await createCategory.mutateAsync({
                categoryName: values.categoryName.trim(),
                description: values.description?.trim() || "",
                parentId: values.parentId ? Number(values.parentId) : null,
                code: values.code || null,
            });
            await queryClient.refetchQueries({ queryKey: ["all_category"] });
            const fresh = queryClient.getQueryData<Category[]>(["all_category"]) ?? [];
            const name = created?.categoryName ?? values.categoryName.trim();
            const selectable = getStockCategoryOptions(fresh).some((o) => o.value === name);

            toast.success(selectable ? `Category "${name}" created and selected` : `Category "${name}" created`);
            resetForm();
            onOpenChange(false);
            onCreated(selectable ? name : null);
        } catch (err) {
            // The server's reason (duplicate name, code taken, invalid parent, ...).
            toast.error(getApiErrorMessage(err, "Failed to create category"));
        }
    };

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="max-w-lg">
                <DialogHeader>
                    <DialogTitle>Add New Category</DialogTitle>
                </DialogHeader>
                <Formik
                    initialValues={initialValues}
                    validationSchema={CategorySchema}
                    validateOnBlur={false}
                    validateOnChange={false}
                    onSubmit={submit}
                >
                    {({ errors, touched, isSubmitting, submitForm, values, setFieldValue }) => (
                        <Form noValidate className="space-y-4">
                            <div className="grid gap-2">
                                <Label htmlFor="qa-category-name">Category Name</Label>
                                <Field as={Input} id="qa-category-name" name="categoryName" placeholder="e.g. Ring" disabled={isSubmitting} autoFocus />
                                {touched.categoryName && errors.categoryName && <p className="text-sm text-red-500">{errors.categoryName}</p>}
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                <div className="grid gap-2">
                                    <Label htmlFor="qa-category-parent">Parent Category</Label>
                                    <select
                                        id="qa-category-parent"
                                        className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                                        value={values.parentId}
                                        onChange={(e) => setFieldValue("parentId", e.target.value)}
                                        disabled={isSubmitting}
                                    >
                                        <option value="">None (top level)</option>
                                        {categories
                                            .filter((c) => c.parentId == null && isCategoryActive(c))
                                            .map((c) => <option key={c.id} value={String(c.id)}>{c.categoryName}</option>)}
                                    </select>
                                </div>
                                <div className="grid gap-2">
                                    <Label htmlFor="qa-category-code">Tag Code</Label>
                                    <Input
                                        id="qa-category-code"
                                        value={values.code}
                                        onChange={(e) => setFieldValue("code", alphanumericUpper(e.target.value, 2))}
                                        placeholder="e.g. LR (optional)"
                                        maxLength={2}
                                        className="font-mono uppercase"
                                        disabled={isSubmitting}
                                    />
                                    {errors.code
                                        ? <p className="text-sm text-red-500">{errors.code}</p>
                                        : <p className="text-xs text-muted-foreground">Can't be changed after saving.</p>}
                                </div>
                            </div>
                            <div className="grid gap-2">
                                <Label htmlFor="qa-category-description">Description</Label>
                                <Field as={Textarea} id="qa-category-description" name="description" placeholder="Optional description" rows={3} disabled={isSubmitting} />
                                {touched.description && errors.description && <p className="text-sm text-red-500">{errors.description}</p>}
                            </div>
                            <DialogFooter>
                                <Button type="button" variant="ghost" onClick={() => onOpenChange(false)} disabled={isSubmitting}>Cancel</Button>
                                <Button type="button" onClick={submitForm} disabled={isSubmitting}>
                                    {isSubmitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                                    Save Category
                                </Button>
                            </DialogFooter>
                        </Form>
                    )}
                </Formik>
            </DialogContent>
        </Dialog>
    );
};

export default CategoryQuickAddDialog;
