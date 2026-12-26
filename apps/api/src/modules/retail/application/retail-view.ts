import type { EntityManager } from '@mikro-orm/core';
import type {
  HouseholdParcelDto,
  RetailOrderDto,
  RetailOrderItemDto,
  RetailParcelDto,
} from '@vcraft/contracts';
import { type RetailOrder, RetailOrderItem, RetailParcel, RetailPayment } from '@vcraft/database';
import { buyerCanCancel } from '@vcraft/domain';
import { productCover, productMediaIds } from '../../households/households.mapper';
import type { MediaService } from '../../media/application/media.service';

const iso = (date: Date | null | undefined) => date?.toISOString() ?? null;

/** Items with their pictures, grouped by parcel id. */
async function itemsOf(
  em: EntityManager,
  media: MediaService,
  parcels: readonly RetailParcel[],
): Promise<Map<string, RetailOrderItemDto[]>> {
  const items = parcels.length
    ? await em.find(
        RetailOrderItem,
        { parcel: { $in: [...parcels] } },
        { populate: ['product'], orderBy: { createdAt: 'asc', id: 'asc' } },
      )
    : [];
  const products = [...new Map(items.map((item) => [item.product.id, item.product])).values()];
  const [images, covers] = await Promise.all([
    media.publicMedia(productMediaIds(products)),
    media.productCoverImages(products),
  ]);
  const grouped = new Map<string, RetailOrderItemDto[]>();
  for (const item of items) {
    const cover = productCover(item.product, images, covers.get(item.product.id) ?? []);
    const list = grouped.get(item.parcel.id) ?? [];
    list.push({
      id: item.id,
      productId: item.product.id,
      name: item.name,
      nameEn: item.nameEn ?? null,
      slug: item.product.slug,
      traceCode: item.product.traceCode,
      coverUrl: cover.url,
      coverVariants: cover.variants,
      unitPriceVnd: item.unitPriceVnd,
      quantity: item.quantity,
    });
    grouped.set(item.parcel.id, list);
  }
  return grouped;
}

function parcelFields(
  parcel: RetailParcel,
  items: RetailOrderItemDto[],
): Omit<RetailParcelDto, 'household'> {
  return {
    id: parcel.id,
    version: parcel.version,
    status: parcel.status,
    subtotalVnd: parcel.subtotalVnd,
    shippingNote: parcel.shippingNote ?? null,
    acceptedAt: iso(parcel.acceptedAt),
    shippedAt: iso(parcel.shippedAt),
    deliveredAt: iso(parcel.deliveredAt),
    cancelledAt: iso(parcel.cancelledAt),
    cancelReason: parcel.cancelReason ?? null,
    items,
  };
}

const contactOf = (order: RetailOrder): RetailOrderDto['contact'] => ({
  name: order.contactName,
  phone: order.contactPhone,
  email: order.contactEmail ?? null,
  addressLine: order.addressLine,
  ward: order.ward,
  province: order.province,
  note: order.note ?? null,
});

/** The receipts of the given orders, in the given order. */
export async function toRetailOrderDtos(
  em: EntityManager,
  media: MediaService,
  orders: readonly RetailOrder[],
): Promise<RetailOrderDto[]> {
  if (orders.length === 0) return [];
  const parcels = await em.find(
    RetailParcel,
    { order: { $in: [...orders] } },
    { populate: ['household'], orderBy: { createdAt: 'asc', id: 'asc' } },
  );
  const payments = await em.find(
    RetailPayment,
    { order: { $in: [...orders] } },
    { orderBy: { createdAt: 'desc', id: 'desc' } },
  );
  const items = await itemsOf(em, media, parcels);
  return orders.map((order) => {
    const own = parcels.filter((parcel) => parcel.order.id === order.id);
    const attempts = payments.filter((payment) => payment.order.id === order.id);
    // The settled payment tells the story; without one, the latest attempt does.
    const payment =
      order.method === 'COD'
        ? undefined
        : (attempts.find((p) => p.status === 'PAID' || p.status === 'REFUNDED') ?? attempts[0]);
    return {
      code: order.code,
      status: order.status,
      method: order.method,
      totalVnd: order.totalVnd,
      contact: contactOf(order),
      parcels: own.map((parcel) => ({
        ...parcelFields(parcel, items.get(parcel.id) ?? []),
        household: { name: parcel.household.name, slug: parcel.household.slug },
      })),
      payment: payment
        ? {
            method: payment.method,
            status: payment.status,
            amountVnd: payment.amountVnd,
            referenceCode: payment.referenceCode,
            expiresAt: payment.expiresAt.toISOString(),
            paidAt: iso(payment.paidAt),
            checkout: payment.status === 'PENDING' ? (payment.checkout ?? null) : null,
            refundDueVnd: payment.refundDueVnd,
            refundedVnd: payment.refundedVnd,
          }
        : null,
      canCancel: buyerCanCancel(
        order.status,
        own.map((parcel) => parcel.status),
      ),
      demo: payment?.rawLastEvent?.demo === true || payment?.checkout?.type === 'DEMO',
      createdAt: order.createdAt.toISOString(),
      placedAt: iso(order.placedAt),
      expiresAt: iso(order.expiresAt),
      cancelledAt: iso(order.cancelledAt),
      cancelReason: order.cancelReason ?? null,
    };
  });
}

/** Parcels as their household sees them; `order` must be populated. */
export async function toHouseholdParcelDtos(
  em: EntityManager,
  media: MediaService,
  parcels: readonly RetailParcel[],
): Promise<HouseholdParcelDto[]> {
  const items = await itemsOf(em, media, parcels);
  return parcels.map((parcel) => ({
    ...parcelFields(parcel, items.get(parcel.id) ?? []),
    orderCode: parcel.order.code,
    placedAt: iso(parcel.order.placedAt),
    method: parcel.order.method,
    // An online order only reaches its households once it is paid.
    paid: parcel.order.method !== 'COD',
    contact: parcel.status === 'CANCELLED' ? null : contactOf(parcel.order),
  }));
}
