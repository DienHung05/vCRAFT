'use client';

import type { RetailOrderDto, RetailParcelDto } from '@vcraft/contracts';
import { Badge } from '@vcraft/ui';
import { useTranslations } from 'next-intl';

const ORDER_TONE = {
  AWAITING_PAYMENT: 'clay',
  PLACED: 'celadon',
  CANCELLED: 'outline',
  EXPIRED: 'outline',
} as const;
const PARCEL_TONE = {
  NEW: 'clay',
  PREPARING: 'glaze',
  SHIPPED: 'glaze',
  DELIVERED: 'celadon',
  CANCELLED: 'outline',
} as const;

export function OrderStatusBadge({ status }: { status: RetailOrderDto['status'] }) {
  const t = useTranslations('retail.status');
  return <Badge tone={ORDER_TONE[status]}>{t(status)}</Badge>;
}

export function ParcelStatusBadge({ status }: { status: RetailParcelDto['status'] }) {
  const t = useTranslations('retail.parcel');
  return <Badge tone={PARCEL_TONE[status]}>{t(status)}</Badge>;
}

export const piecesOf = (parcels: readonly Pick<RetailParcelDto, 'items'>[]) =>
  parcels.flatMap((parcel) => parcel.items).reduce((sum, item) => sum + item.quantity, 0);
