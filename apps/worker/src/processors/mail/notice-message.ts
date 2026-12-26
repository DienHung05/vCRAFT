import {
  type AccountRole,
  type NotificationTarget,
  type NotificationTargetPage,
  type NotificationType,
  notificationTarget,
} from '@vcraft/domain';

export interface NoticeMail {
  subject: string;
  text: string;
  /** `List-Unsubscribe` pointing at the email choices (GH#420). */
  headers: Record<string, string>;
}

/** The account page section where the person turns emails off, per kind (FR-NOTI-02). */
export function emailPreferencesLink(appUrl: string): string {
  return `${appUrl.replace(/\/+$/, '')}/vi/tai-khoan#email-preferences`;
}

/** The last lines of every mail: where to stop these emails. */
export function unsubscribeFooter(appUrl: string): string {
  return `Không muốn nhận những thư này nữa? Chọn loại thư bạn nhận tại: ${emailPreferencesLink(appUrl)}`;
}

/** Mail headers that let mail clients offer "unsubscribe" next to the sender (RFC 2369). */
export function unsubscribeHeaders(appUrl: string): Record<string, string> {
  return { 'List-Unsubscribe': `<${emailPreferencesLink(appUrl)}>` };
}

/** Nội dung từng loại thông báo: tiêu đề thư và một câu mô tả sự kiện. */
const COPY: Record<NotificationType, { subject: string; body: string }> = {
  RFQ_INVITED: {
    subject: 'Bạn được mời tham gia một yêu cầu báo giá',
    body: 'Một yêu cầu báo giá mới đang chờ đề xuất tham gia của hộ bạn.',
  },
  CONTRIBUTION_RECEIVED: {
    subject: 'Có đề xuất tham gia mới',
    body: 'Một hộ vừa gửi hoặc cập nhật đề xuất tham gia cho yêu cầu báo giá bạn điều phối.',
  },
  QUOTATION_RECEIVED: {
    subject: 'Bạn nhận được chào giá mới',
    body: 'Yêu cầu báo giá của bạn vừa có một chào giá hợp tác xã mới để xem xét.',
  },
  QUOTATION_WITHDRAWN: {
    subject: 'Một chào giá đã mất hiệu lực',
    body: 'Một hộ đã thay đổi hoặc rút đề xuất nên chào giá liên quan không còn hiệu lực.',
  },
  QUOTATION_ACCEPTED: {
    subject: 'Chào giá đã được chấp nhận',
    body: 'Người mua đã chốt chào giá; các hộ có phần sẽ được đề nghị xác nhận phân bổ.',
  },
  ALLOCATION_PROPOSED: {
    subject: 'Bạn có phần sản xuất cần xác nhận',
    body: 'Người mua đã chốt chào giá có phần của hộ bạn. Vui lòng xác nhận hoặc từ chối phân bổ.',
  },
  ALLOCATION_CONFIRMED: {
    subject: 'Một hộ đã xác nhận phân bổ',
    body: 'Một hộ vừa xác nhận phần sản xuất của mình trong đơn hàng.',
  },
  ALLOCATION_REASSIGNED: {
    subject: 'Một phần việc của bạn đã được chuyển cho hộ khác',
    body: 'Ban quản lý đã chuyển phần việc còn lại của bạn trong đơn hàng cho hộ khác để kịp tiến độ. Phần bạn đã làm xong vẫn được ghi nhận.',
  },
  ALLOCATION_INCREASED: {
    subject: 'Hộ bạn được giao thêm phần sản xuất',
    body: 'Ban quản lý đã chuyển thêm phần việc trong đơn hàng cho hộ bạn. Vui lòng xem số lượng và hạn hoàn thành của phần sản xuất đã cập nhật.',
  },
  RFQ_NOT_SELECTED: {
    subject: 'Người mua đã chọn một chào giá khác',
    body: 'Người mua đã chọn một chào giá khác cho yêu cầu báo giá mà hộ bạn được mời. Cảm ơn bạn đã quan tâm và tham gia.',
  },
  ORDER_CANCELLED: {
    subject: 'Đơn hàng đã bị hủy',
    body: 'Đơn hàng đã bị hủy; các phân bổ còn hiệu lực không được tiếp tục.',
  },
  PRODUCTION_STARTED: {
    subject: 'Đơn hàng đã bắt đầu sản xuất',
    body: 'Đơn hàng đã chuyển sang giai đoạn sản xuất.',
  },
  PROGRESS_REPORTED: {
    subject: 'Có cập nhật tiến độ sản xuất',
    body: 'Một hộ vừa báo cáo tiến độ sản xuất cho đơn hàng.',
  },
  ORDER_RECEIVED: {
    subject: 'Đơn hàng đã được xác nhận nhận hàng',
    body: 'Đơn hàng đã được xác nhận nhận hàng. Cảm ơn bạn đã tham gia.',
  },
  BIDDING_CLOSED: {
    subject: 'Yêu cầu báo giá đã hết hạn chào giá',
    body: 'Hạn chào giá đã qua. Người mua có 7 ngày để chọn một chào giá; các đề xuất không sửa được nữa.',
  },
  RFQ_EXPIRED: {
    subject: 'Yêu cầu báo giá đã hết hạn',
    body: 'Yêu cầu báo giá đã hết hạn mà chưa chốt được chào giá nào. Bạn có thể tạo yêu cầu mới.',
  },
  COORDINATION_NEEDED: {
    subject: 'Một yêu cầu báo giá cần điều phối',
    body: 'Một yêu cầu báo giá sắp hết hạn chào giá nhưng chưa có người điều phối hoặc chưa đủ số lượng đề xuất.',
  },
  HOUSEHOLD_APPROVED: {
    subject: 'Hồ sơ hộ của bạn đã được chấp nhận',
    body: 'Ban quản lý đã chấp nhận hộ của bạn. Trang của hộ nay hiện công khai và Studio đã mở.',
  },
  HOUSEHOLD_REJECTED: {
    subject: 'Hồ sơ hộ của bạn chưa được chấp nhận',
    body: 'Ban quản lý chưa chấp nhận hồ sơ hộ của bạn. Xem lý do trong trang trạng thái hồ sơ.',
  },
  HOUSEHOLD_INFO_REQUESTED: {
    subject: 'Hồ sơ hộ của bạn cần bổ sung thông tin',
    body: 'Ban quản lý cần thêm thông tin để xét hồ sơ hộ của bạn. Xem yêu cầu trong trang trạng thái hồ sơ.',
  },
  HOUSEHOLD_RESUBMITTED: {
    subject: 'Hồ sơ hộ đã được bổ sung và gửi lại',
    body: 'Một hộ vừa bổ sung thông tin theo yêu cầu và gửi lại hồ sơ. Hãy xem xét trong hàng đợi duyệt hộ.',
  },
  HOUSEHOLD_SUSPENDED: {
    subject: 'Hộ của bạn tạm ngừng trưng bày',
    body: 'Ban quản lý đã tạm ngừng trưng bày hộ của bạn. Xem lý do trong trang trạng thái hồ sơ.',
  },
  HOUSEHOLD_REINSTATED: {
    subject: 'Hộ của bạn được trưng bày trở lại',
    body: 'Ban quản lý đã khôi phục trưng bày cho hộ của bạn.',
  },
  PAYMENT_PAID: {
    subject: 'Đã nhận được khoản thanh toán cho đơn hàng',
    body: 'Khoản thanh toán cho đơn hàng đã được xác nhận. Xem tình trạng thanh toán trong trang đơn hàng.',
  },
  PAYMENT_EXPIRED: {
    subject: 'Khoản thanh toán đã hết hạn',
    body: 'Khoản thanh toán chưa nhận được tiền trong thời hạn nên đã hết hạn. Bạn có thể tạo lại khoản thanh toán trong trang đơn hàng.',
  },
  PAYMENT_UNAPPLIED: {
    subject: 'Có khoản tiền chưa khớp cần xử lý',
    body: 'Một khoản tiền vừa về nhưng không khớp với khoản thanh toán nào đang chờ (sai số tiền, khoản đã hủy hoặc đơn đã thanh toán). Hãy xem và hoàn lại hoặc xử lý thủ công trong trang Thanh toán.',
  },
  PAYMENT_REFUND_DUE: {
    subject: 'Đơn hàng đã hủy có khoản tiền cần hoàn lại',
    body: 'Đơn hàng đã bị hủy trong khi đã có khoản thanh toán. Ban quản lý sẽ hoàn lại số tiền này; xem tình trạng trong trang đơn hàng.',
  },
  PAYMENT_REFUNDED: {
    subject: 'Khoản thanh toán đã được hoàn lại',
    body: 'Ban quản lý đã đánh dấu hoàn lại một khoản thanh toán của đơn hàng. Xem lý do trong trang đơn hàng.',
  },
  RETAIL_ORDER_PLACED: {
    subject: 'Hộ của bạn có đơn mua lẻ mới',
    body: 'Khách vừa đặt mua sản phẩm của hộ. Mở Studio để xem địa chỉ giao và xác nhận đơn.',
  },
  RETAIL_PARCEL_UPDATED: {
    subject: 'Đơn mua của bạn có cập nhật mới',
    body: 'Hộ làm gốm vừa cập nhật tình trạng giao hàng của đơn bạn đã mua.',
  },
  RETAIL_ORDER_CANCELLED: {
    subject: 'Một đơn mua lẻ đã bị hủy',
    body: 'Đơn mua lẻ, hoặc một phần của đơn, vừa bị hủy. Mở đơn để xem chi tiết và lý do.',
  },
  RETAIL_REFUND_DUE: {
    subject: 'Đơn mua lẻ đã hủy có tiền cần hoàn',
    body: 'Khách đã thanh toán trực tuyến cho một đơn mua lẻ vừa bị hủy. Hãy hoàn tiền và ghi nhận trong trang Đơn mua lẻ.',
  },
  NEWS_PUBLISHED: {
    subject: 'Ban quản lý vừa đăng một tin quan trọng',
    body: 'Ban quản lý làng nghề vừa đăng một tin quan trọng dành cho các hộ.',
  },
};

/** Đường dẫn tiếng Việt của từng trang đích (không có dấu `/` đầu); `{id}` là mã đối tượng. */
const PAGE_PATH: Record<NotificationTargetPage, string> = {
  BUYER_RFQ: 'yeu-cau-bao-gia/{id}',
  STUDIO_CONTRIBUTION: 'studio/de-xuat-tham-gia/{id}',
  ADMIN_COORDINATION: 'admin/dieu-phoi/{id}',
  ADMIN_PAYMENTS: 'admin/thanh-toan',
  ADMIN_HOUSEHOLD_REVIEW: 'admin/duyet-ho/{id}',
  STUDIO_APPLICATION: 'studio/ho-so',
  BUYER_RETAIL_ORDERS: 'don-hang',
  STUDIO_RETAIL: 'studio/don-mua-le',
  ADMIN_RETAIL_ORDERS: 'admin/don-mua-le',
  NEWS_ARTICLE: 'tin-tuc/{id}',
};

export function noticeLink(appUrl: string, target: NotificationTarget): string {
  const path = PAGE_PATH[target.page].replace('{id}', target.id ?? '');
  return `${appUrl.replace(/\/+$/, '')}/vi/${path}`;
}

/** Thư văn bản thuần (không HTML) cho một thông báo; hàm thuần nên kiểm thử không cần SMTP. */
export function buildNoticeMail(input: {
  kind: NotificationType;
  role: AccountRole;
  /** Mã yêu cầu báo giá (luồng báo giá) hoặc đối tượng liên quan; có thể không có. */
  subjectId: string | null;
  appUrl: string;
}): NoticeMail {
  const copy = COPY[input.kind];
  const target = notificationTarget(input.kind, input.role, input.subjectId);
  return {
    subject: `[vCraft] ${copy.subject}`,
    text: [
      'Xin chào,',
      '',
      copy.body,
      '',
      ...(target ? [`Xem chi tiết: ${noticeLink(input.appUrl, target)}`, ''] : []),
      'vCraft',
      '',
      '--',
      unsubscribeFooter(input.appUrl),
    ].join('\n'),
    headers: unsubscribeHeaders(input.appUrl),
  };
}
