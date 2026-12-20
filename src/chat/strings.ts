import { l10n } from 'vscode'

export function chatStrings() {
  return {
    send: l10n.t('Gửi'), stop: l10n.t('Dừng'), newTab: l10n.t('Phiên mới'), close: l10n.t('Đóng phiên'),
    safety: l10n.t('CLI tự chạy lệnh và sửa tệp theo quyền và sandbox của nó. VS Code không thể hoàn tác thay đổi ngoài trình soạn thảo.'),
    manual: l10n.t('Hỏi trước'), readOnly: l10n.t('Chỉ đọc'),
    resume: l10n.t('Mở trong terminal'), login: l10n.t('Đăng nhập trong terminal'),
    signedOut: l10n.t('Cần đăng nhập. Sau khi đăng nhập, hãy mở phiên mới.'),
    rejectCancel: l10n.t('Từ chối và hủy lượt'), enqueue: l10n.t('Gửi sau'), queued: l10n.t('Có một yêu cầu chờ gửi'),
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
