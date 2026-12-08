# Nhật ký cập nhật

## 3.1.0 – Kokoro US TTS (FREE)
- Thay TTS hệ điều hành/từ điển làm nguồn phát chính bằng Kokoro chạy trên thiết bị.
- Chỉ cung cấp voice ID American English; bỏ lựa chọn UK.
- Chuyển tổng hợp âm thanh sang Web Worker để không chặn giao diện.
- Chuẩn hóa sang WASM Q8 theo hướng dẫn chính thức Kokoro.js, giảm biến số tương thích WebGPU trên thiết bị di động.
- Bật Cache API cho mô hình/runtime; IndexedDB cho audio đã tạo.
- Thêm nút tải mô hình, tiến độ tải, trạng thái runtime và danh sách 20 voice American English (11 nữ, 9 nam).
- Tự phục vụ tài nguyên ONNX WASM từ cùng website; giới hạn 1 luồng để tương thích tốt hơn với Safari/iOS và host không bật cross-origin isolation.
- Bổ sung fallback phát HTMLAudioElement khi Web Audio không giải mã được, giới hạn RAM cache, xử lý hủy phát và lỗi vòng lặp đọc.
- Không còn Google Cloud TTS, API Key, Cloud Billing, Netlify Function hoặc TTS endpoint.
- Sửa IPA một số mục từ điển cục bộ sang General American; không lấy bừa IPA nếu nguồn không xác định vùng Mỹ.
- Chuyển Netlify sang build Vite từ GitHub, publish `dist`.

- Bổ sung thời hạn chờ tải mô hình/tạo âm thanh, yêu cầu lưu trữ bền vững khi trình duyệt hỗ trợ và tự khởi tạo lại worker sau lỗi.
- Bổ sung dự phòng cho từ đơn chỉ khi URL audio của từ điển ghi rõ nhãn US; không lấy ngẫu nhiên tệp UK/AU. Trạng thái thông báo rõ nguồn audio dự phòng.
- Tăng phiên bản app shell để tránh giữ bản JavaScript cũ trong cache.
- Đưa tài nguyên ONNX WASM vào thư mục theo phiên bản runtime; bỏ cache Service Worker cho `/ort/` để tránh dùng tệp WASM không khớp bundle sau lần cập nhật.
