# Cài TMJ Studio lên máy riêng

Sau khi cài, cả nhóm mở công cụ bằng trình duyệt. Mọi khóa (Claude, ElevenLabs) nằm trên máy này, không nằm trong mã.

## Cần chuẩn bị

1. **Một máy chạy liên tục**, chọn một trong hai:
   - **Máy trong văn phòng** (Windows, Mac hoặc Linux), RAM từ 8 GB, ổ trống từ 20 GB. Chỉ người cùng mạng văn phòng mở được.
   - **Máy chủ thuê trên mạng** (VPS Ubuntu 24.04, 4 CPU, 8 GB RAM, ví dụ ở các nhà cung cấp cloud trong nước hoặc quốc tế). Mở được từ bất kỳ đâu.
2. **Docker**: máy văn phòng cài Docker Desktop (docker.com); VPS Ubuntu chạy `curl -fsSL https://get.docker.com | sh`.
3. **Các khóa**:
   - Claude: console.anthropic.com → API Keys → Create Key (cần nạp tiền vào tài khoản).
   - ElevenLabs: elevenlabs.io → Developers → API Keys. Khóa cần quyền Text to Speech và Speech to Text.

## Cài

1. Tải mã từ GitHub về máy (nút Code → Download ZIP, giải nén), hoặc `git clone <địa chỉ kho>`.
2. Trong thư mục mã, sao chép `.env.example` thành `.env`, mở bằng Notepad/TextEdit và điền mật khẩu vào app cùng các khóa.
3. Mở Terminal (Windows: PowerShell) trong thư mục đó và chạy:

   ```
   docker compose up -d
   ```

   Lần đầu mất 5–10 phút để tải và dựng.
4. Mở trình duyệt:
   - TMJ Studio: `http://localhost:8080/studio` (máy khác trong văn phòng: thay `localhost` bằng địa chỉ IP của máy cài).
   - App quản lý: `http://localhost:8080/`
   - Đăng nhập: tên `tmj`, mật khẩu là `TMJ_PASSWORD` trong `.env`.

Kiểm tra máy đã nhận khóa: chạy `docker compose logs tmj` và tìm dòng “Claude có · ElevenLabs có”. Nếu ghi “chưa”, xem lại file `.env`.

## Dùng hằng ngày

- Máy tự chạy lại sau khi khởi động lại (trừ khi tắt Docker).
- Dừng: `docker compose down`. Chạy lại: `docker compose up -d`.
- Đổi khóa: sửa `.env`, rồi `docker compose up -d`.
- Cập nhật bản mới: tải mã mới về cùng thư mục (giữ file `.env`), rồi `docker compose up -d --build`.
- Dữ liệu (bài, kịch bản, video) nằm trong ổ dữ liệu `tmj-data` của Docker, không mất khi cập nhật hay khởi động lại.
- Sao lưu dữ liệu: `docker run --rm -v tmj-factory_tmj-data:/data -v "$PWD":/backup ubuntu tar czf /backup/tmj-backup.tgz -C /data .`

## VPS trên mạng: bật HTTPS

Nếu cài trên VPS, nên có tên miền và HTTPS để mật khẩu không đi dạng chữ thường. Cách gọn nhất: trỏ tên miền về VPS và đặt Caddy phía trước (`caddy reverse-proxy --from tmj.tencongty.vn --to localhost:8080`), Caddy tự xin chứng chỉ.
