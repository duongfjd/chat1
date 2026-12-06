/**
 * Cấu hình tĩnh cho Kho Lưu Trữ Cá Nhân
 * Lưu ý bảo mật: KHÔNG lưu SECRET_TOKEN vào file này khi đẩy lên GitHub Pages công khai.
 * Secret Token sẽ được nhập trên giao diện web và chỉ lưu trong localStorage của trình duyệt bạn.
 */
window.APP_CONFIG = {
  // Dán URL Web App của Google Apps Script vào đây sau khi Deploy (hoặc nhập trực tiếp trong mục Cài đặt trên web)
  // Ví dụ: "https://script.google.com/macros/s/AKfycbx.../exec"
  DEFAULT_API_URL: "",

  // Tên hiển thị ứng dụng
  APP_TITLE: "Kho Lưu Trữ Cá Nhân",

  // Số mục hiển thị mỗi trang để tối ưu hiệu năng khi có > 1.000 mục
  PAGE_SIZE: 36,

  // Thời gian debounce tìm kiếm (ms)
  SEARCH_DEBOUNCE_MS: 140,

  // Giới hạn kích thước file upload qua Apps Script (MB)
  MAX_UPLOAD_MB: 20,

  // Phiên bản cache localStorage
  STORAGE_PREFIX: "klv_v1_"
};
