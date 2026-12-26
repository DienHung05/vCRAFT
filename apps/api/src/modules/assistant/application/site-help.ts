import { foldVietnamese } from '@vcraft/utils';

const TOPICS = [
  // First, because these questions often also name who may see the data ("ban quản lý", "nghệ nhân").
  [
    /\b(privacy|personal (data|information)|my data|cookies?|quyen rieng tu|du lieu (ca nhan|cua (toi|minh|tui))|thong tin ca nhan)\b/,
    'privacy',
  ],
  [
    /\b(admin|administrator|moderation|duyet ho|dieu phoi|quan tri|ban quan ly|nhat ky he thong)\b/,
    'admin',
  ],
  [
    /\b(studio|household|ho san xuat|nghe nhan|production journal|nhat ky san xuat|dang ky ho)\b/,
    'household',
  ],
  // After the household topic: registering a household also asks for these.
  [/\b(cccd|can cuoc|citizen id|bao mat)\b/, 'privacy'],
  [
    /\b(account|sign up|sign in|log in|password|profile|tai khoan|dang nhap|dang ky|mat khau)\b/,
    'accounts',
  ],
  [/\b(quotes?|quotations?|bids?|bao gia|so luong lon|mua si|wholesale|bulk)\b/, 'buyer'],
  // Buying single pieces from the product page: cart, checkout, receipt.
  [
    /\b(cart|basket|checkout|buy|purchase|orders?|pay|paying|payments?|receipt|deliver(y|ed)?|buyer|gio hang|mua|dat hang|don hang|don mua|thanh toan|chuyen khoan|bien nhan|hoa don|giao hang|nhan hang|huy don|cod|vietqr|momo|vnpay)\b/,
    'shop',
  ],
  [/\b(qr|trace|truy xuat|nguon goc|nhat ky|hang that|hang gia|genuine|authentic)\b/, 'trace'],
  [
    /\b(faqs?|hoi dap|cau hoi thuong gap|doi tra|tra hang|hoan tien|bi vo|be vo|nut vo|lien he|ho tro|mat phi|mien phi|phi|nuoc ngoai|returns?|refund|broken|damaged|contact|support|fees?|free|abroad|overseas|shipping)\b/,
    'faq',
  ],
  [
    /\b(huong dan|cach (su )?dung|su dung (he thong|web|trang|vcraft)|bat dau|user guide|get started|how (do|can|to) .{0,12}use)\b/,
    'overview',
  ],
] as const;

const DESCRIPTIONS = {
  overview: {
    vi: 'Hướng dẫn sử dụng vCraft toàn bộ hệ thống, tổng quan và sơ đồ trang, khách vãng lai, khách mua, người đại diện hộ, quản trị viên làng',
    en: 'vCraft user guide, end-to-end overview and site map, guest, buyer, household representative, village administrator',
  },
  accounts: {
    vi: 'Hướng dẫn tài khoản, đăng ký, đăng nhập, quên mật khẩu, phiên đăng nhập, hồ sơ',
    en: 'User guide accounts, sign up, sign in, password reset, sessions, profile',
  },
  privacy: {
    vi: 'Chính sách quyền riêng tư, dữ liệu cá nhân được thu thập và dùng để làm gì, ai nhìn thấy, giữ bao lâu, rút lại sự đồng ý, tải về và xóa dữ liệu',
    en: 'Privacy policy, what personal data is collected and used for, who can see it, how long it is kept, withdrawing consent, downloading and deleting data',
  },
  buyer: {
    vi: 'Hướng dẫn khách mua, yêu cầu báo giá, báo giá, đơn hàng, thanh toán, giao hàng và trạng thái',
    en: 'Buyer user guide, quotation requests, quotations, orders, payment, delivery and statuses',
  },
  shop: {
    vi: 'Hướng dẫn mua hàng, thêm vào giỏ hàng, đặt hàng 4 bước, phương thức thanh toán, biên nhận, theo dõi và hủy đơn mua lẻ',
    en: 'Buying guide, adding to the cart, four-step checkout, payment methods, receipt, following and cancelling a retail order',
  },
  household: {
    vi: 'Hướng dẫn người đại diện hộ sản xuất, đăng ký hộ, Studio, sản phẩm, nhật ký sản xuất, ảnh, báo giá, phân bổ đơn hàng',
    en: 'Household representative user guide, registration, Studio, products, production journal, media, quotations, allocations',
  },
  admin: {
    vi: 'Hướng dẫn quản trị viên làng, duyệt hộ, điều phối báo giá hợp tác, tiến độ, tin tức, thông báo, nhật ký hệ thống',
    en: 'Village administrator user guide, household approval, cooperative quotation coordination, progress, news, notifications, audit log',
  },
  trace: {
    vi: 'Hướng dẫn truy xuất mã QR, nhật ký sản xuất, toàn vẹn nhật ký và thông tin công khai',
    en: 'QR traceability user guide, production journal, journal integrity and public information',
  },
  faq: {
    vi: 'Hỏi đáp thường gặp, phí, vận chuyển, đổi trả hàng vỡ, liên hệ hỗ trợ',
    en: 'Frequently asked questions, fees, shipping, returns and damaged goods, contacting support',
  },
  catalog: {
    vi: 'Hướng dẫn tìm kiếm sản phẩm, hộ sản xuất, nghệ nhân và bản đồ xưởng trong triển lãm số',
    en: 'User guide browsing and searching products, households, artisans and workshop map in the digital exhibition',
  },
} as const;

type Topic = keyof typeof DESCRIPTIONS;

function pageTopic(pagePath: string): Topic {
  const path = pagePath.replace(/^\/(vi|en)(?=\/|$)/, '');
  if (/^\/admin(?:\/|$)/.test(path)) return 'admin';
  if (/^\/studio(?:\/|$)|^\/(dang-ky-nghe-nhan|register-household)(?:\/|$)/.test(path))
    return 'household';
  if (
    /^\/(tai-khoan|account|dang-nhap|login|dang-ky|register|quen-mat-khau|forgot-password|dat-lai-mat-khau|reset-password)(?:\/|$)/.test(
      path,
    )
  )
    return 'accounts';
  if (/^\/(chinh-sach-quyen-rieng-tu|privacy-policy)(?:\/|$)/.test(path)) return 'privacy';
  if (/^\/(yeu-cau-bao-gia|quotes)(?:\/|$)/.test(path)) return 'buyer';
  if (/^\/(gio-hang|cart|dat-hang|checkout|don-hang|orders)(?:\/|$)/.test(path)) return 'shop';
  if (/^\/(truy-xuat|trace)(?:\/|$)/.test(path)) return 'trace';
  if (/^\/(hoi-dap|faq)(?:\/|$)/.test(path)) return 'faq';
  if (/^\/(san-pham|products|nghe-nhan|artisans|ban-do|map)(?:\/|$)/.test(path)) return 'catalog';
  return 'overview';
}

/** The help topic a question is about, or null when it names none. */
function helpTopic(message: string, pagePath: string): Topic | null {
  const folded = foldVietnamese(message);
  const pageAware = /\b(this page|on this screen|do here|trang nay|man hinh nay|o day)\b/.test(
    folded,
  );
  const page = pageTopic(pagePath);
  if (pageAware) return page;
  const named = TOPICS.find(([pattern]) => pattern.test(folded))?.[1];
  // In the Studio and the board's area "đơn hàng" or "thanh toán" is about that work, not about buying.
  const working = page === 'household' || page === 'admin';
  if (working && (!named || named === 'shop' || named === 'buyer')) return page;
  return named ?? null;
}

/**
 * Expand vague questions using known page categories, without sending private route IDs to search. A question
 * that names no topic is searched as it is: a general description would only pull in unrelated guides.
 */
export function siteHelpQuery(
  message: string,
  pagePath: string,
  locale: 'vi' | 'en',
  fallback: 'trace' | null = null,
): string {
  const topic = helpTopic(message, pagePath) ?? fallback;
  return topic ? `${message}\n${DESCRIPTIONS[topic][locale]}` : message;
}

/** Guides written for one role. */
const ROLE_GUIDES: Readonly<Record<string, Topic>> = { admin: 'admin', studio: 'household' };

/**
 * Whether a guide fits the question: the village board's and the households' guides are left out unless the
 * visitor asks about them or is on their pages, so a guest is not pointed at an area they cannot open.
 */
export function guideFits(sourceId: string, message: string, pagePath: string): boolean {
  const role = ROLE_GUIDES[sourceId.replace(/\.(vi|en)$/, '')];
  return !role || helpTopic(message, pagePath) === role || pageTopic(pagePath) === role;
}
