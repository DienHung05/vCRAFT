import { describe, expect, it } from 'vitest';
import { offlineAnswer, offlineList } from './offline-answer';

const textOf = (message: string, locale: 'vi' | 'en') => {
  const answer = offlineAnswer(message, locale);
  return answer.kind === 'text' ? answer.text : answer.kind;
};

describe('offlineAnswer', () => {
  it.each([
    ['Làm sao đặt 5.000 cốc?', 'vi', '/vi/yeu-cau-bao-gia/moi'],
    ['How do I request a wholesale quote?', 'en', '/en/quotes/new'],
    ['Quét mã QR để làm gì?', 'vi', '/vi/truy-xuat/'],
    ['Chiếc cốc được làm qua những công đoạn nào?', 'vi', '/vi/truy-xuat/'],
    ['How is a bowl made?', 'en', '/en/trace/'],
    ['Tôi muốn đăng ký hộ sản xuất', 'vi', '/vi/dang-ky-nghe-nhan'],
    ['Quên mật khẩu thì sao?', 'vi', '/vi/quen-mat-khau'],
    ['Thanh toán bằng MoMo được không?', 'vi', '/vi/yeu-cau-bao-gia)'],
    ['Mua hàng thế nào?', 'vi', '/vi/gio-hang'],
    ['Phí giao hàng bao nhiêu?', 'vi', '/vi/don-hang'],
    ['How can I buy this?', 'en', '/en/cart'],
    ['Hướng dẫn sử dụng vCraft', 'vi', '/vi/huong-dan'],
    ['Hỏi đáp thường gặp', 'vi', '/vi/hoi-dap'],
    ['Hàng bị vỡ thì làm sao?', 'vi', '/vi/hoi-dap'],
    ['kể chuyện cười đi', 'vi', '/vi/san-pham'],
    ['Bát Tràng có gì hay?', 'vi', '/vi/ban-do'],
    ['Địa chỉ làng ở đâu?', 'vi', '/vi/ban-do'],
    ['Gốm làm từ đất gì?', 'vi', '/vi/truy-xuat/'],
  ] as const)('%s', (message, locale, link) => {
    expect(textOf(message, locale)).toContain(link);
  });

  it('names a lookup for products and open workshops', () => {
    expect(offlineAnswer('có bình hút lộc không', 'vi')).toEqual({
      kind: 'catalog',
      query: 'binh hut loc',
    });
    expect(offlineAnswer('do you have a blue vase?', 'en')).toEqual({
      kind: 'catalog',
      query: 'binh',
    });
    expect(offlineAnswer('có cái bát Bát Tràng nào không', 'vi')).toEqual({
      kind: 'catalog',
      query: 'bat',
    });
    expect(offlineAnswer('Xưởng nào đang mở cửa?', 'vi')).toEqual({ kind: 'open_workshops' });
  });

  it('links the page alone when nothing was found', () => {
    expect(offlineList('catalog', [], 'en')).toMatch(/break.*\[catalogue\]\(\/en\/products\)\.$/);
  });
});
