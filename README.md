# TMJ Lesson Factory

> **Cài lên máy riêng:** xem [CAI_DAT.md](CAI_DAT.md) (Docker, file `.env`, `docker compose up -d`).

Ứng dụng sản xuất bài học: web app cho Product, chuyên gia, biên tập, người kiểm căn cứ, cộng với máy chủ tự chạy các bước máy thật (Claude soát và viết, ElevenLabs tạo giọng, dựng MP4, sách nói MP3, ebook DOCX/PDF).

**Một lõi, ba nơi chạy.** `app.html` chứa toàn bộ quy trình (mục 1–10: trạng thái, chuẩn hóa số, soát phiếu, Bản gốc, kịch bản, 19 phép kiểm, vẽ cảnh) và giao diện. Nó chạy được: (1) mở thẳng trong trình duyệt hoặc trên claude.ai như bản thử, (2) qua máy chủ `server.js` như ứng dụng thật, (3) qua bộ lệnh `factory.js`. Sửa quy tắc ở `app.html` thì cả ba cùng đổi.

## Luồng làm việc

Mặc định là **luồng demo** (đổi ở Cấu hình › Luồng làm việc):

1. **Nhập khóa học** (trang Khóa học): dán cây khóa → khóa con → bài, dạng dàn ý (“-” khóa con, “--” bài) hoặc bảng Khóa | Khóa con | Bài | Câu hỏi chính. Mỗi khóa con là một buổi record.
2. **Gửi record theo khóa con**: bản chép lời của buổi đàm thoại giữa Product và chuyên gia (Lấy từ Fireflies, dán, hoặc file .txt), kèm file tiếng sạch nếu có. Bấm **Tách theo bài**: máy chia bản chép lời thành từng bài (Claude nếu có khóa, không thì theo câu chuyển bài như “giờ mình sang bài 2”). Kiểm tra, sửa mốc nếu cần, **Xác nhận và gửi cho máy**.
3. **Máy viết kịch bản demo** cho từng bài: rút ý từ phần đàm thoại (câu hỏi chính, sai lầm hay gặp, 3 ý chính, cách làm, case, khi nào không áp dụng), lập Bản gốc, viết kịch bản video theo cảnh.
4. **Anh duyệt kịch bản demo** (một lần duyệt): sửa thẳng từng câu, **Duyệt, dựng video demo**, hoặc **Yêu cầu viết lại** kèm ghi chú (ghi chú được đưa vào lời nhắc cho Claude). Bài nào cần chuyên gia kiểm kiến thức thì bấm **Gửi chuyên gia xem Bản gốc**.
5. **Máy dựng video demo**: tạo giọng, dựng MP4, kiểm tra tự động. Anh xem trong tab Xem video. Luồng demo không tạo sách nói (tốn ký tự giọng); bật lại bằng `makeAudiobook` trong config hoặc dùng luồng đầy đủ.

Lưu ý: ở luồng demo, Bản gốc được khóa tự động, **chưa qua chuyên gia duyệt** (nhật ký ghi rõ). Đặc tả gốc yêu cầu chuyên gia duyệt kiến thức; luồng **đầy đủ** giữ nguyên phiếu chuyên gia, 3 cổng duyệt, sách nói, ebook.

## Thương hiệu

Mặc định có SaleMind (SM) và Tax Academy (TA). Thêm thương hiệu mới ở **Cấu hình › Thương hiệu** trong app quản lý, hoặc nút **+ Thêm thương hiệu** trong hộp “Khóa mới” của TMJ Studio. Mỗi thương hiệu có:

- tên và mã viết tắt 2–4 chữ (mã bài có dạng `HR-81.01-B1`);
- đối tượng học mặc định;
- mascot: chọn mascot có sẵn hoặc tạo mascot mới (dùng hình tạm), kèm trang phục;
- loại nội dung: thông thường, hoặc thuế/pháp lý (áp quy tắc như Tax: không đọc số, cần căn cứ pháp luật, thẻ Tax Update).

Thương hiệu lưu trong cấu hình chung (`config` trên máy chủ). Chỉ xóa được thương hiệu chưa có bài nào.

## TMJ Studio: công cụ riêng từ record tới video

`tool.html` (mở ở `http://<máy chủ>/studio`) là công cụ chỉ làm một việc: biến record thành video, theo cấu trúc **Khóa → Module → Bài** (mỗi module khoảng 3 bài, mỗi bài 10–15 phút; độ dài đặt theo từng khóa).

- **Khóa mới**: tên khóa, chuyên gia, thương hiệu, độ dài mỗi bài, và dàn ý (dòng không gạch là module, dòng có “-” là bài). Mã tự đặt: khóa `SM-81`, module `SM-81.01`, bài `SM-81.01-B1`.
- Mỗi **module** là một buổi đàm thoại với chuyên gia và đi qua 5 bước trên một màn hình:

1. **Bài trong module**: tên module, danh sách bài theo thứ tự sẽ nói.
2. **Ghi âm và bản chép lời**: tải file ghi âm, máy chuyển thành chữ bằng ElevenLabs (`scribe_v1`, tiếng Việt, phân biệt người nói); hoặc Fireflies, file .txt, dán tay.
3. **Tách theo bài**: máy chia bản chép lời theo bài; sửa mốc nếu cần, rồi xác nhận.
4. **Duyệt kịch bản**: sửa từng câu, duyệt từng bài hoặc cả module, hoặc yêu cầu viết lại. Độ dài mục tiêu được đưa vào lời nhắc cho Claude; không có khóa Claude thì kịch bản theo quy tắc chỉ khoảng 2–3 phút và công cụ hiện cảnh báo “Ngắn hơn mục tiêu”.
5. **Video**: xem MP4, tải MP4, phụ đề SRT, video không nhạc cho CapCut.

Công cụ dùng chung lõi, máy chủ và dữ liệu với app quản lý: bài tạo ở đây cũng hiện bên app. Sửa giao diện ở `tool-src.html`, rồi chạy `node build-tool.js` để ghép lõi từ `app.html` vào `tool.html` (chạy lại cả khi sửa `app.html`).

## Chạy máy chủ (dùng thật)

```bash
npm install
```

```bash
PORT=8080 FACTORY_DIR=./data ELEVENLABS_API_KEY=... ANTHROPIC_API_KEY=... node server.js
```

Mở `http://<máy-chủ>:8080`. Lần đầu dữ liệu trống: vào **Bài học › Nạp 6 bài mẫu**, hoặc giao bài mới.

Khi chạy qua máy chủ:
- **Dữ liệu dùng chung**: lưu ở `FACTORY_DIR/lessons/{mã bài}/` (đúng cấu trúc đặc tả 9.4). Mọi người mở trang thấy cùng tiến độ, cập nhật trực tiếp không cần tải lại.
- **Máy tự chạy thật**: một tiến trình nền lấy lần lượt từng bài đang ở bước máy và chạy đúng lệnh `factory` tương ứng trong tiến trình con (soát phiếu, Bản gốc, kịch bản, tạo giọng, dựng, kiểm tra). Trang hiện “Máy chủ đang làm”, tiến độ dựng theo khung hình, và thứ tự trong hàng đợi. Bước lỗi thì dừng, ghi lý do, có nút “Thử lại”; không lặp lại mãi.
- **File thật**: Cổng 3 phát video MP4 thật (tua được, mặc định 1,5×), nghe sách nói MP3 thật; tab Thành phẩm tải MP4, MP3, DOCX, PDF, SRT và gói bàn giao.
- **Record**: tải file tiếng lên máy chủ (đo độ to, tìm đoạn Insight); nút “Lấy từ Fireflies” khi có khóa.
- **Giọng**: các nút “Nghe thử” đọc bằng giọng thật qua máy chủ (ElevenLabs nếu mascot hoặc chuyên gia có mã giọng); tạo giọng nhân bản gửi thật lên ElevenLabs (cần văn bản đồng ý, gói có nhân bản giọng).
- Bài làm trước đó ở bản thử (giọng và video chỉ ước tính) được máy chủ tạo giọng và dựng lại thật khi tới bước máy.

| Biến môi trường | Dùng cho |
|---|---|
| `PORT`, `FACTORY_DIR` | Cổng (mặc định 8080), thư mục dữ liệu (mặc định `./data`) |
| `TMJ_PASSWORD` | Bật mật khẩu chung cho cả trang (Basic Auth). Nên đặt khi đưa lên Internet. |
| `ANTHROPIC_API_KEY` | Claude soát phiếu, lập Bản gốc, viết kịch bản. Thiếu thì dùng bộ quy tắc. |
| `ELEVENLABS_API_KEY` | Giọng đọc và giọng nhân bản |
| `FIREFLIES_API_KEY` | Bản chép lời theo mã bài |
| `PUBLISH_WEBHOOK_URL`, `PUBLISH_WEBHOOK_TOKEN` | Đẩy bài sang nền tảng học khi xuất bản |

Chất lượng dựng chọn ở **Cấu hình**: bản nháp 960×540 15 fps (khoảng 1 phút cho bài 4 phút trên máy thử) hoặc bản chính 1920×1080 30 fps (lâu hơn nhiều).

### Bằng Docker

```bash
docker build -t tmj-factory .
```

```bash
docker run -d -p 8080:8080 -v tmj-data:/data -e TMJ_PASSWORD=... -e ELEVENLABS_API_KEY=... -e ANTHROPIC_API_KEY=... tmj-factory
```

Dockerfile dùng ảnh Playwright 1.63.0 (có sẵn Node và Chromium) và cài thêm ffmpeg, pandoc, espeak-ng. Chưa build thử Docker trên máy thử.

### Giới hạn hiện tại

- Chưa có đăng nhập theo từng người: ai vào trang cũng chọn được mọi vai (chỉ có mật khẩu chung). Tên người duyệt ghi vào nhật ký theo vai đang chọn.
- Máy chạy lần lượt từng bài một. Dựng video dùng 4 luồng; muốn nhanh hơn cần máy nhiều nhân hơn.
- Khi máy đang xử lý một bài, mọi thay đổi bài đó bị từ chối vài giây (trang báo “thử lại sau”).

## Bộ lệnh `factory`

### Cài

Cần Node 20+, ffmpeg, Playwright (Chromium), pandoc (cho DOCX). Có thể thêm espeak-ng nếu muốn thử khi chưa có khóa giọng.

```bash
npm install
```

```bash
node factory.js selftest
```

`selftest` chạy trọn dây chuyền trên bài mẫu SM-05.01-B2 trong một thư mục tạm: duyệt Cổng 2, tạo giọng (espeak), dựng bản nháp, kiểm tra. Trên máy thử, cả lượt mất khoảng 1 phút.

## Khóa và cấu hình (biến môi trường, không ghi vào code)

| Biến | Dùng cho |
|---|---|
| `ANTHROPIC_API_KEY` (hoặc `ant auth login`) | Lõi AI: soát phiếu, Bản gốc, kịch bản. Thiếu thì dùng bộ quy tắc. Model mặc định `claude-opus-5-5`, đổi bằng `CLAUDE_MODEL`. |
| `FIREFLIES_API_KEY` | `factory record <id> --fireflies`: lấy bản chép lời có tên chứa mã bài |
| `ELEVENLABS_API_KEY`, `ELEVENLABS_MODEL` | Giọng ElevenLabs (mascot.provider = elevenlabs). Model mặc định `eleven_flash_v2_5` vì `eleven_multilingual_v2` không nhận tiếng Việt. Khóa cần quyền Text to Speech. |
| `VBEE_API_TOKEN`, `VBEE_APP_ID`, `VBEE_API_URL`, `VBEE_CALLBACK_URL` | Giọng Vbee (mascot.provider = vbee) |
| `PIPER_MODEL`, `PIPER_BIN` | Giọng Piper chạy cục bộ, miễn phí, rõ hơn espeak nhiều. `PIPER_MODEL` là file `.onnx` giọng tiếng Việt (ví dụ `vi_VN-vais1000-medium.onnx` trong kho rhasspy/piper-voices trên Hugging Face, tải kèm file `.onnx.json`). Có biến này thì Piper thay espeak. |
| `VOICE_PROVIDER` | Ép nhà cung cấp: `elevenlabs`, `vbee`, `piper` hoặc `espeak` |
| `PUBLISH_WEBHOOK_URL`, `PUBLISH_WEBHOOK_TOKEN` | Bước 10 gửi manifest lên nền tảng học |
| `FACTORY_DIR` | Thư mục dữ liệu (mặc định: thư mục đang đứng) |

Trong `config/factory.json`: mascot (tên, giọng, tốc độ, đã có bộ vẽ chính thức chưa), từ cấm, phát âm, đơn giá giọng (`price`, đồng/1.000 ký tự), nhãn `aiLabel`, `musicFile` (nhạc nền có giấy phép; có thì tự giảm khi có lời). Ô nào để trống thì lệnh dùng giá trị tạm và in cảnh báo [CẦN ĐIỀN], không dừng.

## Quy trình làm việc với web app

1. Product, chuyên gia, biên tập làm việc trên web app (giao bài, phiếu, Cổng 1, Cổng 2, Cổng 3).
2. Web app: Cấu hình → Xuất toàn bộ (.json). Máy chủ: `node factory.js import file.json`.
3. Máy chủ chạy các bước máy, ví dụ `node factory.js run --status scripts_approved` (tạo giọng → dựng → kiểm tra, dừng ở Cổng 3).
4. `node factory.js export` rồi nhập lại vào web app (Cấu hình → Nhập từ .json) để Product xem lần cuối.

Ai quen dòng lệnh thì duyệt luôn ở đây: `factory approve <id> --gate 2 --by "Tên"`. Đó vẫn là người duyệt, tên được ghi vào nhật ký. Lệnh không bao giờ tự duyệt. Cổng 1 từ chối nếu còn mâu thuẫn chưa chọn hoặc bài Tax thiếu căn cứ. Cổng 2 từ chối nếu kịch bản còn lỗi chặn.

## Các lệnh (mục 9.5)

```
factory init [--samples]
factory status
factory import <app-export.json> | export [file.json]
factory check-intake <id|--module X>
factory record <id> --transcript f.txt|--fireflies [--audio f.wav] [--insight 11:05-12:40]
factory build-master <id>
factory approve <id> --gate 1|2|3 --by "Tên"
factory write-scripts <id>
factory voice <id> [--estimate]
factory render <id> [--draft] [--workers 4]
factory qa <id> [--all]
factory publish <id>
factory run --status X [--until Y]
```

## Mỗi bước tạo ra gì (lessons/{id}/, mục 9.4)

- **record**: chép file tiếng vào `record/`, đo LUFS, đỉnh, nền ồn, tần số mẫu; tìm đoạn Insight (khúc nói liền 45–150 giây cuối bài); cảnh báo nếu câu đầu chưa đọc mã bài.
- **voice**: với giọng cục bộ (espeak, Piper), mỗi câu được cắt khoảng lặng đầu và cuối rồi chỉnh về 225 tiếng/phút; giữa hai câu nghỉ 0,45 giây. Mỗi câu một file trong `voice/`, lưu đệm theo nội dung (câu không đổi thì không tạo lại, không tốn tiền). Đoạn giọng thật chuyên gia cắt từ file record. Ghép theo mốc thời gian, chuẩn hóa về −16 LUFS, đỉnh ≤ −2 dBTP. Ghi `timings.json` và `envelope.json` (âm lượng 30 lần/giây để khớp miệng).
- **render**: `build/video.mp4` (1920×1080, 30 fps, H.264 + AAC; `--draft` là 960×540, 15 fps), `audio.mp3` (sách nói theo kịch bản riêng, có khoảng nghỉ và câu hỏi tự ngẫm), `ebook.docx` (pandoc), `ebook.pdf`, `subs.srt`, và `handoff/` (video không nhạc, giọng, phụ đề, kịch bản cảnh) cho người dựng CapCut. Hình vẽ bằng đúng hàm vẽ cảnh của web app, chụp bằng Playwright theo 4 luồng song song.
- **qa**: 19 phép kiểm mục 6, độ to đo thật trên file MP4 đã mã hóa. Có lỗi chặn thì bài lùi về bước dựng.
- **publish**: chép `build/` vào `archive/{id}/v{bản gốc}/` kèm `manifest.json`, gửi webhook nếu có.

## Đã thử và chưa thử

- **Đã chạy thật trên máy thử:** lõi quy tắc, espeak-ng (giọng máy đọc thanh điệu kém, chỉ để thử dây chuyền, không dùng làm sản phẩm), ghép và chuẩn hóa tiếng, dựng MP4, sách nói MP3, DOCX, PDF, SRT, kiểm tra. File kết quả mẫu nằm trong `samples/`.
- **Viết theo tài liệu API nhưng chưa gọi thật** vì chưa có khóa: Claude API, ElevenLabs, Vbee, Fireflies, webhook nền tảng. Piper đã cài và nối vào code nhưng chưa tải được file giọng tiếng Việt nên chưa nghe thử. Phần Vbee ít chắc nhất, nên địa chỉ và cách lấy kết quả đổi được bằng biến môi trường. Lần đầu có khóa, nên chạy thử một bài trước khi chạy hàng loạt.
- **Mascot vẫn là hình tạm**, lấy từ code demo. Khi có bộ SVG tách lớp của họa sĩ, thay hàm `mascot()` và các đạo cụ trong `app.html`; lệnh `factory` tự dùng hình mới.

## Giọng chuyên gia 100% (giọng nhân bản)

Ở chế độ này, giọng nhân bản của chính chuyên gia đọc toàn bài (video và sách nói); đoạn Insight vẫn là ghi âm thật. Mascot vẫn là hình minh họa.

1. Ký văn bản đồng ý với chuyên gia: cho TMJ nhân bản và dùng giọng, phạm vi, thời hạn (đặc tả mục 12).
2. Thêm chuyên gia và ghi nhận văn bản đồng ý, trên web app (Mascot & thư viện › Chuyên gia và giọng nhân bản) hoặc bằng lệnh:
   ```bash
   node factory.js expert add "Nguyễn Văn An"
   node factory.js expert set nguyen_van_an --consent yes --consent-date 2026-12-09 --consent-scope "Bài học SaleMind, 3 năm"
   ```
3. Tạo giọng nhân bản, chọn một trong hai cách:
   - **Nhân bản nhanh bằng lệnh:** `node factory.js clone-voice nguyen_van_an`. Lệnh lấy đoạn Insight trong các bài record của chuyên gia (chỉ chuyên gia nói, không lẫn người dẫn), hoặc file riêng qua `--audio a.wav,b.wav`, rồi gửi lên ElevenLabs và tự lưu mã giọng. Cần gói ElevenLabs có nhân bản giọng và khóa có quyền tạo giọng (Voices: write).
   - **Nhân bản chuyên nghiệp** (giống người thật nhất, nên dùng cho tiếng Việt): làm trên elevenlabs.io › Voices › Add voice. Cần 30 phút tới vài giờ ghi âm sạch, và chuyên gia tự đọc câu xác minh. Xong thì dán mã giọng vào web app, hoặc chạy `factory expert set <id> --voice-id <mã>`.
4. Gắn chuyên gia cho từng bài: `node factory.js set-expert SM-06.02-B1 nguyen_van_an` (hoặc chọn ở ô “Chuyên gia” trong trang bài).
5. Bật chế độ: `node factory.js voice-mode expert_clone` (hoặc Cấu hình › Giọng đọc bài).

Bước tạo giọng và bước xuất bản bị chặn nếu bài chưa gắn chuyên gia, chuyên gia chưa có mã giọng, chưa có văn bản đồng ý, hoặc nhãn không nói rõ là giọng nhân bản. Nhãn mặc định “Giọng nhân bản AI của chuyên gia {name}” hiện trên khung hình, trong thông tin file MP4/MP3, và trong gói bàn giao.

Model ElevenLabs đặt bằng `ELEVENLABS_MODEL` (mặc định `eleven_flash_v2_5`; có thể thử `eleven_v3`). Nên nghe so sánh hai model trên giọng nhân bản trước khi chạy hàng loạt.
