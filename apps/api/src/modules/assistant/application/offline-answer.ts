import { foldVietnamese } from '@vcraft/utils';

/**
 * What the assistant says when the model cannot be reached (quota, outage, bad key): a keyword match picks a
 * short, hand-written pointer to the right page. No model output and no visitor text is echoed, so there is
 * nothing for an injected instruction to act on. Questions about products and open workshops name the kind of
 * lookup instead, and the service fills them from the database.
 */
export type OfflineAnswer =
  | { kind: 'text'; text: string }
  | { kind: 'catalog'; query: string }
  | { kind: 'open_workshops' };

type Topic =
  | 'trace'
  | 'household'
  | 'quotation'
  | 'payment'
  | 'shop'
  | 'accounts'
  | 'making'
  | 'news'
  | 'help';

const OPEN_WORKSHOPS =
  /\b(xuong|workshops?|showrooms?)\b.{0,40}\b(mo cua|open)\b|\b(open|mo cua)\b.{0,40}\b(xuong|workshops?|showrooms?)\b/;

// First match wins: a question that names both an order and a product is about ordering.
const TOPICS: readonly (readonly [Topic, RegExp])[] = [
  ['trace', /\b(qr|truy xuat|nguon goc|trace|traceability|origin|nhat ky)\b/],
  [
    'household',
    /\b(dang ky (ho|nghe nhan|xuong|ban)|ban hang|mo gian hang|register (a |my )?(household|workshop)|become a seller|sell (on|my)|studio)\b/,
  ],
  [
    'quotation',
    /\b(mua si|ban si|bao gia|so luong|hang loat|bulk|wholesale|quotes?|quotations?)\b|\b(dat|order)\b.{0,20}\b\d{2,}\b/,
  ],
  ['payment', /\b(thanh toan|chuyen khoan|dat coc|vietqr|vnpay|momo|pay|payment|deposit)\b/],
  [
    'shop',
    /\b(gio hang|cart|checkout|dat|dat hang|dat mua|don hang|don mua|mua hang|cach mua|mua (the nao|o dau)|bien nhan|giao hang|orders?|how (do|can|to) .{0,12}buy|receipt|deliver(y|ed)?|shipping)\b/,
  ],
  [
    'accounts',
    /\b(tai khoan|dang nhap|dang ky|mat khau|account|sign in|sign up|log in|login|register|password)\b/,
  ],
  [
    'making',
    /\b(cong doan|quy trinh|cach lam|lam ra|lam (gom|the nao)|nguyen lieu|clay|nung|trang men|how .{0,40}made|making|process|firing|glaz(e|ing))\b/,
  ],
  [
    'help',
    /\b(huong dan|cach dung|cach su dung|hoi dap|thuong gap|ho tro|lien he|doi tra|tra hang|bi vo|guide|faqs?|help|support|contact|returns?|refund|broken)\b/,
  ],
  ['news', /\b(tin tuc|su kien|le hoi|news|events?|festival)\b/],
];

// Longest names first, so "lo hoa" is not cut short by a shorter name.
const PRODUCT =
  /\b(binh hut loc|binh hoa|lu huong|lo hoa|am chen|am tra|binh|coc|chen|bat|dia|am|lo|chau|tuong|vase|cup|mug|bowl|plate|teapot)\b/;

// The catalogue is indexed in Vietnamese.
const ENGLISH_PRODUCTS: Record<string, string> = {
  vase: 'binh',
  cup: 'coc',
  mug: 'coc',
  bowl: 'bat',
  plate: 'dia',
  teapot: 'am',
};

const PREFIX = {
  vi: 'Phần trả lời thông minh của tớ đang tạm nghỉ, tớ chỉ đường nhanh cho bạn nhé. ',
  en: 'My smart answers are taking a short break, so here is a quick pointer. ',
} as const;

const TEXTS: Record<'vi' | 'en', Record<Topic | 'default', string>> = {
  vi: {
    trace:
      'Mỗi món có mã QR riêng: quét mã để xem ai làm, làm qua những bước nào và nhật ký có còn nguyên vẹn không. Bạn xem thử [một món đồ mẫu](/vi/truy-xuat/DF6P3WZE).',
    household:
      'Hộ sản xuất đăng ký ở trang [Đăng ký nghệ nhân](/vi/dang-ky-nghe-nhan). Ban quản lý làng duyệt xong thì hộ đăng sản phẩm và nhận yêu cầu báo giá.',
    payment:
      'Mua lẻ: bạn chọn cách trả tiền ở bước 2 khi đặt hàng từ [giỏ hàng](/vi/gio-hang). Đơn số lượng lớn: sau khi chốt chào giá, bạn mở đơn trong [Yêu cầu báo giá](/vi/yeu-cau-bao-gia) để thanh toán.',
    shop: 'Mở một [sản phẩm](/vi/san-pham) có giá, bấm Mua hoặc Thêm vào giỏ hàng, rồi đặt trong [giỏ hàng](/vi/gio-hang). Không cần tài khoản. Đơn đã đặt nằm ở [Đơn mua của tôi](/vi/don-hang).',
    quotation:
      'Bạn mở trang [Gửi yêu cầu báo giá](/vi/yeu-cau-bao-gia/moi), ghi số lượng và hạn giao. Các hộ trong làng sẽ chào giá để bạn so sánh.',
    accounts:
      'Bạn [đăng nhập](/vi/dang-nhap), [tạo tài khoản](/vi/dang-ky) hoặc [đặt lại mật khẩu](/vi/quen-mat-khau) ở các trang này.',
    making:
      'Một món gốm đi từ nhào đất, tạo hình, trang trí, tráng men tới nung lò. Bạn xem ảnh và ngày làm thật trong [nhật ký của một chiếc cốc](/vi/truy-xuat/DF6P3WZE).',
    news: 'Chuyện mới trong làng có ở trang [Tin tức](/vi/tin-tuc).',
    help: 'Bạn xem [Hướng dẫn sử dụng](/vi/huong-dan) hoặc [Hỏi đáp thường gặp](/vi/hoi-dap). Số điện thoại và email hỗ trợ có ở cuối mỗi trang.',
    default:
      'Bạn có thể xem [sản phẩm](/vi/san-pham), [nghệ nhân](/vi/nghe-nhan), [bản đồ làng](/vi/ban-do) hoặc [hướng dẫn sử dụng](/vi/huong-dan).',
  },
  en: {
    trace:
      'Every piece has its own QR code. Scan it to see who made it, each step, and whether the journal is intact. Try [a sample piece](/en/trace/DF6P3WZE).',
    household:
      'Households sign up at [Register a household](/en/register-household). Once the village board approves, they can publish products and receive quote requests.',
    payment:
      'Single pieces: pick how to pay in step 2 when you order from your [cart](/en/cart). Bulk orders: after you accept a quotation, open the order in [Quote requests](/en/quotes) to pay.',
    shop: 'Open a [product](/en/products) with a price, press Buy now or Add to cart, then order from your [cart](/en/cart). No account needed. Orders you placed are in [My orders](/en/orders).',
    quotation:
      'Open [Send a quote request](/en/quotes/new) and give the quantity and deadline. Households in the village send you offers to compare.',
    accounts:
      'You can [sign in](/en/login), [create an account](/en/register) or [reset your password](/en/forgot-password).',
    making:
      "A piece goes from kneading clay through shaping, decorating and glazing to the kiln. See real photos and dates in [one cup's journal](/en/trace/DF6P3WZE).",
    news: 'Village stories are on the [News](/en/news) page.',
    help: 'See the [user guide](/en/guide) or the [FAQ](/en/faq). The support phone and email are at the bottom of every page.',
    default:
      'You can browse [products](/en/products), [artisans](/en/artisans), the [village map](/en/map) or the [user guide](/en/guide).',
  },
};

// Without accents these read as a product or an order: "Bát Tràng" as a bowl, "địa chỉ" as a plate, "đất" as "đặt".
const plain = (message: string) =>
  message
    .normalize('NFC')
    .replace(/bát tràng|bat trang|địa chỉ|dia chi/giu, ' ')
    .replace(/(?<!\p{L})đất(?!\p{L})/giu, ' nguyen lieu ');

export function offlineAnswer(message: string, locale: 'vi' | 'en'): OfflineAnswer {
  const words = foldVietnamese(plain(message)).replace(/[^\p{L}\p{N}]+/gu, ' ');
  if (OPEN_WORKSHOPS.test(words)) return { kind: 'open_workshops' };
  const topic = TOPICS.find(([, pattern]) => pattern.test(words))?.[0];
  if (topic) return { kind: 'text', text: PREFIX[locale] + TEXTS[locale][topic] };
  const product = PRODUCT.exec(words)?.[1];
  if (product) return { kind: 'catalog', query: ENGLISH_PRODUCTS[product] ?? product };
  return { kind: 'text', text: PREFIX[locale] + TEXTS[locale].default };
}

const LISTS = {
  vi: {
    catalog: ['Tớ tìm thấy mấy món này: ', 'Xem thêm trong [danh mục sản phẩm](/vi/san-pham).'],
    open_workshops: ['Các xưởng đang mở cửa: ', 'Giờ mở cửa có trên [bản đồ làng](/vi/ban-do).'],
  },
  en: {
    catalog: ['Here is what I found: ', 'See more in the [catalogue](/en/products).'],
    open_workshops: ['Open right now: ', 'Opening hours are on the [village map](/en/map).'],
  },
} as const;

/** The sentence around the records a database lookup found; with none, only the page to look at. */
export function offlineList(
  kind: 'catalog' | 'open_workshops',
  found: readonly { title: string; url: string }[],
  locale: 'vi' | 'en',
): string {
  const [lead, more] = LISTS[locale][kind];
  const links = found.map((c) => `[${c.title.replace(/[[\]]/g, '')}](${c.url})`).join(', ');
  return PREFIX[locale] + (links ? `${lead}${links}. ` : '') + more;
}
