import { useState, useEffect, useMemo } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Loader2, Edit, Ban, RotateCcw, FolderTree, LayoutGrid, Table as TableIcon, Lock } from "lucide-react";
import { format } from "date-fns";
import { useSafeDialog } from "@/hooks/useSafeDialog"
import { cn } from "@/lib/utils";
import { getModulePermissions } from "@/utils/permission";
import { alphanumericUpper, getApiErrorMessage } from "@/utils/formInput";

import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogFooter,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { CommonTable } from "@/components/ui/table";
import { Formik, Form, Field } from "formik";
import * as Yup from "yup";
import { toast } from "@/components/ui/toast";
import { ConfirmDialog } from "@/components/ui/confirmDialog";

import {
  useAllCategory,
  useCreateCategory,
  useUpdateCategory,
  useSetCategoryActive,
  isCategoryActive,
  getParentIds,
  type Category as CategoryRow,
  type CreateCategoryData,
  type UpdateCategoryData,
} from "@/hooks/useCategory";
import { useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { SearchInput } from "@/components/ui/searchInput";
import { DateInput } from "@/components/ui/DatePicker";
import { Textarea } from "@/components/ui/textarea";

// Tag Code rules (JRS/docs/Stock/CATEGORY_TAG_NUMBER_REDESIGN.md §3.1): exactly two characters
// A–Z / 0–9, admin-chosen, unique, set once and then locked. Blank = no code yet.
const CategorySchema = Yup.object().shape({
  name: Yup.string()
    .trim()
    .required("Category name is required")
    .min(3, "Minimum 3 characters required"),
  // Optional, but at least 10 characters when given. (A bare .min(10) also rejected an empty
  // description, which blocked editing — e.g. assigning a code to — a category that has none.)
  description: Yup.string()
    .trim()
    .test("min-if-given", "Minimum 10 characters required", (v) => !v || v.length >= 10),
  code: Yup.string()
    .test("tag-code", "Tag Code must be exactly 2 characters (A–Z, 0–9)", (v) => !v || /^[A-Z0-9]{2}$/.test(v)),
});

const NEEDS_CODE_HELP = "A category needs a Tag Code before it can receive new stock with the new Tag Numbers.";

export const Category = () => {
  const queryClient = useQueryClient();
  const { open, setOpen, close } = useSafeDialog()
  const [editId, setEditId] = useState<number | null>(null);
  const [searchTerm, setSearchTerm] = useState("");
  const [needsCodeOnly, setNeedsCodeOnly] = useState(false);

  // View Mode: 'table' or 'grid'
  const [viewMode, setViewMode] = useState<"table" | "grid">("table");

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [fromDate, setFromDate] = useState<string | null>(null);
  const [toDate, setToDate] = useState<string | null>(null);

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [deactivatingId, setDeactivatingId] = useState<number | null>(null);
  const [debouncedSearch, setDebouncedSearch] = useState("");

  const { permissions, user } = useAuth();
  const { hasRead, hasCreate, hasUpdate, hasDelete } = getModulePermissions(permissions, user, 'Category');

  const isBefore = (a: string | null, b: string | null) => {
    if (!a || !b) return false;
    return new Date(a) < new Date(b);
  };

  const isAfter = (a: string | null, b: string | null) => {
    if (!a || !b) return false;
    return new Date(a) > new Date(b);
  };

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchTerm);
      setPage(1);
    }, 500);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, fromDate, toDate, needsCodeOnly]);

  // The whole list (a few dozen rows) in tree order from the server; search, filters and paging
  // are applied here so a child always appears next to its parent.
  const { data: allCategories = [], isLoading, isFetching } = useAllCategory();

  const parentIds = useMemo(() => getParentIds(allCategories), [allCategories]);
  const byId = useMemo(() => new Map(allCategories.map((c) => [c.id, c])), [allCategories]);
  const needsCodeCount = useMemo(
    () => allCategories.filter((c) => isCategoryActive(c) && !c.code && !parentIds.has(c.id)).length,
    [allCategories, parentIds]
  );

  const filtered = useMemo(() => {
    const keyword = debouncedSearch.trim().toLowerCase();
    const from = fromDate ? new Date(fromDate) : null;
    const to = toDate ? new Date(new Date(toDate).setHours(23, 59, 59, 999)) : null;
    return allCategories.filter((c) => {
      if (keyword && !c.categoryName.toLowerCase().includes(keyword) && !(c.code ?? "").toLowerCase().includes(keyword)) return false;
      if (needsCodeOnly && (c.code || !isCategoryActive(c) || parentIds.has(c.id))) return false;
      const created = new Date(c.createDate);
      if (from && created < from) return false;
      if (to && created > to) return false;
      return true;
    });
  }, [allCategories, debouncedSearch, fromDate, toDate, needsCodeOnly, parentIds]);

  const totalCount = filtered.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const categories = filtered.slice((page - 1) * pageSize, page * pageSize);

  const createMutation = useCreateCategory();
  const updateMutation = useUpdateCategory();
  const setActiveMutation = useSetCategoryActive();

  const refreshLists = () => {
    queryClient.invalidateQueries({ queryKey: ['all_category'] });
    queryClient.invalidateQueries({ queryKey: ['categories'] });
  };

  const editingCategory = editId ? byId.get(editId) ?? null : null;
  const editingHasChildren = !!editingCategory && parentIds.has(editingCategory.id);

  // Parent choices: active top-level categories, never the category itself.
  const parentOptions = allCategories.filter(
    (c) => c.parentId == null && isCategoryActive(c) && c.id !== editId
  );

  const handleSubmit = (values: any, { resetForm, setSubmitting }: any) => {
    const trimmedName = values.name.trim();
    const trimmedDescription = values.description.trim();
    const parentId = values.parentId ? Number(values.parentId) : 0;
    // A saved code is locked; only send one while the category has none.
    const code = editingCategory?.code ? null : (values.code || null);

    const updatePayload: UpdateCategoryData = {
      id: editId,
      categoryName: trimmedName,
      description: trimmedDescription,
      parentId,
      code,
      updatedBy: user?.username,
    };

    const createPayload: CreateCategoryData = {
      categoryName: trimmedName,
      description: trimmedDescription,
      parentId: parentId || null,
      code,
      createdBy: user?.username,
    };

    const onSuccess = () => {
      toast.success(`Category ${editId ? "updated" : "created"} successfully`);
      close();
      setEditId(null);
      resetForm();
      refreshLists();
    };

    const onError = (err: unknown) => {
      setSubmitting(false);
      toast.error(getApiErrorMessage(err, `Failed to ${editId ? "update" : "create"} category`));
    };

    if (editId) {
      updateMutation.mutate({ id: editId, data: updatePayload }, { onSuccess, onError });
    } else {
      createMutation.mutate(createPayload, { onSuccess, onError });
    }
  };

  const handleEdit = (row: CategoryRow) => {
    setEditId(Number(row?.id));
    setOpen(true);
  };

  const handleDeactivate = (id: number) => {
    setDeactivatingId(id);
    setConfirmOpen(true);
  };

  const setActive = (id: number, active: boolean) => {
    setActiveMutation.mutate({ id, active }, {
      onSuccess: () => {
        toast.success(`Category ${active ? "activated" : "deactivated"}`);
        setConfirmOpen(false);
        setDeactivatingId(null);
        refreshLists();
      },
      onError: (err) => {
        toast.error(getApiErrorMessage(err, `Failed to ${active ? "activate" : "deactivate"} category`));
        setConfirmOpen(false);
        setDeactivatingId(null);
      },
    });
  };

  const parentName = (c: CategoryRow) => (c.parentId != null ? byId.get(c.parentId)?.categoryName : undefined);

  const codeBadge = (c: CategoryRow) => {
    if (c.code) {
      return (
        <span className="inline-flex items-center gap-1 rounded-md bg-gray-100 px-2 py-0.5 font-mono text-sm font-semibold text-gray-800" title="Tag Code (locked)">
          {c.code}<Lock className="h-3 w-3 text-gray-400" />
        </span>
      );
    }
    if (parentIds.has(c.id)) {
      return <span className="text-xs text-gray-400" title="Parent categories don't take new stock, so they need no code">Not needed</span>;
    }
    return (
      <span className="rounded-md bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800" title={NEEDS_CODE_HELP}>
        Needs code
      </span>
    );
  };

  const statusBadge = (c: CategoryRow) =>
    isCategoryActive(c)
      ? <span className="rounded-md bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700">Active</span>
      : <span className="rounded-md bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-500">Inactive</span>;

  const nameCell = (c: CategoryRow) => (
    <div className={cn("flex flex-col", c.parentId != null && "pl-5 border-l-2 border-gray-200")}>
      <span className={cn("font-medium", isCategoryActive(c) ? "text-gray-900" : "text-gray-400 line-through")}>{c.categoryName}</span>
      {c.parentId != null && <span className="text-xs text-gray-500">under {parentName(c) ?? "—"}</span>}
    </div>
  );

  // Block the UI completely if the user has no Read permissions
  if (!hasRead) {
    return (
      <div className="flex h-[50vh] items-center justify-center p-6">
        <div className="text-center">
          <h2 className="text-2xl font-bold text-gray-800">Access Denied</h2>
          <p className="mt-2 text-gray-600">You do not have permission to view categories.</p>
        </div>
      </div>
    );
  }

  const deactivatingName = deactivatingId ? byId.get(deactivatingId)?.categoryName : "";

  return (
    <div className="space-y-6 p-4 sm:p-6 max-w-full overflow-x-hidden">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <h1 className="text-2xl sm:text-3xl font-bold flex items-center gap-3">
          <FolderTree className="w-8 h-8 text-[#b08d28]" />
          Categories
        </h1>

        <div className="flex gap-2 w-full sm:w-auto items-center">
            {/* View Toggle */}
            <div className="bg-muted p-1 rounded-lg flex items-center gap-1 border">
                <Button
                    variant={viewMode === "table" ? "default" : "ghost"}
                    size="sm"
                    onClick={() => setViewMode("table")}
                    className={cn(
                        "h-8 px-2",
                        viewMode === "table" && "bg-white text-black shadow-sm hover:bg-white"
                    )}
                >
                    <TableIcon className="w-4 h-4 mr-1.5" /> Table
                </Button>
                <Button
                    variant={viewMode === "grid" ? "default" : "ghost"}
                    size="sm"
                    onClick={() => setViewMode("grid")}
                    className={cn(
                        "h-8 px-2",
                        viewMode === "grid" && "bg-white text-black shadow-sm hover:bg-white"
                    )}
                >
                    <LayoutGrid className="w-4 h-4 mr-1.5" /> Grid
                </Button>
            </div>

            <Dialog open={open} onOpenChange={(v) => { setOpen(v); if (!v) setEditId(null); }}>
                {hasCreate && (
                    <DialogTrigger asChild>
                        <Button className="h-10">Add Category</Button>
                    </DialogTrigger>
                )}

                <DialogContent size="2xl" onEscapeKeyDown={close} onPointerDownOutside={close}>
                    <DialogHeader>
                        <DialogTitle>{editId ? "Edit" : "Add New"} Category</DialogTitle>
                    </DialogHeader>
                    <Formik
                        enableReinitialize
                        initialValues={{
                            name: editingCategory?.categoryName || "",
                            description: editingCategory?.description || "",
                            parentId: editingCategory?.parentId ? String(editingCategory.parentId) : "",
                            code: editingCategory?.code || "",
                        }}
                        validationSchema={CategorySchema}
                        onSubmit={handleSubmit}
                        validateOnBlur={false}
                        validateOnChange={true}
                    >
                        {({ errors, touched, isSubmitting, submitForm, resetForm, values, setFieldValue }) => {
                            const handleClose = () => {
                                resetForm();
                                close();
                            };
                            const codeLocked = !!editingCategory?.code;

                            return (
                                <Form noValidate>
                                    <div className="space-y-6 py-4">
                                        <div className="space-y-2">
                                            <Label htmlFor="name">Category Name *</Label>
                                            <Field as={Input} name="name" placeholder="Enter name" disabled={isSubmitting} />
                                            {touched.name && errors.name && <p className="text-sm text-red-500">{errors.name}</p>}
                                        </div>
                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                            <div className="space-y-2">
                                                <Label htmlFor="parentId">Parent Category</Label>
                                                <select
                                                    id="parentId"
                                                    className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm disabled:opacity-60"
                                                    value={values.parentId}
                                                    onChange={(e) => setFieldValue("parentId", e.target.value)}
                                                    disabled={isSubmitting || editingHasChildren}
                                                >
                                                    <option value="">None (top level)</option>
                                                    {parentOptions.map((p) => (
                                                        <option key={p.id} value={String(p.id)}>{p.categoryName}</option>
                                                    ))}
                                                </select>
                                                <p className="text-xs text-muted-foreground">
                                                    {editingHasChildren
                                                        ? "This category has sub-categories, so it stays at the top level (two levels only)."
                                                        : "Only two levels: a sub-category can't have its own sub-categories."}
                                                </p>
                                            </div>
                                            <div className="space-y-2">
                                                <Label htmlFor="code">Tag Code</Label>
                                                <Input
                                                    id="code"
                                                    value={values.code}
                                                    onChange={(e) => setFieldValue("code", alphanumericUpper(e.target.value, 2))}
                                                    placeholder="e.g. LR"
                                                    maxLength={2}
                                                    readOnly={codeLocked}
                                                    disabled={isSubmitting}
                                                    className={cn("font-mono uppercase", codeLocked && "bg-muted cursor-not-allowed")}
                                                />
                                                {errors.code ? (
                                                    <p className="text-sm text-red-500">{errors.code}</p>
                                                ) : (
                                                    <p className="text-xs text-muted-foreground">
                                                        {codeLocked
                                                            ? "Locked: a Tag Code can't be changed once saved."
                                                            : "2 characters, A–Z / 0–9. Can't be changed after saving. Optional for now."}
                                                    </p>
                                                )}
                                            </div>
                                        </div>
                                        <div className="space-y-2">
                                            <Label htmlFor="description">Description</Label>
                                            <Field as={Textarea} name="description" placeholder="Enter description" disabled={isSubmitting} />
                                            {touched.description && errors.description && <p className="text-sm text-red-500">{errors.description}</p>}
                                        </div>
                                    </div>
                                    <DialogFooter>
                                        <Button type="button" variant="outline" onClick={handleClose} disabled={isSubmitting}>
                                            Cancel
                                        </Button>
                                        <Button type="button" onClick={submitForm} disabled={isSubmitting}>
                                            {isSubmitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                                            {editId ? "Update" : "Create"}
                                        </Button>
                                    </DialogFooter>
                                </Form>
                            )
                        }}
                    </Formik>
                </DialogContent>
            </Dialog>
        </div>
      </div>

      {/* Deactivate Confirmation (categories are never deleted, so their codes stay reserved) */}
      <ConfirmDialog
        open={confirmOpen}
        title={`Deactivate ${deactivatingName || "category"}?`}
        message="It will no longer be offered for new stock. Existing stock keeps this category, and it can be activated again later."
        onConfirm={() => deactivatingId && setActive(deactivatingId, false)}
        onCancel={() => { setConfirmOpen(false); setDeactivatingId(null); }}
        variant="destructive"
      />

      {/* Needs-code summary */}
      {needsCodeCount > 0 && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <span>
            <strong>{needsCodeCount}</strong> active {needsCodeCount === 1 ? "category needs" : "categories need"} a Tag Code. {NEEDS_CODE_HELP}
          </span>
          <Button variant="outline" size="sm" className="bg-white" onClick={() => setNeedsCodeOnly((v) => !v)}>
            {needsCodeOnly ? "Show all" : "Show only these"}
          </Button>
        </div>
      )}

      {/* Filters */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 bg-white p-4 rounded-lg border border-gray-100 shadow-sm">
        <div className="relative">
          <SearchInput
            placeholder="Search name or code..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            onClear={() => setSearchTerm("")}
            className="max-w-md"
          />
        </div>

        <DateInput
          value={fromDate || ""}
          onValueChange={(val) => {
            if (val && toDate && isAfter(val, toDate)) {
              toast.error("From date cannot be after To date");
              return;
            }
            setFromDate(val);
            setPage(1);
          }}
          placeholder="From Date"
          max={toDate || undefined}
        />

        <DateInput
          value={toDate || ""}
          onValueChange={(val) => {
            if (val && fromDate && isBefore(val, fromDate)) {
              toast.error("To date cannot be before From date");
              return;
            }
            setToDate(val);
            setPage(1);
          }}
          placeholder="To Date"
          min={fromDate || undefined}
        />
      </div>

      {/* Clear Filters */}
      {(searchTerm || fromDate || toDate || needsCodeOnly) && (
        <div className="flex justify-end">
            <Button variant="ghost" size="sm" onClick={() => { setSearchTerm(""); setFromDate(null); setToDate(null); setNeedsCodeOnly(false); }} className="text-gray-500 hover:text-gray-800">
                Clear Filters
            </Button>
        </div>
      )}

      {/* Content Views */}
      {isLoading || isFetching ? (
          <div className="flex justify-center py-8"><p className="text-gray-500">Loading categories...</p></div>
      ) : categories.length === 0 ? (
          <div className="bg-white rounded-lg p-8 text-center border border-gray-200">
              <p className="text-gray-500">No categories found.</p>
          </div>
      ) : viewMode === "table" ? (
          /* --- TABLE VIEW --- */
          <div className="w-full bg-white rounded-lg shadow-sm border border-gray-200 overflow-hidden">
              <CommonTable
                columns={[
                  { key: "categoryName", label: "Name", render: (r: CategoryRow) => nameCell(r) },
                  { key: "code", label: "Tag Code", render: (r: CategoryRow) => codeBadge(r) },
                  { key: "isActive", label: "Status", render: (r: CategoryRow) => statusBadge(r) },
                  { key: "description", label: "Description", render: (r: CategoryRow) => <span className="text-gray-600">{r.description || "-"}</span> },
                  { key: "createDate", label: "Created On", render: (r: CategoryRow) => <span className="whitespace-nowrap">{format(new Date(r.createDate), "dd-MMM-yyyy hh:mm a")}</span> },
                ]}
                data={categories}
                loading={isLoading || isFetching}
                emptyMessage="No categories found"
                pagination={{
                    page: page,
                    pageSize: pageSize,
                    total: totalCount,
                    totalPages: totalPages,
                    onPageChange: (newPage: number) => setPage(newPage),
                    onPageSizeChange: (newPageSize: number) => {
                        setPageSize(newPageSize);
                        setPage(1);
                    }
                }}
                actions={[
                  ...(hasUpdate
                    ? [{ label: "Edit", icon: <Edit className="h-4 w-4" />, onClick: handleEdit }]
                    : []),
                  ...(hasDelete
                    ? [
                        { label: "Deactivate", icon: <Ban className="h-4 w-4" />, onClick: (r: CategoryRow) => handleDeactivate(r.id), hidden: (r: CategoryRow) => !isCategoryActive(r) },
                        { label: "Activate", icon: <RotateCcw className="h-4 w-4" />, onClick: (r: CategoryRow) => setActive(r.id, true), hidden: (r: CategoryRow) => isCategoryActive(r) },
                      ]
                    : []),
                ]}
              />
          </div>
      ) : (
          /* --- GRID VIEW --- */
          <div className="flex flex-col gap-4">
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                  {categories.map((r) => (
                      <div key={r.id} className={cn("bg-white p-5 rounded-xl border border-gray-200 shadow-sm flex flex-col gap-4 relative hover:shadow-md transition-shadow", !isCategoryActive(r) && "opacity-70")}>
                          <div className="flex justify-between items-start gap-2">
                              <div className="flex-1 min-w-0">
                                  <div className="font-bold text-gray-900 line-clamp-1 text-lg" title={r.categoryName}>
                                      {r.categoryName}
                                  </div>
                                  {r.parentId != null && <div className="text-xs text-gray-500">under {parentName(r) ?? "—"}</div>}
                                  <div className="flex items-center gap-2 mt-2">
                                      {codeBadge(r)}
                                      {statusBadge(r)}
                                  </div>
                                  <div className="text-xs text-gray-500 mt-2">
                                      {format(new Date(r.createDate), "dd-MMM-yyyy hh:mm a")}
                                  </div>
                              </div>

                              {/* Actions */}
                              <div className="flex gap-1 shrink-0">
                                  {hasUpdate && (
                                      <Button variant="ghost" size="sm" className="h-8 w-8 p-0" onClick={() => handleEdit(r)} title="Edit Category">
                                          <Edit className="h-4 w-4 text-gray-500 hover:text-gray-900" />
                                      </Button>
                                  )}
                                  {hasDelete && (isCategoryActive(r) ? (
                                      <Button variant="ghost" size="sm" className="h-8 w-8 p-0" onClick={() => handleDeactivate(r.id)} title="Deactivate Category">
                                          <Ban className="h-4 w-4 text-red-500 hover:text-red-700" />
                                      </Button>
                                  ) : (
                                      <Button variant="ghost" size="sm" className="h-8 w-8 p-0" onClick={() => setActive(r.id, true)} title="Activate Category">
                                          <RotateCcw className="h-4 w-4 text-emerald-600 hover:text-emerald-800" />
                                      </Button>
                                  ))}
                              </div>
                          </div>

                          <div className="text-sm text-gray-600 border-t border-gray-100 pt-3 line-clamp-3" title={r.description}>
                              {r.description || <span className="italic text-gray-400">No description provided.</span>}
                          </div>
                      </div>
                  ))}
              </div>

              {/* Grid Pagination Footer */}
              {totalPages > 0 && (
                  <div className="flex flex-col sm:flex-row justify-between items-center bg-white p-4 rounded-lg border border-gray-200 gap-4 mt-2 shadow-sm">
                      <div className="text-sm text-gray-500 font-medium">
                          Showing {(page - 1) * pageSize + 1} to {Math.min(page * pageSize, totalCount)} of {totalCount} entries
                      </div>
                      <div className="flex items-center gap-4">
                          <div className="flex items-center gap-2">
                              <span className="text-sm text-gray-500">Rows per page:</span>
                              <select
                                  className="border border-gray-300 rounded-md px-2 py-1 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                                  value={pageSize}
                                  onChange={(e) => {
                                      setPageSize(Number(e.target.value));
                                      setPage(1);
                                  }}
                              >
                                  {[10, 20, 30, 40, 50].map(sz => <option key={sz} value={sz}>{sz}</option>)}
                              </select>
                          </div>
                          <div className="flex gap-1">
                              <Button variant="outline" size="sm" disabled={page === 1} onClick={() => setPage(page - 1)}>Prev</Button>
                              <div className="px-3 py-1 text-sm font-medium border border-transparent flex items-center justify-center">
                                  {page} / {totalPages}
                              </div>
                              <Button variant="outline" size="sm" disabled={page === totalPages} onClick={() => setPage(page + 1)}>Next</Button>
                          </div>
                      </div>
                  </div>
              )}
          </div>
      )}
    </div>
  );
};
