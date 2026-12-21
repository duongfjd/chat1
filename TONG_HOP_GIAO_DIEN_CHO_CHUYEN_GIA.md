# Tổng hợp giao diện ứng dụng Kho Lưu Trữ Cá Nhân

Tài liệu bàn giao cho chuyên gia thiết kế lại giao diện. Nội dung mô tả giao diện và chức năng đọc từ mã nguồn hiện tại; đây không phải bộ ảnh chụp màn hình. Dữ liệu thực tế và một số trạng thái chỉ xuất hiện khi kết nối Google Apps Script hoặc khi người dùng thao tác.

## 1. Mục đích và cấu trúc chung

Ứng dụng web tiếng Việt dùng để lưu liên kết, ghi chú Markdown, tệp Google Drive, công việc và thông tin tài khoản. Ngoài không gian lưu trữ còn có thống kê, tiện ích và giải trí. Ứng dụng có chế độ sáng/tối, giao diện cho điện thoại, hỗ trợ cài như ứng dụng và hoạt động với dữ liệu cục bộ khi chưa kết nối.

Trên máy tính, màn hình gồm thanh điều hướng dọc bên trái, thanh công cụ trên cùng và vùng nội dung chính. Trên điện thoại, sidebar mở bằng nút menu và có lớp nền phủ; có nút thêm nổi. Các cửa sổ chức năng phần lớn mở dưới dạng hộp thoại phủ lên nội dung.

## 2. Thanh điều hướng bên trái

- Đầu thanh: biểu tượng và tên “Kho Lưu Trữ”.
- Nhóm “Không gian làm việc”: Tổng quan; Tất cả mục; Việc hôm nay; Đã ghim; Yêu thích; Thùng rác. Nhiều mục có số lượng bên phải.
- Nhóm “Phân loại nội dung”: Liên kết công việc, Ghi chú Markdown, Tệp Google Drive, Công việc & Nhắc hạn, Tài khoản bảo mật; mỗi loại có số đếm.
- Nhóm Danh mục và Dự án: danh sách được tạo từ dữ liệu, có nút Quản lý.
- Nhóm Thẻ phổ biến: danh sách thẻ để lọc.
- Chân thanh: Góc giải trí, Góc tiện ích, Nhật ký thay đổi, Cài đặt & Kết nối.
- Chế độ chia sẻ chỉ xem ẩn phần tài khoản bảo mật và thùng rác.

## 3. Thanh trên cùng và trạng thái chung

Thanh trên cùng có nút mở menu trên điện thoại, tiêu đề màn hình hiện tại, ô tìm kiếm tiêu đề/link/nội dung/thẻ, nút xóa tìm kiếm và gợi ý Ctrl+K mở bảng lệnh. Bên phải có Giải trí, Cài ứng dụng khi trình duyệt hỗ trợ, Đồng bộ và số thao tác đang chờ, chuyển sáng/tối, nút Thêm mới. Ngay bên dưới là vùng thông báo trạng thái như ngoại tuyến, lưu cục bộ hoặc chỉ xem.

## 4. Trang danh sách và các biến thể

Trang “Tất cả mục” hiện có phần chào với tiêu đề “Mọi thứ bạn cần, ở một nơi.”, lời giới thiệu, nút Thêm mục mới, Xem tổng quan, Góc giải trí và hình minh họa tạo bằng CSS. Dưới đó là bốn thẻ truy cập nhanh kèm số lượng: Tất cả mục, Việc đến hạn, Đã ghim, Yêu thích.

Phần “Thư viện của bạn” hiển thị tiêu đề danh sách và số kết quả, tiếp theo là:

1. Thanh thêm nhanh: dán URL, nhập `t:` cho công việc hoặc `n:` cho ghi chú, rồi nhấn Enter/Lưu nhanh.
2. Bộ lọc trạng thái công việc: Tất cả, Hôm nay, Tuần này, Quá hạn, Chưa xong, Đã xong; chọn mức ưu tiên và xóa bộ lọc.
3. Công cụ: Hoàn tác khi có thể, Dọn sạch thùng rác khi phù hợp; chọn sắp xếp mặc định/ghim và kéo thả, mới nhất, dùng nhiều nhất, tên A–Z hoặc ưu tiên; chuyển kiểu Lưới, Danh sách, Bảng.
4. Vùng kết quả là các thẻ hoặc hàng dữ liệu tùy kiểu xem; có các hành động theo loại mục và trạng thái, bao gồm ghim/yêu thích, sửa, xóa hoặc khôi phục. Có trạng thái rỗng và phân trang.
5. Khi xem tài khoản có thanh trạng thái két và nút mở khóa/khóa.

Các mục Việc hôm nay, Đã ghim, Yêu thích, Thùng rác, từng loại nội dung, danh mục, dự án và thẻ là những biến thể lọc của không gian danh sách. Chuyên gia nên thiết kế cả trạng thái có dữ liệu, không có kết quả, đang lọc, thùng rác và thao tác chờ đồng bộ.

## 5. Trang Tổng quan

Trang dashboard gồm các thẻ chỉ số tổng hợp ở đầu; bên dưới là hai khối đặt cạnh nhau khi đủ rộng: biểu đồ phân bố theo danh mục có chú giải, và danh sách liên kết/tài liệu dùng nhiều nhất. Phía dưới là danh sách các mục cập nhật gần đây với nút xem toàn bộ. Trên màn hình hẹp các khối cần sắp xếp lại để dễ đọc.

## 6. Hộp thoại thêm và chỉnh sửa mục

Hộp thoại lớn có tiêu đề, nút đóng, biểu mẫu và nút Hủy/Lưu mục. Đầu biểu mẫu chọn một trong năm loại: Liên kết, Ghi chú, Tệp Drive, Công việc, Tài khoản. Các trường thay đổi theo loại:

- Trường chung: tiêu đề bắt buộc; danh mục, dự án, độ ưu tiên, thẻ phân cách bằng dấu phẩy; lựa chọn ghim và yêu thích.
- Liên kết: URL, nút lấy thông tin từ trang; nội dung hoặc ghi chú.
- Ghi chú: trình soạn Markdown có hai tab Viết/Xem trước và thanh công cụ đậm, nghiêng, tiêu đề, danh sách, checklist, mã.
- Tệp Drive: vùng kéo thả/chọn tệp, hiển thị tệp đã chọn; giới hạn hiển thị hiện tại là 20 MB. Tệp tải lên mới được đặt quyền bất kỳ ai có liên kết có thể xem và nhận xét sau khi backend cập nhật và triển khai.
- Công việc: hạn hoàn thành, trạng thái và nội dung/ghi chú.
- Tài khoản: tên đăng nhập/email, mật khẩu với nút hiện và tạo, mã khôi phục/2FA/ghi chú mật; cần xét trạng thái két khóa hoặc mở.

## 7. Chi tiết mục và két tài khoản

Hộp thoại chi tiết hiển thị tên, nội dung và các thao tác phù hợp. Liên kết có thể mở; ghi chú hiển thị Markdown và checklist; công việc có thông tin hạn và ghi chú; tệp có vùng xem trước ảnh/PDF hoặc khung xem Google Drive; tài khoản có phần thông tin nhạy cảm cần mở khóa. Trạng thái không có mạng, không xem trước được hoặc chưa có quyền cần được thể hiện rõ.

Hộp thoại két là cửa sổ nhỏ để nhập mật khẩu chính; khi thiết lập mới có thêm trường xác nhận. Giao diện cần phân biệt thiết lập, mở khóa, sai mật khẩu và trạng thái đã khóa, đồng thời không vô tình lộ thông tin nhạy cảm.

## 8. Quản lý danh mục và dự án

Một hộp thoại với hai tab Danh mục/Dự án. Có biểu mẫu tên, màu nhận diện, mô tả dự án khi phù hợp, nút thêm hoặc lưu sửa và hủy sửa. Phía dưới là danh sách các mục đã có cùng thao tác quản lý. Danh mục và dự án cũng xuất hiện trong sidebar và trong biểu mẫu tạo mục.

## 9. Cài đặt và kết nối

Hộp thoại lớn có bốn tab:

- **Kết nối API:** URL Google Apps Script Web App, token tùy chọn với nút hiện; kiểm tra kết nối, lưu và đồng bộ, tạo dữ liệu mẫu, xóa cache cục bộ; tạo liên kết mở nhanh trên thiết bị khác.
- **Sao lưu & Tự động:** sao lưu Google Sheet lên Drive; email nhận nhắc việc và các lựa chọn trigger; cập nhật trigger, gửi email thử; xuất JSON/CSV và nhập dữ liệu.
- **Chia sẻ & Bookmarklet:** nhập token chỉ xem, sao chép liên kết chỉ xem; hướng dẫn và sao chép bookmarklet lưu nhanh từ trang web.
- **Hướng dẫn cài đặt:** sơ đồ kiến trúc, các bước cấu hình Google Sheets/Apps Script/Drive và nút sao chép mã backend.

Ngoài ra có hộp thoại Nhật ký thay đổi, bảng lệnh nhanh mở bằng Ctrl+K, hộp thoại xác nhận thao tác và các thông báo ngắn sau thao tác.

## 10. Góc tiện ích

Hộp thoại gồm phần giới thiệu và các thẻ tiện ích:

- Đồng hồ và ngày hiện tại.
- Thời tiết: nhập thành phố, nút Xem, vùng kết quả/trạng thái và nguồn Open-Meteo.
- Bộ đếm tập trung mặc định 25 phút, có Bắt đầu và Đặt lại.
- Ghi chú nhanh dạng ô nhập; thông báo ghi chú chỉ lưu trên trình duyệt hiện tại, không đồng bộ.

## 11. Góc giải trí

Hộp thoại có phần mở đầu và hai nhóm thẻ. Nhóm chơi không cần mạng gồm cờ ca-rô 3×3 hai người, lật hình tìm 6 cặp và đoán số từ 1 đến 100; mỗi trò có trạng thái và nút bắt đầu lại. Nhóm cần Internet gồm ảnh cún ngẫu nhiên, ảnh cáo ngẫu nhiên, khám phá Pokémon và câu hỏi kiến thức. Các thẻ có nút tải nội dung, vùng ảnh/câu hỏi, trạng thái và ghi nguồn. Nên thiết kế thêm trạng thái đang tải, lỗi mạng, đáp án đúng/sai và kết thúc trò chơi.

## 12. Ngôn ngữ hình ảnh hiện tại

Giao diện cơ sở dùng nền sáng xám nhạt, bề mặt trắng, chữ xanh đen, điểm nhấn xanh dương; chế độ tối dùng nền xanh đen và chữ sáng. Màu trạng thái gồm xanh lá, cam và đỏ. Kiểu chữ chính là Plus Jakarta Sans, chữ đơn cách JetBrains Mono; nút, thẻ, ô nhập có góc bo và đường viền mảnh. Sidebar có chiều rộng cơ sở 264 px, topbar cao 60 px; đây là thông số hiện tại, không phải yêu cầu bắt buộc cho thiết kế mới. Một số khu vực chào, tiện ích và giải trí có phong cách trang trí riêng, icon và màu sắc nổi bật hơn.

## 13. Phạm vi bàn giao đề xuất cho chuyên gia

Đề nghị thiết kế các màn hình desktop và điện thoại, ở cả sáng và tối, tối thiểu gồm: danh sách (lưới/danh sách/bảng), dashboard, các trạng thái lọc/rỗng, biểu mẫu của năm loại mục, chi tiết mục và xem trước tệp, két tài khoản, quản lý danh mục/dự án, bốn tab cài đặt, tiện ích, giải trí, bảng lệnh và hộp thoại xác nhận. Bao gồm trạng thái tải, lỗi, ngoại tuyến, chỉ xem và đang đồng bộ; quy định hệ thống nút, ô nhập, màu, kiểu chữ, khoảng cách, icon, focus bàn phím và tương phản.

Thiết kế lại nên giữ rõ chức năng và phân biệt các hành động chính/phụ, đặc biệt đối với dữ liệu tài khoản, xóa, chia sẻ và đồng bộ. Cần làm rõ rằng tệp có liên kết có thể được người khác xem và nhận xét, còn chế độ chia sẻ ứng dụng chỉ xem là một chức năng riêng.

## 14. Tệp mã nguồn tham khảo

- `index.html`: cấu trúc các khu vực và hộp thoại.
- `style.css`: màu sắc, kiểu chữ, bố cục, chế độ tối và responsive.
- `app.js`: hiển thị dữ liệu, trạng thái, tìm kiếm, danh sách, biểu mẫu và tương tác chính.
- `utilities.js`, `entertainment.js`, `games.js`: tiện ích và giải trí.
- `Code.gs`: xử lý Google Apps Script, Google Sheets và Drive.

Repository: https://github.com/duongfjd/chat1
