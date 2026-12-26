import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BuyButtons } from '@/features/cart/buy-buttons';
import { CartLink } from '@/features/cart/cart-link';
import { CartPage } from '@/features/cart/cart-page';
import { CART_STORAGE_KEY, cartStore } from '@/features/cart/cart-store';
import { renderVi } from './render';
import { card, id, stubProducts } from './retail-fixtures';

const push = vi.hoisted(() => vi.fn());
const notify = vi.hoisted(() => ({ success: vi.fn(), info: vi.fn(), error: vi.fn() }));
vi.mock('@/lib/notify', () => ({ notify }));
vi.mock('@/i18n/navigation', () => ({
  useRouter: () => ({ push }),
  Link: ({ href, children, ...rest }: Record<string, unknown> & { children: React.ReactNode }) => (
    <a href={typeof href === 'string' ? href : JSON.stringify(href)} {...rest}>
      {children}
    </a>
  ),
}));

const stored = () => JSON.parse(window.localStorage.getItem(CART_STORAGE_KEY) ?? '[]');

beforeEach(() => {
  window.localStorage.clear();
  cartStore.reset();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('cartStore', () => {
  it('adds up pieces of one product and never past what is in stock', () => {
    expect(cartStore.add(id(1), 2, 3)).toBe('added');
    expect(cartStore.add(id(1), 2, 3)).toBe('added');
    expect(stored()).toEqual([{ productId: id(1), quantity: 3 }]);
    expect(cartStore.add(id(1), 1, 3)).toBe('full');
  });

  it('drops anything in storage that is not a cart line', () => {
    window.localStorage.setItem(
      CART_STORAGE_KEY,
      JSON.stringify([
        null,
        { productId: 5 },
        { productId: id(1), quantity: 0.5 },
        { productId: id(2), quantity: 1 },
      ]),
    );
    cartStore.ensure();
    expect(cartStore.getSnapshot().lines).toEqual([{ productId: id(2), quantity: 1 }]);
    window.localStorage.setItem(CART_STORAGE_KEY, '{oops');
    cartStore.reset();
    cartStore.ensure();
    expect(cartStore.getSnapshot().lines).toEqual([]);
  });

  it('says so when the browser refuses to keep the cart', () => {
    const blocked = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(cartStore.add(id(1), 1, 3)).toBe('failed');
    blocked.mockRestore();
  });

  it('puts a removed line back in its place', () => {
    for (const n of [1, 2, 3]) cartStore.add(id(n), 1, 5);
    cartStore.remove([id(2)]);
    cartStore.restore({ productId: id(2), quantity: 1 }, 1);
    expect(stored().map((l: { productId: string }) => l.productId)).toEqual([id(1), id(2), id(3)]);
  });
});

describe('CartLink', () => {
  it('counts the pieces, also when another tab changes the cart', () => {
    renderVi(<CartLink />);
    expect(screen.getByRole('link', { name: 'Giỏ hàng' })).toBeTruthy();
    act(() => void cartStore.add(id(1), 2, 5));
    expect(screen.getByRole('link', { name: 'Giỏ hàng, 2 món' })).toBeTruthy();
    window.localStorage.setItem(
      CART_STORAGE_KEY,
      JSON.stringify([{ productId: id(1), quantity: 4 }]),
    );
    act(() => void window.dispatchEvent(new StorageEvent('storage', { key: CART_STORAGE_KEY })));
    expect(screen.getByRole('link', { name: 'Giỏ hàng, 4 món' })).toBeTruthy();
  });
});

describe('BuyButtons', () => {
  it('buys the chosen quantity directly and leaves the cart alone', () => {
    renderVi(<BuyButtons productId={id(1)} name="Bát" stock={5} />);
    fireEvent.click(screen.getByRole('button', { name: 'Thêm một: Bát' }));
    expect(
      JSON.parse(screen.getByRole('link', { name: 'Mua' }).getAttribute('href') ?? ''),
    ).toEqual({ pathname: '/dat-hang', query: { product: id(1), quantity: 2 } });
    expect(stored()).toEqual([]);
  });

  it('adds to the cart and offers the way there', () => {
    renderVi(<BuyButtons productId={id(1)} name="Bát" stock={1} />);
    // The last piece needs no quantity.
    expect(screen.queryByRole('button', { name: /Thêm một/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Thêm vào giỏ hàng' }));
    expect(stored()).toEqual([{ productId: id(1), quantity: 1 }]);
    const [message, action] = notify.success.mock.calls[0] ?? [];
    expect(message).toBe('Đã thêm vào giỏ hàng');
    action.onClick();
    expect(push).toHaveBeenCalledWith('/gio-hang');
    fireEvent.click(screen.getByRole('button', { name: 'Thêm vào giỏ hàng' }));
    expect(notify.info).toHaveBeenCalled();
  });
});

describe('CartPage', () => {
  it('invites to browse when empty', async () => {
    renderVi(<CartPage />);
    expect(await screen.findByText('Giỏ hàng đang trống')).toBeTruthy();
  });

  it('groups by household, totals at current prices and leaves out what is sold', async () => {
    stubProducts(
      card(1),
      card(2, { household: { name: 'Gốm Bích Hợp', slug: 'gom-bich-hop' } }),
      card(3, { status: 'SOLD', stock: 0 }),
    );
    cartStore.add(id(1), 2, 5);
    cartStore.add(id(2), 1, 5);
    cartStore.add(id(3), 1, 5);
    renderVi(<CartPage />);
    const first = await screen.findByRole('region', { name: 'Gốm Kim Liên' });
    expect(within(first).getByText('Bát số 1')).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Gốm Bích Hợp' })).toBeTruthy();
    expect(screen.queryByText('Bát số 3')).toBeNull();
    expect(screen.getByText('1 món không còn bán và không tính vào đơn.')).toBeTruthy();
    expect(document.body.textContent).toContain('400.000');
    fireEvent.click(screen.getByRole('button', { name: 'Bỏ các món này' }));
    expect(stored()).toHaveLength(2);
  });

  it('removes a line and undoes it', async () => {
    stubProducts(card(1), card(2));
    cartStore.add(id(1), 1, 5);
    cartStore.add(id(2), 1, 5);
    renderVi(<CartPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Bỏ Bát số 1 khỏi giỏ' }));
    expect(stored()).toHaveLength(1);
    act(() => notify.info.mock.calls[0]?.[1].onClick());
    await waitFor(() => expect(screen.getByText('Bát số 1')).toBeTruthy());
    expect(stored()[0].productId).toBe(id(1));
  });
});
