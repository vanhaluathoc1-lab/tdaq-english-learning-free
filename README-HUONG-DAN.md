# TDAQ English Learning – Kokoro US English (FREE)

## Mục tiêu phiên bản 3.1

- Giữ lại nội dung, khu vực Kids, khu vực học sinh/người lớn, bài học, trò chơi, bảng điểm và các tiện ích hiện có.
- Thay lõi âm thanh cũ bằng Kokoro TTS chạy trực tiếp trên thiết bị người học.
- Chỉ cung cấp các voice ID English (US) của mô hình Kokoro; không tự chuyển sang UK voice hoặc voice hệ điều hành khi mô hình lỗi. Đây là giọng American English của mô hình, không phải cam kết mọi voice có cùng vùng giọng địa phương hoặc độ giống người bản ngữ.
- Không dùng Google Cloud TTS, không cần API Key, không cần Google Cloud Billing, không có phí TTS theo lượt đọc.
- Tạo âm thanh tại chỗ trong Web Worker để không chặn giao diện khi suy luận.
- Dùng WASM Q8 theo đúng cấu hình khởi động chính thức được Kokoro.js khuyến nghị cho mô hình Q8; không cần WebGPU.
- Tự lưu mô hình vào Browser Cache của Transformers.js và lưu audio đã tạo vào IndexedDB.
- Tự động tải mô hình khi người học phát âm lần đầu; không còn yêu cầu người dùng bấm nút tải giọng riêng.
- Có thông báo tiến độ, lựa chọn giọng Mỹ và kiểm tra âm thanh.

## Giới hạn chi phí và kết nối

- Kokoro model weights ONNX Q8 có kích thước khoảng 92.4 MB theo trang model. Các tệp tokenizer/voice/runtime bổ sung có thể làm tổng tải lần đầu lớn hơn; giao diện báo khoảng 90–120 MB để người học chuẩn bị.
- Người học nên tải mô hình lần đầu qua Wi-Fi. Không có phí Google Cloud hoặc khoản phí API TTS; nhà mạng vẫn có thể tính cước dữ liệu di động theo gói Internet của người dùng.
- Model và giọng được tải từ Hugging Face Hub công khai. Lần đầu cần Internet. Sau khi trình duyệt cache thành công, các lần tiếp theo thường không cần tải lại toàn bộ; trình duyệt/hệ điều hành vẫn có quyền xóa cache khi thiếu dung lượng hoặc khi người dùng xóa dữ liệu duyệt web.
- Netlify Free hiện công bố 300 credits/tháng với hard limit; khi hết credits, site tạm dừng đến kỳ tiếp theo, không tự động nạp thêm ở gói Free. GitHub Free hỗ trợ repository private. Hạn mức/điều kiện có thể thay đổi theo chính sách nhà cung cấp nên cần xem trang Pricing hiện hành. Không có phần backend TTS hoặc biến thanh toán.
- Chi phí TTS theo lượt đọc bằng Kokoro là 0 vì mô hình chạy tại máy người học. Tuy nhiên, tải mô hình tiêu thụ dữ liệu Internet (khoảng 90–120 MB lần đầu) và nhà mạng có thể tính cước theo gói dữ liệu; bản thân hosting vẫn chịu quota của nhà cung cấp.
- Nếu thiết bị quá cũ, thiếu RAM hoặc trình duyệt không hỗ trợ WASM SIMD, AI TTS có thể không chạy. Ứng dụng báo lỗi thay vì phát một giọng không rõ vùng miền. Với từ đơn, ứng dụng chỉ thử audio dự phòng khi tên tệp từ điển ghi rõ US; nguồn này không có cho mọi từ và không bảo đảm cùng người đọc/giới tính đã chọn. Bài học và các chức năng khác vẫn dùng được.

## Giọng American English có sẵn

- Nữ Mỹ: `af_heart`, `af_alloy`, `af_aoede`, `af_bella`, `af_jessica`, `af_kore`, `af_nicole`, `af_nova`, `af_river`, `af_sarah`, `af_sky`.
- Nam Mỹ: `am_adam`, `am_echo`, `am_eric`, `am_fenrir`, `am_liam`, `am_michael`, `am_onyx`, `am_puck`, `am_santa`.

Đây là voice ID được Kokoro.js phân loại là American English. Nên nghe thử `af_heart`, `af_bella` và `am_michael` trên thiết bị mục tiêu trước khi chốt giọng mặc định. Không nên mô tả cả 20 voice là một giọng General American đồng nhất.

## Triển khai Netlify miễn phí

Dự án dùng Vite để đóng gói module và Web Worker nên **không triển khai bằng cách kéo riêng index.html hoặc folder source thẳng vào Netlify Drop**.

1. Giải nén ZIP.
2. Tạo repository GitHub mới, nên đặt Private.
3. Đưa toàn bộ nội dung thư mục dự án lên thư mục gốc repository: `index.html`, `package.json`, `vite.config.js`, `src/`, `public/`, `netlify.toml`.
4. Mở Netlify → Add new project → Import an existing project → GitHub → chọn repository.
5. Build command: `npm run build`.
6. Publish directory: `dist`.
7. Node version được chỉ định trong `netlify.toml` là 22.
8. Deploy. Không tạo Environment Variables, không nhập Google API Key, không liên kết Google Billing.

Mỗi lần sửa source hoặc bài học rồi commit lên GitHub, Netlify tự build và triển khai lại.

## Cách người học dùng âm thanh

1. Mở ứng dụng bằng Chrome/Edge mới trên máy tính, Chrome trên Android hoặc Safari mới trên iPhone/iPad.
2. Chạm bất kỳ nút nghe từ/câu nào. Ứng dụng tự tải mô hình Kokoro lần đầu trong nền; không cần tải tệp giọng, cài tiện ích hoặc bấm nút chuẩn bị riêng. Nên dùng Wi-Fi và chờ tiến độ hoàn tất.
3. Có thể nhấn **Test "Dog"** để nghe thử sau khi bộ máy sẵn sàng.
4. Chọn giọng Mỹ nữ/nam và tốc độ đọc.
5. Chạm từ vựng, nút Tap to listen hoặc chọn cụm từ để phát âm.
6. Mô hình và audio được lưu trong bộ nhớ trình duyệt khi trình duyệt cho phép; lần sau thường không cần tải lại toàn bộ.
7. Nếu thiết bị không chạy được Kokoro, ứng dụng thử giọng hệ thống có nhãn `en-US` nếu có. Giọng dự phòng có thể khác nhau giữa các thiết bị và không đồng nhất với Kokoro.

Trên iPhone/iPad, Safari phải còn mở/được phép phát âm thanh. Tắt chế độ im lặng nếu thiết bị đang chặn tiếng media; nhấn phát âm thanh trực tiếp từ trang. Không thể cam kết chạy nhanh trên mọi mẫu iPhone cũ.

## Kiểm tra kỹ thuật

- `scripts/copy-ort-wasm.mjs`: trong bước build, tìm đúng phiên bản `onnxruntime-web` đã cài và chép hai tài nguyên WASM cần thiết vào `public/ort/<phiên-bản-onnxruntime-web>/`. Build sẽ dừng nếu thiếu tệp, tránh deploy một bản giao diện không có runtime.
- `src/tts.worker.js`: tải mô hình Kokoro Q8 bằng WASM trong worker; runtime WASM được phục vụ từ chính website trong thư mục có số phiên bản riêng để tránh dùng nhầm tệp runtime cũ sau khi nâng cấp.
- `src/main.js`: điều khiển worker, cache audio, quản lý phát âm, unlock AudioContext trong thao tác chạm để giảm lỗi autoplay của Safari.
- `public/sw.js`: cập nhật app shell; không cố cache trực tiếp mô hình Hugging Face trong app shell.
- `data/lesson-updates.json`: cập nhật nội dung bài học.

## Kiểm tra trước khi đưa vào sử dụng chính thức

- Build Netlify phải thành công.
- Kiểm tra tải mô hình lần đầu qua Wi-Fi.
- Kiểm tra Chrome Windows/Edge, Android Chrome, iPhone Safari.
- Kiểm tra từng giọng Mỹ, câu dài, lặp 3 lần, dừng giữa chừng, đổi giọng khi đang phát.
- Tắt mạng sau lần tải thành công để kiểm tra cache; lưu ý browser storage không phải lưu trữ vĩnh viễn tuyệt đối.

Chưa thể xác nhận kết quả thiết bị thật chỉ bằng việc kiểm tra mã nguồn. Cần thực hiện checklist trên trước khi thay bản đang hoạt động.

## Phương án dự phòng và thời gian chờ

- Nếu Kokoro không khởi tạo được, ứng dụng chỉ thử tra audio từ điển cho từ đơn khi URL tệp ghi rõ `US` (ví dụ tên tệp kết thúc bằng `-us.mp3`). Không lấy audio đầu tiên bất kể accent.
- Audio dự phòng này không bảo đảm cùng voice hoặc giới tính bạn đã chọn; giao diện ghi rõ nguồn để người học nhận biết. Câu và cụm từ không có nguồn audio US xác minh sẽ báo lỗi thay vì phát giọng khác.
- Tải mô hình và tổng hợp âm thanh có giới hạn thời gian chờ. Có nút thử lại sau khi kiểm tra Wi-Fi/trình duyệt.
