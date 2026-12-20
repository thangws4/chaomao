import { l10n } from 'vscode'

export function chatStrings() {
  return {
    send: l10n.t('Gửi'), stop: l10n.t('Dừng'), newTab: l10n.t('Phiên mới'), close: l10n.t('Đóng phiên'),
    input: l10n.t('Nhập yêu cầu…'), user: l10n.t('Bạn'), thinking: l10n.t('Suy nghĩ'), agent: l10n.t('Trợ lý'),
    plan: l10n.t('Kế hoạch'), permission: l10n.t('Yêu cầu quyền'), cancelled: l10n.t('Đã hủy'),
    allow_once: l10n.t('Cho phép'), allow_always: l10n.t('Luôn cho phép'),
    reject_once: l10n.t('Từ chối'), reject_always: l10n.t('Luôn từ chối'),
    status: { starting: l10n.t('Đang kết nối'), running: l10n.t('Đang trả lời'), permission: l10n.t('Chờ quyền'),
      idle: l10n.t('Sẵn sàng'), stopping: l10n.t('Đang dừng'), failed: l10n.t('Lỗi') },
    tool: { pending: l10n.t('Đang chờ'), in_progress: l10n.t('Đang chạy'), completed: l10n.t('Hoàn tất'), failed: l10n.t('Thất bại') },
    earlier: l10n.t('Tin trước'), later: l10n.t('Tin sau')
  }
}
