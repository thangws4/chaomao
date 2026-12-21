import { l10n } from 'vscode'
import type { UsageStatus } from '../core/types'

export function sidebarStrings() {
  return {
    add: l10n.t('Thêm tài khoản'), refreshAll: l10n.t('Làm mới tất cả'), sort: l10n.t('Sắp xếp tài khoản'),
    manual: l10n.t('Thủ công'), quota: l10n.t('Gần cạn nhất'), empty: l10n.t('Chưa có tài khoản'),
    missing: l10n.t('Chưa cài'), install: l10n.t('Cài đặt'), guide: l10n.t('Mở hướng dẫn'),
    more: l10n.t('Tác vụ khác'), rename: l10n.t('Đổi tên'), loginAgain: l10n.t('Đăng nhập lại'),
    activate: l10n.t('Kích hoạt'), revealHome: l10n.t('Mở thư mục home'), newTab: l10n.t('Mở terminal mới'),
    up: l10n.t('Đưa lên'), down: l10n.t('Đưa xuống'), terminals: l10n.t('terminal đang mở'),
    chat: l10n.t('Mở trò chuyện'), running: l10n.t('Đang trả lời hoặc chờ quyền'),
    open: l10n.t('Mở terminal'), refresh: l10n.t('Làm mới'), login: l10n.t('Đăng nhập'),
    remove: l10n.t('Xóa tài khoản'), used: l10n.t('đã dùng'), reset: l10n.t('Reset sau'),
    elapsed: l10n.t('Đã đến giờ reset'), day: l10n.t('n'), hour: l10n.t('g'), minute: l10n.t('p'),
    credits: l10n.t('Tín dụng'), unlimited: l10n.t('Không giới hạn'), updated: l10n.t('Cập nhật'),
    // Cụm thời gian tương đối phải cùng ngôn ngữ với "Cập nhật".
    relativeLanguage: l10n.t('vi'), noData: l10n.t('Không có dữ liệu'),
    duration: { week: l10n.t('Tuần'), primary: l10n.t('Chính'), secondary: l10n.t('Phụ'),
      hours: l10n.t('giờ'), minutes: l10n.t('phút') },
    remaining: l10n.t('còn lại'), disabled: l10n.t('Đã tắt'), pending: l10n.t('Chưa cập nhật'),
    statuses: {
      ok: l10n.t('Đã cập nhật'), loading: l10n.t('Đang tải…'), not_signed_in: l10n.t('Chưa đăng nhập'),
      token_expired: l10n.t('Token hết hạn — mở terminal để làm mới'), not_eligible: l10n.t('Không đủ điều kiện'),
      cli_missing: l10n.t('Không tìm thấy CLI'), unavailable: l10n.t('Không khả dụng'), error: l10n.t('Lỗi cập nhật')
    } satisfies Record<UsageStatus, string>
  }
}
