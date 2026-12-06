/**
 * Cấu hình tĩnh cho Kho Lưu Trữ Cá Nhân
 * Dán URL Web App của Google Apps Script vào DEFAULT_API_URL bên dưới:
 * mọi thiết bị/trình duyệt mở trang web sẽ tự động kết nối và đồng bộ ngay lập tức.
 */
window.APP_CONFIG = {
  // Dán URL Web App của Google Apps Script vào đây sau khi Deploy
  // Ví dụ: "https://script.google.com/macros/s/AKfycbx.../exec"
  DEFAULT_API_URL: "https://script.google.com/macros/s/AKfycbxZkc7LHeSsIEnuT7BbngAJYa48muuqf0vU_Jol80Z2GqOUNqoJgDDB_KGDVUUIFSu4_g/exec",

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
