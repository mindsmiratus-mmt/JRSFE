// hooks/useUploadImage.ts
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import api from '@/lib/axios';


export interface StockImageMeta {
  id: number;
  itemId: number;
  fileName: string;
  relativePath: string;
  extension: string;
  size: number;
  createdAt?: string;
  createdBy?: string;
  isPrimary?: boolean;
}


// GET /api/Image
export const useAllImages = () => {
  return useQuery<string[]>({
    queryKey: ['images'],
    queryFn: async () => {
      const { data } = await api.get<string[]>('/Image');
      return data;
    },
  });
};


// GET /api/Image/item/{itemId}
export const useItemImages = (itemId: number | null | undefined) => {
  return useQuery<StockImageMeta[]>({
    queryKey: ['itemImages', itemId],
    enabled: !!itemId,
    queryFn: async () => {
      const { data } = await api.get<StockImageMeta[]>(`/Image/item/${itemId}`);
      return data;
    },
  });
};


export interface UploadImageResponse {
  id: number;
  itemId: number;
  fileName: string;
  relativePath: string;
  extension: string;
  size: number;
  createdAt: string;
  createdBy: string;
}


export interface StockImageUploadPayload {
  itemId: number;
  file: File;
  fileNameBase?: string;
}


export interface StockImageNameFields {
  itemId: number;
  metal?: string | null;
  category?: string | null;
  itemName?: string | null;
  caratOrKT?: string | null;
  purityPercent?: string | number | null;
}


const slugify = (value: string | number | null | undefined) =>
  String(value ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');


// {metal}-{category}-{item-name}-{kt}-{item-id}, or item-{item-id} when any part is missing. The category is
// left out when the item name already starts with it as whole words: Coin + "Coin 10gm" gives coin-10gm once,
// but Ring + "Diamond Ring" keeps both. The server adds the sequence and extension, and re-validates this value.
export const buildStockImageFileNameBase = (item: StockImageNameFields) => {
  const [metal, category, itemName, kt] = [item.metal, item.category, item.itemName, item.caratOrKT || item.purityPercent].map(slugify);
  if (!metal || !category || !itemName || !kt) return `item-${item.itemId}`;

  const nameStartsWithCategory = `${itemName}-`.startsWith(`${category}-`);
  return [metal, ...(nameStartsWithCategory ? [] : [category]), itemName, kt, item.itemId].join('-');
};


// POST /api/Image/item/{itemId}
export const useUploadStockImage = () => {
  const queryClient = useQueryClient();
  return useMutation<UploadImageResponse, Error, StockImageUploadPayload>({
    mutationFn: async ({ itemId, file, fileNameBase }) => {
      const formData = new FormData();
      formData.append('file', file);
      if (fileNameBase) formData.append('fileNameBase', fileNameBase);


      const { data } = await api.post<UploadImageResponse>(
        `/Image/item/${itemId}`,
        formData,
        {
          headers: {
            'Content-Type': 'multipart/form-data',
          },
        }
      );


      return data;
    },
    onSuccess: (data, variables) => {
      // Show the saved record straight away (cover first, then newest, like the API), then reconcile with the server.
      queryClient.setQueryData<StockImageMeta[]>(['itemImages', variables.itemId], (images = []) => {
        const coverCount = images[0]?.isPrimary ? 1 : 0;
        return [...images.slice(0, coverCount), data, ...images.slice(coverCount)];
      });
      queryClient.invalidateQueries({ queryKey: ['stockEntry', variables.itemId] });
      queryClient.invalidateQueries({ queryKey: ['itemImages', variables.itemId] });
      queryClient.invalidateQueries({ queryKey: ['images'] });
    },
  });
};


// PUT /api/Image/item/{itemId}/imageId/{id}/cover -> the item's images, cover first
export const useSetStockImageCover = () => {
  const queryClient = useQueryClient();
  return useMutation<StockImageMeta[], Error, { itemId: number; id: number }>({
    mutationFn: async ({ itemId, id }) => {
      const { data } = await api.put<StockImageMeta[]>(`/Image/item/${itemId}/imageId/${id}/cover`);
      return data;
    },
    onSuccess: (images, variables) => {
      queryClient.setQueryData(['itemImages', variables.itemId], images);
    },
    onError: (_error, variables) => {
      queryClient.invalidateQueries({ queryKey: ['itemImages', variables.itemId] });
    },
  });
};


// GET /api/Image/item/{itemId}/{fileName} -> blob for direct image src
export const useItemImageBlob = (
  itemId: number | null | undefined,
  fileName: string | null | undefined
) => {
  return useQuery<Blob>({
    queryKey: ['itemImageBlob', itemId, fileName],
    enabled: !!itemId && !!fileName,
    queryFn: async () => {
      const { data } = await api.get(
        `/Image/item/${itemId}/${encodeURIComponent(fileName!)}`,
        {
          responseType: 'blob',
        }
      );
      return data;
    },
  });
};


// client-side preview for a newly selected file
export const useImagePreview = (file: File | null) => {
  return useQuery<string | null>({
    queryKey: ['imagePreview', file?.name],
    queryFn: async () => {
      if (!file) return null;
      return new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(reader.result as string);
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
    },
    enabled: !!file,
    staleTime: Infinity,
  });
};


export const getImageBlobUrl = async (
  itemId: number,
  fileName: string
): Promise<string> => {
  const { data } = await api.get(`/Image/item/${itemId}/${encodeURIComponent(fileName)}`, {
    responseType: 'blob',
  });
  return URL.createObjectURL(data);
};
