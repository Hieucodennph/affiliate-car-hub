# AutoDeal Viet - Affiliate Hub CMS

Affiliate hub cho ngach xe co: cham soc xe, phu kien o to, phu kien xe may va dung cu garage. Du an gom public landing page, catalog san pham, blog, compare, tracking click/view va admin CMS.

## 1. Chay local

Yeu cau: Node.js 18+.

```powershell
cd "C:\Users\nt738\OneDrive\Documents\Landing Page"
npm start
```

Mo:

- Public: `http://localhost:3000`
- Admin: `http://localhost:3000/admin/login`
- Landing mau: `http://localhost:3000/landing/combo-cham-xe-va-phu-kien-o-to`

Tai khoan demo:

```text
admin / admin123
```

## 2. Chuc nang da co

- Public: home, product listing, product detail, categories, deals, compare, blog, campaign landing.
- Admin: dashboard, products, categories, tags, articles, landings, media, analytics, settings.
- Them san pham nhanh tu link affiliate/link san pham.
- Tracking: view/click theo product, landing, CTA position, marketplace, UTM source.
- SEO co ban: meta title/description, Open Graph, sitemap, robots.
- Bao mat co ban: password hash PBKDF2, login rate limit, security headers, route admin bao ve.

## 3. Them san pham dung logic moi

Vao `Admin -> San pham`.

### Cach 1: Nhap 4 thong tin

1. Bam `Them thu cong`.
2. Nhap 4 truong chinh:
   - Ten san pham.
   - Link affiliate hoac link san pham.
   - Gia hien tai.
   - Anh san pham.
3. Anh co the nhap bang URL, chon file tu may, hoac paste truc tiep vao form bang `Ctrl+V`.
4. Bam luu. Backend tu hoan thien cac phan con lai: marketplace, danh muc, slug, SKU, CTA, mo ta, loi ich, thong so co ban, uu/nhuoc diem, FAQ, SEO title/meta.
5. Mac dinh nen de `draft`, kiem tra lai thong tin roi moi doi sang `published`.

### Cach 2: Tu dong tu link

1. Dan link vao o `Tao nhanh tu link`.
2. Backend se co gang truy cap link thuc te de doc metadata cong khai nhu `og:title`, `og:image`, `description` va gia neu trang co khai bao.
3. Neu san chan bot/CORS/khong co metadata, he thong van tao product `draft` theo link va tu dien cac block noi dung an toan.
4. Admin kiem tra lai gia, anh, thong so, dong xe phu hop va chinh sach shop truoc khi publish.

Nguyen tac noi dung:

- Khong bia rating, review, luot ban.
- Khong cam ket "hieu qua 100%", "tot nhat", "re nhat".
- Phu gia/hoa chat cham xe can ghi ro hieu qua phu thuoc tinh trang xe va cach dung.
- Phu kien/phu tung can kiem tra dong xe, kich thuoc, cong suat, bao hanh.
- Gia/voucher/freeship/ton kho co the thay doi tren tung san.

## 4. Cau hinh de dua len Internet

### Tao mat khau admin an toan

```powershell
npm run hash-password -- "mat_khau_manh_cua_ban"
```

Copy chuoi output dang:

```text
pbkdf2$120000$...$...
```

Tren PowerShell, dung dau nhay don de khong lam hong ky tu `$`:

```powershell
$env:NODE_ENV="production"
$env:ADMIN_USER="admin_cua_ban"
$env:ADMIN_PASSWORD_HASH='pbkdf2$120000$...$...'
npm start
```

Tren Linux:

```bash
export NODE_ENV=production
export ADMIN_USER="admin_cua_ban"
export ADMIN_PASSWORD_HASH='pbkdf2$120000$...$...'
npm start
```

Trong production, neu khong co `ADMIN_PASSWORD_HASH`, server se khong cho dang nhap admin.

## 5. Deploy VPS cho nhieu nguoi dung

### Cai Node va PM2

```bash
sudo apt update
sudo apt install -y nodejs npm nginx
sudo npm install -g pm2
```

### Dua source len VPS

Vi du thu muc:

```bash
sudo mkdir -p /var/www/autodeal
sudo chown -R $USER:$USER /var/www/autodeal
cd /var/www/autodeal
```

Copy cac file project vao day, gom:

```text
server.js
package.json
ecosystem.config.cjs
public/
data/
```

### Chay bang PM2

```bash
export NODE_ENV=production
export ADMIN_USER="admin_cua_ban"
export ADMIN_PASSWORD_HASH='pbkdf2$120000$...$...'
pm2 start ecosystem.config.cjs
pm2 save
pm2 startup
```

Kiem tra:

```bash
curl http://127.0.0.1:3000/api/health
```

Chay preflight truoc khi public:

```bash
NODE_ENV=production \
ADMIN_PASSWORD_HASH='pbkdf2$120000$...$...' \
PUBLIC_BASE_URL='https://your-domain.com' \
npm run preflight
```

### Cau hinh Nginx domain

Tao file:

```bash
sudo nano /etc/nginx/sites-available/autodeal
```

Noi dung:

```nginx
server {
  server_name your-domain.com www.your-domain.com;

  location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
  }
}
```

Bat site:

```bash
sudo ln -s /etc/nginx/sites-available/autodeal /etc/nginx/sites-enabled/autodeal
sudo nginx -t
sudo systemctl reload nginx
```

### Bat HTTPS

```bash
sudo apt install -y certbot python3-certbot-nginx
sudo certbot --nginx -d your-domain.com -d www.your-domain.com
```

Sau do mo:

```text
https://your-domain.com
https://your-domain.com/admin/login
```

## 6. Dung affiliate thuc te

1. Dang ky affiliate network cua Shopee/Lazada/TikTok Shop/Tiki/Amazon.
2. Lay link affiliate that.
3. Vao admin, tao san pham tu link.
4. Kiem tra va bo sung noi dung that.
5. Tao landing theo chien dich.
6. Chay traffic vao landing co UTM:

```text
https://your-domain.com/landing/combo-cham-xe-va-phu-kien-o-to?utm_source=tiktok
https://your-domain.com/landing/combo-cham-xe-va-phu-kien-o-to?utm_source=facebook
https://your-domain.com/landing/combo-cham-xe-va-phu-kien-o-to?utm_source=zalo
```

7. Xem click trong `Admin -> Tracking`.

## 7. Backup du lieu

Du lieu nam trong:

```text
data/db.json
```

Backup hang ngay tren Linux:

```bash
mkdir -p /var/backups/autodeal
cp /var/www/autodeal/data/db.json /var/backups/autodeal/db-$(date +%F).json
```

Nen backup truoc khi import san pham hang loat.

Hoac dung script co san:

```bash
BACKUP_DIR=/var/backups/autodeal npm run backup
```

## 8. Luu y khi nhieu nguoi dung

Ban hien tai dung duoc cho public traffic nho/vua va mot admin chinh. Server da co hang doi ghi JSON, atomic rename, session admin co thoi han va gioi han log tracking bang `MAX_TRACKING_EVENTS` de giam rui ro khi co nhieu request cung luc.

Co the cau hinh so event tracking toi da:

```bash
export MAX_TRACKING_EVENTS=10000
```

Neu co cac truong hop sau, nen nang cap sang database that:

- Nhieu admin cung sua noi dung.
- Traffic tracking rat lon.
- Can phan quyen nhieu nhan su.
- Can report nang cao theo ngay/thang.
- Can dong bo gia/voucher tu API san.

Huong nang cap nen lam:

- SQLite/PostgreSQL + Prisma.
- Upload anh S3/R2/Cloudinary.
- Auth cookie httpOnly + CSRF.
- Queue/worker cho tracking click.
- Auto import tu feed/API affiliate chinh thuc.

## 9. Deploy Docker lau dai tren VPS

Day la cach khuyen nghi neu muon dung ngay voi file JSON co persistent volume.

Tao file `.env` tren VPS:

```bash
NODE_ENV=production
PUBLIC_BASE_URL=https://your-domain.com
ADMIN_USER=admin_cua_ban
ADMIN_PASSWORD_HASH='pbkdf2$120000$...$...'
MAX_TRACKING_EVENTS=10000
```

Build va chay:

```bash
docker compose up -d --build
```

Kiem tra:

```bash
docker compose ps
curl http://127.0.0.1:3000/api/health
```

Du lieu duoc mount tai:

```text
./data/db.json
./backups/
```

Backup:

```bash
docker compose exec autodeal npm run backup
```

Update code:

```bash
git pull
docker compose up -d --build
```

## 10. Day code len GitHub

Neu chua co repo:

```bash
git init
git add .
git commit -m "Initial affiliate hub"
git branch -M main
git remote add origin https://github.com/YOUR_USER/YOUR_REPO.git
git push -u origin main
```

Neu repo da co san:

```bash
git remote add origin https://github.com/YOUR_USER/YOUR_REPO.git
git add .
git commit -m "Complete affiliate hub MVP"
git push -u origin main
```

Can dang nhap GitHub hoac dung personal access token neu Git yeu cau.

## 11. Deploy len Vercel

Du an da co:

```text
vercel.json
api/index.js
```

Co the import repo GitHub vao Vercel:

1. Vao `https://vercel.com/new`.
2. Chon GitHub repo.
3. Framework preset: `Other`.
4. Build command: de trong.
5. Output directory: de trong.
6. Environment variables:

```text
NODE_ENV=production
ADMIN_USER=admin_cua_ban
ADMIN_PASSWORD_HASH=pbkdf2$120000$...$...
PUBLIC_BASE_URL=https://your-domain.vercel.app
```

### Database dung duoc lau dai tren Vercel

De admin CRUD/tracking luu du lieu ben vung tren Vercel, tao Vercel KV hoac Upstash Redis REST database va them env:

```text
KV_REST_API_URL=https://...
KV_REST_API_TOKEN=...
KV_DB_KEY=affiliate-hub-db
```

Khi co `KV_REST_API_URL` va `KV_REST_API_TOKEN`, backend se tu dung KV thay cho `data/db.json`. Neu KV chua co du lieu, server se seed du lieu mau tu `data/db.json` len KV o lan doc dau tien.

Luu y neu khong cau hinh KV:

- Vercel serverless khong luu thay doi file `data/db.json` lau dai.
- Public site, route, API doc du lieu seed co the chay.
- Admin CRUD/tracking tren Vercel chi phu hop demo neu chua co database ngoai.
- De dung thuc te tren Vercel, can dung KV nhu tren hoac chuyen sang database nhu Vercel Postgres, Neon, Supabase hoac Turso.

Neu muon dung that ngay khong doi code database, nen deploy VPS/Render/Railway co persistent disk theo muc 5. Neu bat buoc dung Vercel production, buoc tiep theo nen migrate `data/db.json` sang Postgres.
