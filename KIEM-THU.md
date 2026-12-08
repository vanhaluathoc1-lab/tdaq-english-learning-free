# Kết quả kiểm tra mã nguồn – TDAQ Kokoro FREE 3.1

## Đã kiểm tra tĩnh trong bản đóng gói
- Có `package.json`, Vite config, source worker và main module.
- `index.html` gọi `/src/main.js`; worker được Vite bundle qua `?worker`.
- Không còn `responsiveVoice`, Google Cloud TTS, `GOOGLE_TTS_API_KEY`, `/api/tts` hoặc Netlify Function.
- Danh sách voice UI chỉ có mã `af_*` và `am_*` của American English.
- TTS không fallback về `speechSynthesis` hoặc voice hệ điều hành.
- Có cache model qua Transformers.js Browser Cache/WASM cache và cache audio qua IndexedDB.
- Có xử lý queue/cancel, chia câu dài, timeout tải/tạo giọng, thử lưu persistent storage, WASM Q8 và unlock AudioContext khi chạm.
- Có dự phòng audio từ điển cho từ đơn khi và chỉ khi tên tệp ghi rõ US; không tự chọn audio không rõ accent.
- Build script tự sao chép ONNX WASM cùng version từ dependency npm vào website; đường dẫn runtime được cấu hình cùng origin.
- Có fallback từ WebAudio sang HTMLAudioElement nếu trình duyệt không giải mã được qua AudioContext.
- Service worker version đã tăng để ứng dụng nhận bản mới.

## Chưa thể xác nhận trong môi trường đóng gói này
- Chưa chạy `npm install`/`npm run build` thực tế do môi trường tạo file không có truy cập npm registry.
- Chưa có deploy Netlify của người dùng để kiểm tra cấu hình build.
- Chưa chạy thử trên thiết bị Android/iPhone/Windows/Mac thật.
- Chưa kiểm chứng tốc độ suy luận trên từng dòng điện thoại; phụ thuộc chip, RAM, trình duyệt và khả năng WebGPU/WASM.

## Checklist nghiệm thu sau Deploy
- [ ] Netlify build thành công, publish `dist`.
- [ ] Trang mở không có lỗi JS trong Console.
- [ ] Nhấn Tải giọng Mỹ lần đầu: mô hình tải và trạng thái Ready xuất hiện.
- [ ] Test Dog nghe được giọng Mỹ.
- [ ] Thử af_heart, af_bella, am_michael.
- [ ] Chạm từ từ vựng và Tap to listen.
- [ ] Đọc câu dài, đổi tốc độ, đọc lặp 3 lần.
- [ ] Nhấn từ khác khi đang đọc: âm thanh trước dừng, âm thanh mới phát.
- [ ] Refresh trang: model/audio dùng cache, không tải lại nếu cache còn.
- [ ] Thử trên Android Chrome và iPhone Safari.

Không đánh dấu đạt các hạng mục thiết bị thật trước khi kiểm tra thực tế.
