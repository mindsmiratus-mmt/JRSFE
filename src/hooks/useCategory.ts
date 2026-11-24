// hooks/useCategory.ts
import { useQuery, useMutation } from '@tanstack/react-query';
import api from '@/lib/axios';

// ========================
// Types
// ========================
export interface Category {
    id: number;
    categoryName: string;
    description: string;
    createdBy: string;
    createDate: string;
    updatedBy?: string;
    updateDate?: string;
    /** Parent category id; null = top level (two levels only). */
    parentId?: number | null;
    /** Tag Code: two characters A–Z / 0–9, set once and then locked. null = not assigned yet. */
    code?: string | null;
    /** Inactive categories stay visible for legacy stock but can't take new stock. */
    isActive?: boolean;
}

export interface CreateCategoryData {
    categoryName: string;
    description: string;
    createdBy?: string;
    /** null/0 = top level. */
    parentId?: number | null;
    /** Optional; blank = no code yet. */
    code?: string | null;
}

export interface UpdateCategoryData {
    id: any;
    categoryName: string;
    description: string;
    updatedBy?: string;
    /** Always sent by the Category page: 0 = top level, > 0 = under that parent. */
    parentId?: number;
    /** Only sent while the category has no code yet; a code is locked once saved. */
    code?: string | null;
}

export interface CategoryFilters {
    page?: number;
    pageSize?: number;
    keyword?: string;
    fromDate?: string | null;
    toDate?: string | null;
}

export interface PaginatedResponse<T> {
    data: T[];
    totalCount: number;
    page: number;
    pageSize: number;
    totalPages: number;
    hasPreviousPage: boolean;
    hasNextPage: boolean;
}

// ========================
// Category tree helpers (docs: JRS/docs/Stock/CATEGORY_TAG_NUMBER_REDESIGN.md §3.1, §3.10)
// ========================

export const isCategoryActive = (c: Category) => c.isActive !== false;

/** Ids of categories that have at least one child (active or not). */
export const getParentIds = (categories: Category[]) =>
    new Set(categories.filter((c) => c.parentId != null).map((c) => c.parentId as number));

/** "RING › Ladies Ring" for a child, the plain name for a top-level category. */
export const getCategoryPathLabel = (category: Category, categories: Category[]) => {
    if (category.parentId == null) return category.categoryName;
    const parent = categories.find((c) => c.id === category.parentId);
    return parent ? `${parent.categoryName} › ${category.categoryName}` : category.categoryName;
};

/**
 * Category options for NEW stock: active leaf categories only (a category with children can't
 * take new stock). The server already returns them in tree order. When editing, the entry's
 * current category is always kept selectable, even if it is legacy text, inactive or now a
 * parent, so an edit never forces a category change.
 */
export const getStockCategoryOptions = (categories: Category[], currentValue?: string | null) => {
    const parentIds = getParentIds(categories);
    const options = categories
        .filter((c) => isCategoryActive(c) && !parentIds.has(c.id))
        .map((c) => ({ value: c.categoryName, label: getCategoryPathLabel(c, categories) }));

    const current = currentValue?.trim();
    if (current && !options.some((o) => o.value === currentValue)) {
        options.unshift({ value: currentValue as string, label: `${currentValue} (current)` });
    }
    return options;
};

/**
 * Names a category SELECTION matches (F-4): a parent matches itself and all its children
 * (inactive children included, their legacy stock still belongs to it); a child or a name that
 * isn't in the master list matches exactly. Free-text searches don't use this (O-9).
 */
export const getCategoryFilterNames = (categories: Category[], selectedName: string): string[] => {
    const selected = categories.find((c) => c.categoryName === selectedName);
    if (!selected || selected.parentId != null) return [selectedName];
    const children = categories.filter((c) => c.parentId === selected.id).map((c) => c.categoryName);
    return [selectedName, ...children];
};

// ========================
// Hooks
// ========================

// 1. Get All Categories
export const useCategories = (filters: CategoryFilters = {}) => {
    const {
        page = 1,
        pageSize = 10,
        keyword = "",
        fromDate = null,
        toDate = null,
    } = filters;

    return useQuery<PaginatedResponse<Category>>({
        queryKey: ['categories', { page, pageSize, keyword, fromDate, toDate }],
        queryFn: async () => {
            const params = new URLSearchParams();
            params.append('page', page.toString());
            params.append('pageSize', pageSize.toString());
            if (keyword.trim()) params.append('keyword', keyword.trim());
            if (fromDate) params.append('fromDate', fromDate);
            if (toDate) params.append('toDate', toDate);

            const { data } = await api.get<PaginatedResponse<Category>>(
                `/Category?${params.toString()}`
            );
            return data;
        },
        // placeholderData: "previous",// Essential for smooth pagination
        staleTime: 1000 * 30,   // 30 seconds
    });
};

// 2. Get Single Category by ID
export const useCategory = (id: number | null) => {
    return useQuery<Category>({
        queryKey: ['category', id],
        queryFn: async () => {
            const { data } = await api.get<Category>(`/Category/${id}`);
            return data;
        },
        enabled: !!id,
    });
};

// 3. Create Category
export const useCreateCategory = () => {
    return useMutation<Category, Error, CreateCategoryData>({
        mutationFn: async (payload) => {
            const { data } = await api.post<Category>('/Category', {
                categoryName: payload.categoryName,
                description: payload.description,
                createdBy: payload.createdBy ?? 'Admin',
                parentId: payload.parentId ?? null,
                code: payload.code?.trim() ? payload.code.trim() : null,
            });
            return data;
        },
    });
};

// 4. Update Category
export const useUpdateCategory = () => {
    return useMutation<
        Category,
        Error,
        { id: number; data: UpdateCategoryData }
    >({
        mutationFn: async ({ id, data }) => {
            // Only the fields this screen edits. The server treats anything absent as "no change",
            // so MetalType, Purity, Rate and the other legacy fields are never cleared by an edit.
            const updatePayload = {
                id,
                categoryName: data.categoryName,
                description: data.description,
                ...(data.parentId !== undefined && { parentId: data.parentId }),
                ...(data.code?.trim() && { code: data.code.trim() }),
                ...(data.updatedBy && { updatedBy: data.updatedBy }),
            };
            const { data: response } = await api.put<Category>(`/Category/${id}`, updatePayload);
            return response;
        },
    });
};

// 5. Activate / deactivate (categories are never deleted, so codes are never reused)
export const useSetCategoryActive = () => {
    return useMutation<Category, Error, { id: number; active: boolean }>({
        mutationFn: async ({ id, active }) => {
            const { data } = await api.post<Category>(`/Category/${id}/${active ? 'activate' : 'deactivate'}`);
            return data;
        },
    });
};

export const useAllCategory = () => {
    return useQuery<Category[]>({
        queryKey: ['all_category'],
        queryFn: async () => {
            const { data } = await api.get<Category[]>('/Category/all');
            return data || [];
        },
    });
};
