import { describe, expect, it } from 'vitest';
import { guideFits, siteHelpQuery } from './site-help';

describe('siteHelpQuery', () => {
  it.each([
    ['Dữ liệu cá nhân của tôi được dùng làm gì?', 'Chính sách quyền riêng tư'],
    ['Ban quản lý có xem được dữ liệu cá nhân của tôi không?', 'Chính sách quyền riêng tư'],
    ['Số CCCD của tôi được giữ thế nào?', 'Chính sách quyền riêng tư'],
    ['Đăng ký hộ có cần CCCD không?', 'Hướng dẫn người đại diện hộ sản xuất'],
    ['Quên mật khẩu thì làm sao?', 'Hướng dẫn tài khoản'],
    ['Mua hàng thế nào?', 'Hướng dẫn mua hàng'],
    ['Thanh toán bằng cách nào?', 'Hướng dẫn mua hàng'],
    ['Hủy đơn mua lẻ thế nào?', 'Hướng dẫn mua hàng'],
    ['Gửi yêu cầu báo giá thế nào?', 'Hướng dẫn khách mua'],
    ['Hàng bị vỡ thì sao?', 'Hỏi đáp thường gặp'],
    ['Hướng dẫn sử dụng', 'Hướng dẫn sử dụng vCraft'],
  ])('%s', (message, topic) => {
    expect(siteHelpQuery(message, '/vi', 'vi')).toContain(`${message}\n${topic}`);
  });

  it('knows the privacy policy page', () => {
    expect(siteHelpQuery('What is on this page?', '/en/privacy-policy', 'en')).toContain(
      'Privacy policy',
    );
  });

  it.each([
    ['/vi/gio-hang', 'Hướng dẫn mua hàng'],
    ['/vi/dat-hang', 'Hướng dẫn mua hàng'],
    ['/vi/don-hang/VCM7K3D9QH', 'Hướng dẫn mua hàng'],
    ['/vi/hoi-dap', 'Hỏi đáp thường gặp'],
    ['/vi/huong-dan', 'Hướng dẫn sử dụng vCraft'],
  ])('answers "on this page" for %s', (path, topic) => {
    expect(siteHelpQuery('Trang này làm được gì?', path, 'vi')).toContain(topic);
  });

  it('reads an order question asked in the Studio or the admin area as their own work', () => {
    const question = 'Xử lý đơn hàng mới thế nào?';
    expect(siteHelpQuery(question, '/vi/studio/don-mua-le', 'vi')).toContain('người đại diện hộ');
    expect(siteHelpQuery(question, '/vi/admin', 'vi')).toContain('quản trị viên làng');
    expect(siteHelpQuery(question, '/vi/gio-hang', 'vi')).toContain('Hướng dẫn mua hàng');
  });

  it('searches a question that names no topic as it is', () => {
    expect(siteHelpQuery('Men rạn là gì?', '/vi', 'vi')).toBe('Men rạn là gì?');
  });
});

describe('guideFits', () => {
  it("keeps the board's and the households' guides away from a guest who did not ask for them", () => {
    expect(guideFits('admin.vi', 'Mua hàng thế nào?', '/vi')).toBe(false);
    expect(guideFits('studio.vi', 'Mua hàng thế nào?', '/vi')).toBe(false);
    expect(guideFits('ordering.vi', 'Mua hàng thế nào?', '/vi')).toBe(true);
    expect(guideFits('studio.vi', 'Studio dùng để làm gì?', '/vi')).toBe(true);
    expect(guideFits('admin.vi', 'Hoàn tiền thế nào?', '/vi/admin/don-mua-le')).toBe(true);
  });
});
