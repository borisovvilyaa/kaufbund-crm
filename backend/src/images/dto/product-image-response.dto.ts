export type ImageVariantUrls = {
  webp: string;
  jpeg: string;
};

export type ProductImageUrls = {
  thumb: ImageVariantUrls;
  medium: ImageVariantUrls;
  large: ImageVariantUrls;
};

export interface ProductImageResponse {
  id: string;
  productId: string;
  storageKey: string;
  sortOrder: number;
  isMain: boolean;
  alt: string | null;
  width: number;
  height: number;
  sizeBytes: number;
  hash: string;
  createdAt: Date;
  urls: ProductImageUrls;
}

export type UploadImageStatus = 'created' | 'duplicate' | 'failed';

export interface UploadImageResult {
  status: UploadImageStatus;
  filename: string;
  image?: ProductImageResponse;
  error?: string;
}
