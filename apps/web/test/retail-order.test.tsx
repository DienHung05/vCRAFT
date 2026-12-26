import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { ApiError } from '@vcraft/api-client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OrderPage } from '@/features/retail/order-page';
import { markFresh, savedOrders, saveOrder } from '@/features/retail/saved-orders';
import { clearSignedInBrowserData } from '@/lib/auth/signed-out-cleanup';
import { confirmDialog } from './confirm';
import { renderVi } from './render';
import { CODE, NOW, retailClientStub, retailOrder } from './retail-fixtures';

vi.mock('@/i18n/navigation', () => ({
  Link: ({ children }: { children: React.ReactNode }) => <a href="/x">{children}</a>,
}));

const SECRET = 's'.repeat(43);
const locked = () => new ApiError('NOT_FOUND', 404);

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  window.history.replaceState(null, '', `/vi/don-hang/${CODE}`);
  window.scrollTo = vi.fn();
});
afterEach(() => vi.useRealTimers());

describe('OrderPage', () => {
  it('thanks the buyer once, with the receipt and the cash to pay', async () => {
    saveOrder({ code: CODE, key: SECRET });
    markFresh(CODE);
    const client = retailClientStub();
    renderVi(<OrderPage code={CODE} client={client} />);
    expect(
      await screen.findByRole('heading', { name: 'Cảm ơn bạn, đơn đã được đặt' }),
    ).toBeTruthy();
    expect(client.get).toHaveBeenCalledWith(CODE, SECRET);
    expect(screen.getByRole('article', { name: 'Biên nhận' }).textContent).toContain('200.000');
    expect(screen.getByRole('button', { name: 'In hoặc lưu PDF' })).toBeTruthy();
  });

  it('keeps demo wording off the receipt but says it proves no payment', async () => {
    saveOrder({ code: CODE, key: SECRET });
    markFresh(CODE);
    const get = vi.fn(async () => retailOrder({ method: 'SEPAY_TRANSFER', demo: true }));
    renderVi(<OrderPage code={CODE} client={retailClientStub({ get })} />);
    const receipt = await screen.findByRole('article', { name: 'Biên nhận' });
    expect(receipt.textContent).toContain('không phải chứng từ thanh toán');
    expect(document.body.textContent).not.toMatch(/diễn tập/i);
  });

  it('takes the secret of a private link out of the address bar', async () => {
    window.history.replaceState(null, '', `/vi/don-hang/${CODE}#k=${SECRET}`);
    const client = retailClientStub();
    renderVi(<OrderPage code={CODE} client={client} />);
    await screen.findByRole('article', { name: 'Biên nhận' });
    expect(client.get).toHaveBeenCalledWith(CODE, SECRET);
    expect(window.location.hash).toBe('');
    expect(savedOrders()).toEqual([{ code: CODE, key: SECRET }]);
    // Signing out on a shared computer forgets it.
    clearSignedInBrowserData();
    expect(savedOrders()).toEqual([]);
  });

  it('asks a stranger for the phone number, and opens with the right one', async () => {
    const get = vi
      .fn()
      .mockRejectedValueOnce(locked())
      .mockRejectedValueOnce(locked())
      .mockResolvedValue(retailOrder());
    renderVi(<OrderPage code={CODE} client={retailClientStub({ get })} />);
    const phone = await screen.findByLabelText('Số điện thoại đã đặt');
    const open = () => fireEvent.click(screen.getByRole('button', { name: 'Mở biên nhận' }));
    fireEvent.change(phone, { target: { value: '0912345670' } });
    open();
    expect(await screen.findByText(/không khớp/)).toBeTruthy();
    fireEvent.change(phone, { target: { value: '+84 912 345 678' } });
    open();
    expect(await screen.findByRole('article', { name: 'Biên nhận' })).toBeTruthy();
    expect(get).toHaveBeenLastCalledWith(CODE, '0912345678');
    // A phone number is never turned into a shareable link.
    expect(screen.queryByRole('button', { name: 'Sao chép liên kết riêng' })).toBeNull();
  });

  it('waits for an online payment, then becomes the receipt by itself', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const awaiting = retailOrder({
      status: 'AWAITING_PAYMENT',
      method: 'SEPAY_TRANSFER',
      placedAt: null,
      expiresAt: new Date(Date.now() + 1_800_000).toISOString(),
      payment: {
        method: 'SEPAY_TRANSFER',
        status: 'PENDING',
        amountVnd: 200_000,
        referenceCode: 'VCPAB3DEF7K9M',
        expiresAt: new Date(Date.now() + 1_800_000).toISOString(),
        paidAt: null,
        checkout: {
          type: 'BANK_TRANSFER',
          bankName: 'MB Bank',
          accountNumber: '0123456789',
          accountName: 'BAN QUAN LY',
          transferContent: 'VCPAB3DEF7K9M',
          qrImageUrl: 'https://qr.sepay.vn/img?acc=0123456789',
          qrPayload: null,
        },
        refundDueVnd: 0,
        refundedVnd: 0,
      },
    });
    const get = vi.fn().mockResolvedValue(awaiting);
    saveOrder({ code: CODE, key: SECRET });
    markFresh(CODE);
    renderVi(<OrderPage code={CODE} client={retailClientStub({ get })} />);
    expect(await screen.findByRole('heading', { name: 'Thanh toán để hoàn tất đơn' })).toBeTruthy();
    // Nothing has been paid, so nothing is called a receipt yet.
    expect(screen.getByRole('article', { name: 'Thông tin đơn' })).toBeTruthy();
    expect(screen.getByText('0123456789')).toBeTruthy();
    get.mockResolvedValue(retailOrder({ method: 'SEPAY_TRANSFER', placedAt: NOW }));
    await act(async () => void (await vi.advanceTimersByTimeAsync(3_500)));
    expect(screen.getByRole('article', { name: 'Biên nhận' })).toBeTruthy();
  });

  it('cancels after asking', async () => {
    const client = retailClientStub();
    renderVi(<OrderPage code={CODE} client={client} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Hủy đơn' }));
    expect(client.cancel).not.toHaveBeenCalled();
    confirmDialog('Hủy đơn');
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Đơn đã hủy' })).toBeTruthy());
  });
});
