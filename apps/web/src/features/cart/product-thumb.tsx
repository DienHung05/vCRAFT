'use client';

import type { ProductCardDto, RetailOrderItemDto } from '@vcraft/contracts';
import { cn } from '@vcraft/ui';
import { ImageSlot } from '@/components/image-slot';
import { photoFromUrl, slotPhoto, tintOf } from '@/features/catalog/view-models';

/** Small square photo of a product, next to its name (so the picture itself stays silent). */
export function ProductThumb({
  product,
  className,
}: {
  product: Pick<ProductCardDto | RetailOrderItemDto, 'coverUrl' | 'coverVariants' | 'traceCode'>;
  className?: string;
}) {
  return (
    <ImageSlot
      alt=""
      tint={tintOf(product.traceCode)}
      ratio="1/1"
      sizes="96px"
      {...slotPhoto(photoFromUrl(product.coverUrl, '', product.coverVariants))}
      className={cn('shrink-0 rounded-input', className)}
    />
  );
}
