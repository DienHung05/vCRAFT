import { fireEvent, screen, waitFor } from '@testing-library/react';
import { ApiError } from '@vcraft/api-client';
import type { AdminRetailOrderDto, HouseholdParcelDto } from '@vcraft/contracts';
import { describe, expect, it, vi } from 'vitest';
import { AdminRetail } from '@/features/admin/admin-retail';
import { StudioRetail } from '@/features/studio/studio-retail';
import { confirmDialog } from './confirm';
import { renderVi } from './render';
import { CODE, id, NOW, retailClientStub, retailOrder } from './retail-fixtures';

vi.mock('@/i18n/navigation', () => ({
  Link: ({ children }: { children: React.ReactNode }) => <a href="/x">{children}</a>,
}));

const parcel = (over: Partial<HouseholdParcelDto> = {}): HouseholdParcelDto => {
  const { contact, parcels } = retailOrder();
  const { household: _household, ...first } = parcels[0] as (typeof parcels)[number];
  return { ...first, orderCode: CODE, placedAt: NOW, method: 'COD', paid: false, contact, ...over };
};
const page = <T,>(...data: T[]) => ({ data, nextCursor: null });

describe('StudioRetail', () => {
  it('shows whom to call, what to collect, and accepts a new parcel', async () => {
    const client = retailClientStub({
      householdParcels: vi.fn(async () => page(parcel())),
      advanceParcel: vi.fn(async () => parcel({ status: 'PREPARING', version: 2 })),
    });
    renderVi(<StudioRetail client={client} />);
    const call = await screen.findByRole('link', { name: 'Gọi 0912345678' });
    expect(call.getAttribute('href')).toBe('tel:0912345678');
    expect(screen.getByText(/Thu 200\.000.* khi giao/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Nhận đơn' }));
    await waitFor(() =>
      expect(client.advanceParcel).toHaveBeenCalledWith(id(50), 1, { event: 'ACCEPT' }),
    );
  });

  it('sends with the carrier line, and needs a reason to cancel', async () => {
    const client = retailClientStub({
      householdParcels: vi.fn(async () => page(parcel({ status: 'PREPARING', version: 2 }))),
      advanceParcel: vi.fn(async () => parcel({ status: 'SHIPPED', version: 3 })),
    });
    renderVi(<StudioRetail client={client} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Hủy' }));
    confirmDialog('Hủy');
    expect(screen.getByText('Ghi lý do ít nhất 3 ký tự.')).toBeTruthy();
    expect(client.advanceParcel).not.toHaveBeenCalled();
    confirmDialog('Quay lại');
    fireEvent.click(screen.getByRole('button', { name: 'Đã gửi hàng' }));
    fireEvent.change(screen.getByLabelText('Đơn vị vận chuyển, mã vận đơn'), {
      target: { value: ' GHN 123 ' },
    });
    confirmDialog('Đã gửi hàng');
    await waitFor(() =>
      expect(client.advanceParcel).toHaveBeenCalledWith(id(50), 2, {
        event: 'SHIP',
        shippingNote: 'GHN 123',
      }),
    );
  });

  it('reloads and explains when the parcel changed meanwhile', async () => {
    const householdParcels = vi.fn(async () => page(parcel()));
    const advanceParcel = vi.fn(async () => {
      throw new ApiError('STALE_VERSION', 412);
    });
    renderVi(<StudioRetail client={retailClientStub({ householdParcels, advanceParcel })} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Nhận đơn' }));
    expect(await screen.findByText(/Đơn vừa thay đổi/)).toBeTruthy();
    expect(householdParcels).toHaveBeenCalledTimes(2);
  });

  it('switches to the finished parcels', async () => {
    const client = retailClientStub();
    renderVi(<StudioRetail client={client} />);
    expect(await screen.findByText('Chưa có đơn nào cần làm')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Đã xong' }));
    expect(await screen.findByText('Chưa có đơn nào đã xong')).toBeTruthy();
    expect(client.householdParcels).toHaveBeenLastCalledWith('closed', undefined);
  });
});

describe('AdminRetail', () => {
  it('filters by refunds owed and records one with a note', async () => {
    const owed: AdminRetailOrderDto = {
      ...retailOrder({ status: 'CANCELLED', method: 'SEPAY_TRANSFER' }),
      id: id(70),
      payment: {
        method: 'SEPAY_TRANSFER',
        status: 'PAID',
        amountVnd: 200_000,
        referenceCode: 'VCPAB3DEF7K9M',
        expiresAt: NOW,
        paidAt: NOW,
        checkout: null,
        refundDueVnd: 200_000,
        refundedVnd: 0,
      },
    };
    const client = retailClientStub({ adminOrders: vi.fn(async () => page(owed)) });
    renderVi(<AdminRetail client={client} />);
    expect(await screen.findByText(/Cần hoàn 200\.000/)).toBeTruthy();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Cần hoàn tiền' }));
    await waitFor(() => expect(client.adminOrders).toHaveBeenLastCalledWith({ refundDue: 'true' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Đã hoàn tiền' }));
    confirmDialog('Đã hoàn tiền');
    expect(client.adminRefund).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Mã giao dịch hoặc ghi chú'), {
      target: { value: 'FT2612' },
    });
    confirmDialog('Đã hoàn tiền');
    await waitFor(() => expect(client.adminRefund).toHaveBeenCalledWith(id(70), 'FT2612'));
  });
});
