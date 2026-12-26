import { describe, expect, it } from 'vitest';
import { buildRetailReceipt, type RetailReceipt } from '../src/processors/mail/send-retail-receipt';

const receipt: RetailReceipt = {
  code: 'VCM23456789A',
  locale: 'vi',
  contactName: 'Trần Thị Bình',
  address: 'Số 5, Xã Bát Tràng, Thành phố Hà Nội',
  method: 'COD',
  paid: false,
  demo: false,
  totalVnd: 360_000,
  items: [{ name: 'Bát men rạn', household: 'Gốm Hà', quantity: 3, unitPriceVnd: 120_000 }],
};

describe('retail receipt mail', () => {
  it('lists the pieces, the total and the page that opens with the phone number', () => {
    const { subject, text } = buildRetailReceipt(receipt, 'https://vcraft.click/');
    expect(subject).toBe('[vCraft] Biên nhận đơn mua VCM23456789A');
    expect(text).toContain('Bát men rạn (Gốm Hà): 3 × 120.000 ₫ = 360.000 ₫');
    expect(text).toContain('Thanh toán khi nhận hàng');
    expect(text).toContain('https://vcraft.click/vi/don-hang/VCM23456789A');
    expect(text).not.toContain('?k=');
    expect(text).not.toContain('đã thanh toán');
  });

  it('never presents a demo payment as proof of payment', () => {
    const { text } = buildRetailReceipt(
      { ...receipt, locale: 'en', method: 'MOMO', paid: true, demo: true },
      'https://vcraft.click',
    );
    expect(text).toContain('MoMo wallet (paid)');
    expect(text).toContain('This receipt is not a proof of payment');
    expect(text).toContain('https://vcraft.click/en/orders/VCM23456789A');
  });
});
