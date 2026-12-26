import type { MikroORM } from '@mikro-orm/core';
import { RetailOrder, RetailOrderItem, RetailPayment } from '@vcraft/database';
import type { RetailPaymentMethod } from '@vcraft/domain';
import type { HouseholdMailClaim } from './send-household-mail';
import type { MailTransport } from './send-notice-mail';

export interface RetailReceipt {
  code: string;
  locale: 'vi' | 'en';
  contactName: string;
  address: string;
  method: RetailPaymentMethod;
  paid: boolean;
  /** The payment was a rehearsal (ADR-0025): the mail must not read as proof of payment. */
  demo: boolean;
  totalVnd: number;
  items: ReadonlyArray<{
    name: string;
    household: string;
    quantity: number;
    unitPriceVnd: number;
  }>;
}

const METHOD: Record<'vi' | 'en', Record<RetailPaymentMethod, string>> = {
  vi: {
    COD: 'Thanh toán khi nhận hàng',
    SEPAY_TRANSFER: 'Chuyển khoản ngân hàng',
    VNPAY: 'VNPay',
    MOMO: 'Ví MoMo',
  },
  en: {
    COD: 'Cash on delivery',
    SEPAY_TRANSFER: 'Bank transfer',
    VNPAY: 'VNPay',
    MOMO: 'MoMo wallet',
  },
};

/** Plain-text receipt. The link opens the order page, which asks for the phone number: no secret is mailed. */
export function buildRetailReceipt(receipt: RetailReceipt, appUrl: string) {
  const vi = receipt.locale === 'vi';
  const money = (amount: number) =>
    `${new Intl.NumberFormat(vi ? 'vi-VN' : 'en-US').format(amount)} ${vi ? '₫' : 'VND'}`;
  const base = appUrl.replace(/\/+$/, '');
  const link = vi ? `${base}/vi/don-hang/${receipt.code}` : `${base}/en/orders/${receipt.code}`;
  const lines = receipt.items.map(
    (item) =>
      `- ${item.name} (${item.household}): ${item.quantity} × ${money(item.unitPriceVnd)} = ${money(item.quantity * item.unitPriceVnd)}`,
  );
  const method = METHOD[receipt.locale][receipt.method];
  const text = vi
    ? [
        `Xin chào ${receipt.contactName},`,
        '',
        `vCraft đã ghi nhận đơn mua ${receipt.code} của bạn.`,
        '',
        ...lines,
        '',
        `Tổng tiền hàng: ${money(receipt.totalVnd)}`,
        `Thanh toán: ${method}${receipt.paid ? ' (đã thanh toán)' : ''}`,
        ...(receipt.demo ? ['Đây là thanh toán diễn tập, không có tiền thật được chuyển.'] : []),
        `Giao đến: ${receipt.address}`,
        '',
        'Phí giao hàng chưa gồm trong tổng tiền; hộ làm gốm sẽ gọi để thống nhất trước khi gửi.',
        `Xem đơn (nhập số điện thoại đã đặt để mở): ${link}`,
        '',
        'vCraft',
      ]
    : [
        `Hello ${receipt.contactName},`,
        '',
        `vCraft has received your order ${receipt.code}.`,
        '',
        ...lines,
        '',
        `Total for the pieces: ${money(receipt.totalVnd)}`,
        `Payment: ${method}${receipt.paid ? ' (paid)' : ''}`,
        ...(receipt.demo ? ['This was a rehearsal payment; no real money moved.'] : []),
        `Deliver to: ${receipt.address}`,
        '',
        'Shipping is not included; the household will call you to agree on it before sending.',
        `See the order (it opens with the phone number you gave): ${link}`,
        '',
        'vCraft',
      ];
  return {
    subject: vi
      ? `[vCraft] Biên nhận đơn mua ${receipt.code}`
      : `[vCraft] Receipt for order ${receipt.code}`,
    text: text.join('\n'),
  };
}

/** Job `retail-receipt`: mails the receipt once to the address the buyer left, if any. */
export async function sendRetailReceipt(
  deps: {
    orm: MikroORM;
    transport: MailTransport;
    from: string;
    appUrl: string;
    claim: HouseholdMailClaim;
  },
  orderId: string,
  claimKey: string,
): Promise<boolean> {
  const em = deps.orm.em.fork();
  const order = await em.findOne(RetailOrder, orderId);
  if (!order?.contactEmail || order.status !== 'PLACED') return false;
  const items = await em.find(
    RetailOrderItem,
    { parcel: { order } },
    { populate: ['parcel', 'parcel.household'] },
  );
  const payment = await em.findOne(RetailPayment, { order, status: 'PAID' });
  const { subject, text } = buildRetailReceipt(
    {
      code: order.code,
      locale: order.locale,
      contactName: order.contactName,
      address: [order.addressLine, order.ward, order.province].join(', '),
      method: order.method,
      paid: payment !== null,
      demo: payment?.rawLastEvent?.demo === true,
      totalVnd: order.totalVnd,
      items: items.map((item) => ({
        name: order.locale === 'en' ? (item.nameEn ?? item.name) : item.name,
        household: item.parcel.household.name,
        quantity: item.quantity,
        unitPriceVnd: item.unitPriceVnd,
      })),
    },
    deps.appUrl,
  );
  if (!(await deps.claim.claim(claimKey))) return false;
  try {
    await deps.transport.sendMail({ from: deps.from, to: order.contactEmail, subject, text });
  } catch (error) {
    await deps.claim.release(claimKey);
    throw error;
  }
  // The mail is out: a failed marker must not fail the job, that would only invite a resend.
  await deps.claim.markSent(claimKey).catch(() => undefined);
  return true;
}
