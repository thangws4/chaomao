import { l10n } from 'vscode'
import { sidebarStrings } from '../ui/strings'

export function chatStrings() {
  const { day, hour, minute, duration, used, remaining, reset, elapsed, disabled, noData } = sidebarStrings()
  return {
    usage: { day, hour, minute, duration, used, remaining, reset, elapsed, disabled, noData },
    tabs: l10n.t('Phiên trò chuyện'), change: l10n.t('Đổi tài khoản trong phiên mới'),
    history: l10n.t('Lịch sử phiên'), dismiss: l10n.t('Đóng'), loading: l10n.t('Đang tải…'),
    noHistory: l10n.t('Chưa có phiên nào trong thư mục này.'),
    model: l10n.t('Mô hình'), mode: l10n.t('Chế độ'), context: l10n.t('Ngữ cảnh'),
    noResume: l10n.t('Phiên này chưa hỗ trợ mở trong terminal.'),
    messages: l10n.t('Tin nhắn'), latest: l10n.t('Tin mới'), empty: l10n.t('Bắt đầu trò chuyện'),
    hint: l10n.t('Gõ @ để đính kèm tệp hoặc chọn mã trong trình soạn thảo rồi nhấn Alt+K.'),
    copy: l10n.t('Sao chép'), insert: l10n.t('Chèn vào trình soạn thảo'),
    diff: l10n.t('Mở diff'), code: l10n.t('Mã'), subagent: l10n.t('Trợ lý phụ'), disconnected: l10n.t('Mất kết nối'),
    idle: l10n.t('Đang rảnh'), requiresAction: l10n.t('Cần thao tác'), unknown: l10n.t('Chưa rõ trạng thái'),
    waitPermission: l10n.t('Chờ quyết định trước'), codexWarning: l10n.t('Từ chối có thể hủy lượt này.'),
    lasting: l10n.t('CLI có thể ghi nhớ quyền này trong phiên hiện tại hoặc cho các phiên sau.'),
    attach: l10n.t('Đính kèm tệp'), remove: l10n.t('Bỏ đính kèm'), slash: l10n.t('Lệnh'),
    noResults: l10n.t('Không tìm thấy kết quả.'), image: l10n.t('Ảnh'),
    paste: l10n.t('Có thể dán ảnh PNG, JPEG hoặc WebP.'),
    unsupported: l10n.t('Phiên này không hỗ trợ ảnh.'), invalidImage: l10n.t('Chỉ nhận ảnh PNG, JPEG hoặc WebP, tổng tối đa 5 MiB.'),
    limit: l10n.t('Mỗi lượt tối đa 16 tệp và ảnh.'), tooLong: l10n.t('Yêu cầu vượt quá 100.000 ký tự.'),
    enter: l10n.t('Enter để gửi, Shift+Enter để xuống dòng'), ctrlEnter: l10n.t('Ctrl+Enter hoặc Cmd+Enter để gửi'),
    send: l10n.t('Gửi'), stop: l10n.t('Dừng'), newTab: l10n.t('Phiên mới'), close: l10n.t('Đóng phiên'),
    safety: l10n.t('CLI có thể chạy lệnh và sửa tệp ngoài trình soạn thảo. VS Code không thể hoàn tác các thay đổi đó.'),
    manual: l10n.t('Hỏi trước'), readOnly: l10n.t('Chỉ đọc'),
    resume: l10n.t('Mở trong terminal'), login: l10n.t('Đăng nhập trong terminal'),
    signedOut: l10n.t('Cần đăng nhập. Sau khi đăng nhập, hãy mở phiên mới.'),
    enqueue: l10n.t('Gửi sau'), queued: l10n.t('Có một yêu cầu chờ gửi'),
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
