import { describe, expect, it } from 'vitest';
import { siteHelpQuery } from './site-help';

describe('siteHelpQuery', () => {
  it.each([
    ['Dữ liệu cá nhân của tôi được dùng làm gì?', 'Chính sách quyền riêng tư'],
    ['Ban quản lý có xem được dữ liệu cá nhân của tôi không?', 'Chính sách quyền riêng tư'],
    ['Số CCCD của tôi được giữ thế nào?', 'Chính sách quyền riêng tư'],
    ['Đăng ký hộ có cần CCCD không?', 'Hướng dẫn người đại diện hộ sản xuất'],
    ['Quên mật khẩu thì làm sao?', 'Hướng dẫn tài khoản'],
  ])('%s', (message, topic) => {
    expect(siteHelpQuery(message, '/vi', 'vi')).toContain(`${message}\n${topic}`);
  });

  it('knows the privacy policy page', () => {
    expect(siteHelpQuery('What is on this page?', '/en/privacy-policy', 'en')).toContain(
      'Privacy policy',
    );
  });
});
