import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { ApiError } from '@vcraft/api-client';
import { PRIVACY_POLICY_VERSION } from '@vcraft/domain';
import { useSyncExternalStore } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cartStore } from '@/features/cart/cart-store';
import { CheckoutPage } from '@/features/checkout/checkout-page';
import { savedOrders } from '@/features/retail/saved-orders';
import { renderVi } from './render';
import { CODE, card, id, OPTIONS, retailClientStub, stubProducts } from './retail-fixtures';

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock('@/i18n/navigation', () => ({
  useRouter: () => router,
  Link: ({ children }: { children: React.ReactNode }) => <a href="/x">{children}</a>,
}));
// Next keeps `useSearchParams` in step with `history.pushState`; so does this.
vi.mock('next/navigation', () => ({
  useSearchParams: () =>
    new URLSearchParams(
      useSyncExternalStore(
        (listener) => {
          const { pushState } = window.history;
          window.history.pushState = (...args) => {
            pushState.apply(window.history, args);
            listener();
          };
          window.addEventListener('popstate', listener);
          return () => {
            window.history.pushState = pushState;
            window.removeEventListener('popstate', listener);
          };
        },
        () => window.location.search,
      ),
    ),
}));
vi.mock('@/features/auth/use-account', () => ({ useAccount: () => ({ status: 'guest' }) }));
vi.mock('@/lib/address/use-address-suggestions', () => ({
  loadUnits: async () => [['01', 'Thành phố Hà Nội', ['Phường Giảng Võ', 'Xã Bát Tràng']]],
}));

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  window.history.replaceState(null, '', '/vi/dat-hang');
  window.scrollTo = vi.fn();
  cartStore.reset();
  cartStore.add(id(1), 2, 5);
  stubProducts(card(1));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const type = (label: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const press = async (name: string) => {
  await act(async () => void fireEvent.click(screen.getByRole('button', { name })));
};

async function fillContact() {
  await screen.findByLabelText('Họ và tên người nhận');
  await screen.findByRole('option', { name: 'Thành phố Hà Nội' });
  type('Họ và tên người nhận', 'Nguyễn Thị Mai');
  type('Số điện thoại', '0912 345 678');
  type('Tỉnh, thành phố', 'Thành phố Hà Nội');
  await screen.findByRole('option', { name: 'Xã Bát Tràng' });
  type('Phường, xã', 'Xã Bát Tràng');
  type('Địa chỉ cụ thể', 'Số 12, ngõ 5');
  await press('Chọn cách thanh toán');
}

describe('CheckoutPage', () => {
  it('names what is missing before leaving the first step', async () => {
    renderVi(<CheckoutPage client={retailClientStub()} />);
    await screen.findByLabelText('Họ và tên người nhận');
    await press('Chọn cách thanh toán');
    expect(await screen.findByText('Nhập họ tên người nhận.')).toBeTruthy();
    expect(screen.getByText(/Nhập số điện thoại Việt Nam/)).toBeTruthy();
    expect(window.location.search).toBe('');
  });

  it('walks contact, method and confirm, places the order and opens the receipt', async () => {
    const client = retailClientStub();
    renderVi(<CheckoutPage client={client} />);
    await fillContact();
    await screen.findByRole('heading', { name: 'Phương thức thanh toán' });
    // Too small an order for this gateway.
    const vnpay = await screen.findByRole('radio', { name: /VNPay/ });
    expect((vnpay as HTMLInputElement).disabled).toBe(true);
    await press('Xem lại và xác nhận');
    await screen.findByRole('heading', { name: 'Xác nhận thanh toán' });

    // No consent, no order.
    await press('Xác nhận đặt hàng');
    expect(client.create).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('checkbox'));
    await press('Xác nhận đặt hàng');
    await waitFor(() => expect(router.replace).toHaveBeenCalled());
    expect(client.create).toHaveBeenCalledWith(
      expect.objectContaining({
        lines: [{ productId: id(1), quantity: 2, unitPriceVnd: 100_000 }],
        method: 'COD',
        locale: 'vi',
        consentPolicyVersion: PRIVACY_POLICY_VERSION,
        accessKey: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/),
        contact: expect.objectContaining({ name: 'Nguyễn Thị Mai', ward: 'Xã Bát Tràng' }),
      }),
    );
    expect(savedOrders()[0]?.code).toBe(CODE);
    expect(cartStore.getSnapshot().lines).toEqual([]);
  });

  it('offers the online methods without rehearsal labels in demo mode', async () => {
    const options = vi.fn(async () => ({ ...OPTIONS, demo: true }));
    renderVi(<CheckoutPage client={retailClientStub({ options })} />);
    await fillContact();
    expect(await screen.findByRole('radio', { name: /VietQR/ })).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/diễn tập/i);
  });

  it('sends the same secret again after a failure, so an order is never placed twice', async () => {
    const create = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('offline'))
      .mockRejectedValueOnce(new ApiError('RETAIL_OUT_OF_STOCK', 409));
    renderVi(<CheckoutPage client={retailClientStub({ create })} />);
    await fillContact();
    await screen.findByRole('radio', { name: /COD/ });
    await press('Xem lại và xác nhận');
    fireEvent.click(await screen.findByRole('checkbox'));
    await press('Xác nhận đặt hàng');
    expect(await screen.findByText(/đơn sẽ không bị đặt hai lần/)).toBeTruthy();
    await press('Xác nhận đặt hàng');
    expect(await screen.findByText(/Có món vừa hết/)).toBeTruthy();
    expect(create.mock.calls[0]?.[0].accessKey).toBe(create.mock.calls[1]?.[0].accessKey);
    expect(router.replace).not.toHaveBeenCalled();
  });

  it('buys one product directly without touching the cart', async () => {
    stubProducts(card(1), card(2));
    const client = retailClientStub();
    renderVi(<CheckoutPage single={{ productId: id(2), quantity: 1 }} client={client} />);
    await fillContact();
    await screen.findByRole('radio', { name: /COD/ });
    await press('Xem lại và xác nhận');
    fireEvent.click(await screen.findByRole('checkbox'));
    await press('Xác nhận đặt hàng');
    await waitFor(() => expect(router.replace).toHaveBeenCalled());
    expect(cartStore.getSnapshot().lines).toEqual([{ productId: id(1), quantity: 2 }]);
  });
});
