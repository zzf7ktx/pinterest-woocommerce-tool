# Pinterest WooCommerce Tool

Web app giúp kết nối Pinterest với nhiều WooCommerce store và tự động pin sản phẩm theo lịch random.

## Tính năng đã có

1. Login/Kết nối
- Kết nối 1 tài khoản Pinterest (qua access token API).
- Mỗi tài khoản Pinterest có thể kết nối nhiều store WooCommerce.

2. Tự động tạo board + pin
- Sync toàn bộ category và product từ WooCommerce.
- Nếu chưa có board thì tự tạo board tương ứng với category.
- Load sản phẩm trong store và cho phép tick chọn sản phẩm muốn pin.
- Sản phẩm đã pin sẽ tự động bị bỏ qua.
- Scheduler pin ngẫu nhiên mỗi 40-120 phút (cấu hình được min/max).
- Nội dung pin:
	- Title: tên sản phẩm
	- Ảnh: ảnh chính sản phẩm
	- Link: product permalink
	- Board: category tương ứng
	- Description: mô tả sản phẩm đã truncate theo giới hạn

3. Log/Báo cáo
- Theo dõi link pin mới nhất.
- Theo dõi link product được pin mới nhất.
- Thống kê: tổng số sản phẩm, đã pin, chưa pin.
- Log các hành động sync/pin/lỗi theo từng store.

## Kiến trúc

- Backend: Node.js + Express
- Database: SQLite (better-sqlite3)
- Frontend: static HTML/CSS/JS

## Cài đặt

```bash
npm install
cp .env.example .env
npm run dev
```

Mở trình duyệt: `http://localhost:3000`

## Pinterest access token

App hiện dùng access token trực tiếp để gọi Pinterest API v5.

Bạn cần tạo app trên Pinterest Developer và lấy token có quyền:
- đọc board
- tạo board
- tạo pin

## Quy trình sử dụng

1. Nhập Pinterest access token và lưu tài khoản.
2. Kết nối WooCommerce store (base URL, consumer key/secret).
3. Bấm Sync sản phẩm.
4. Bấm Sync board để tạo map category -> board.
5. Tick sản phẩm muốn pin, bật job và lưu cấu hình.
6. Theo dõi report + logs.

## API chính

- `POST /api/pinterest-accounts`
- `GET /api/pinterest-accounts`
- `POST /api/stores`
- `GET /api/stores?accountId={id}`
- `POST /api/stores/:storeId/sync-products`
- `POST /api/stores/:storeId/sync-boards`
- `GET /api/stores/:storeId/products`
- `POST /api/stores/:storeId/pin-now`
- `GET /api/stores/:storeId/job`
- `POST /api/stores/:storeId/job`
- `GET /api/stores/:storeId/report`
- `GET /api/stores/:storeId/logs`

## Lưu ý triển khai thực tế

- Nên mã hóa token/secret khi lưu DB (hiện đang lưu plain text để đơn giản demo).
- Nên thêm user auth cho web admin trước khi deploy public.
- Nên thêm retry/backoff cho Pinterest/WooCommerce API khi rate limit.