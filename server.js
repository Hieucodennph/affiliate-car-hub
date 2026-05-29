const http = require("http");
const https = require("https");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const PORT = process.env.PORT || 3000;
const ADMIN_USER = process.env.ADMIN_USER || "admin";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "admin123";
const ADMIN_PASSWORD_HASH = process.env.ADMIN_PASSWORD_HASH || "";
const NODE_ENV = process.env.NODE_ENV || "development";
const PUBLIC_BASE_URL = process.env.PUBLIC_BASE_URL || "";
const ROOT = __dirname;
const PUBLIC_DIR = path.join(ROOT, "public");
const DB_FILE = process.env.DB_FILE ? path.resolve(process.env.DB_FILE) : path.join(ROOT, "data", "db.json");
const KV_REST_API_URL = process.env.KV_REST_API_URL || "";
const KV_REST_API_TOKEN = process.env.KV_REST_API_TOKEN || "";
const KV_DB_KEY = process.env.KV_DB_KEY || "affiliate-hub-db";
const sessions = new Map();
const loginAttempts = new Map();
let dbWriteQueue = Promise.resolve();
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const MAX_EVENTS = Number(process.env.MAX_TRACKING_EVENTS || 5000);

const mime = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon"
};

const collections = ["products", "categories", "tags", "articles", "landings", "media", "events"];

function id(prefix) {
  return `${prefix}_${crypto.randomBytes(6).toString("hex")}`;
}

function slugify(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "") || `${Date.now()}`;
}

function clean(value, fallback = "") {
  return String(value ?? fallback).replace(/[<>]/g, "").trim();
}

function cleanUrl(value, fallback = "") {
  const url = clean(value, fallback);
  return !url || /^https?:\/\//i.test(url) || url.startsWith("data:image/") || url.startsWith("/") ? url : "";
}

function number(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function parseMoney(value) {
  const text = String(value || "").replace(/[^\d]/g, "");
  return text ? Number(text) : 0;
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", chunk => {
      body += chunk;
      if (body.length > 10 * 1024 * 1024) {
        reject(new Error("Payload too large"));
        req.destroy();
      }
    });
    req.on("end", () => {
      if (!body) return resolve({});
      try {
        resolve(JSON.parse(body));
      } catch {
        reject(new Error("Invalid JSON"));
      }
    });
  });
}

function readDb() {
  const db = JSON.parse(fs.readFileSync(DB_FILE, "utf8"));
  collections.forEach(name => {
    if (!Array.isArray(db[name])) db[name] = [];
  });
  db.settings = db.settings || {};
  return db;
}

function writeDb(db) {
  db.updatedAt = new Date().toISOString();
  const tmp = `${DB_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
  fs.renameSync(tmp, DB_FILE);
}

function useKvStore() {
  return Boolean(KV_REST_API_URL && KV_REST_API_TOKEN);
}

async function kvCommand(command) {
  const res = await fetch(KV_REST_API_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${KV_REST_API_TOKEN}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify(command)
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.error) throw new Error(data.error || `KV request failed: ${res.status}`);
  return data.result;
}

async function readDbStore() {
  if (!useKvStore()) return readDb();
  const raw = await kvCommand(["GET", KV_DB_KEY]);
  if (raw) {
    const db = typeof raw === "string" ? JSON.parse(raw) : raw;
    collections.forEach(name => {
      if (!Array.isArray(db[name])) db[name] = [];
    });
    db.settings = db.settings || {};
    return db;
  }
  const seed = readDb();
  await writeDbStore(seed);
  return seed;
}

async function writeDbStore(db) {
  db.updatedAt = new Date().toISOString();
  if (!useKvStore()) return writeDb(db);
  await kvCommand(["SET", KV_DB_KEY, JSON.stringify(db)]);
}

function updateDb(mutator) {
  const next = dbWriteQueue.then(async () => {
    const db = await readDbStore();
    const result = await mutator(db);
    if (db.events.length > MAX_EVENTS) db.events = db.events.slice(-MAX_EVENTS);
    await writeDbStore(db);
    return result;
  });
  dbWriteQueue = next.catch(() => {});
  return next;
}

function send(res, status, data, headers = {}) {
  const isText = typeof data === "string";
  res.writeHead(status, {
    "Content-Type": isText ? "text/plain; charset=utf-8" : "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    ...headers
  });
  res.end(isText ? data : JSON.stringify(data));
}

function requestOrigin(req) {
  if (PUBLIC_BASE_URL) return PUBLIC_BASE_URL.replace(/\/+$/, "");
  const proto = String(req.headers["x-forwarded-proto"] || "http").split(",")[0].trim();
  const host = req.headers["x-forwarded-host"] || req.headers.host;
  return `${proto}://${host}`;
}

function isAuthed(req) {
  const token = (req.headers.authorization || "").replace("Bearer ", "");
  if (!token || !sessions.has(token)) return false;
  const session = sessions.get(token);
  if (Date.now() - Number(session.createdAt || 0) > SESSION_TTL_MS) {
    sessions.delete(token);
    return false;
  }
  session.lastSeenAt = Date.now();
  return true;
}

function requireAuth(req, res) {
  if (isAuthed(req)) return true;
  send(res, 401, { error: "Unauthorized" });
  return false;
}

function verifyPassword(password) {
  if (NODE_ENV === "production" && !ADMIN_PASSWORD_HASH) return false;
  if (!ADMIN_PASSWORD_HASH) return password === ADMIN_PASSWORD;
  const [scheme, iterationsText, salt, expected] = ADMIN_PASSWORD_HASH.split("$");
  if (scheme !== "pbkdf2" || !iterationsText || !salt || !expected) return false;
  const iterations = Number(iterationsText);
  const hash = crypto.pbkdf2Sync(String(password), salt, iterations, 32, "sha256").toString("hex");
  return crypto.timingSafeEqual(Buffer.from(hash), Buffer.from(expected));
}

function clientIp(req) {
  return String(req.headers["x-forwarded-for"] || req.socket.remoteAddress || "unknown").split(",")[0].trim();
}

function loginAllowed(req) {
  const key = clientIp(req);
  const now = Date.now();
  const stat = loginAttempts.get(key) || { count: 0, resetAt: now + 10 * 60 * 1000 };
  if (now > stat.resetAt) {
    loginAttempts.set(key, { count: 0, resetAt: now + 10 * 60 * 1000 });
    return true;
  }
  return stat.count < 20;
}

function recordFailedLogin(req) {
  const key = clientIp(req);
  const now = Date.now();
  const stat = loginAttempts.get(key) || { count: 0, resetAt: now + 10 * 60 * 1000 };
  if (now > stat.resetAt) {
    loginAttempts.set(key, { count: 1, resetAt: now + 10 * 60 * 1000 });
  } else {
    stat.count += 1;
    loginAttempts.set(key, stat);
  }
}

function uniqueSlug(db, collection, slug, ownId) {
  return !db[collection].some(item => item.slug === slug && item.id !== ownId);
}

function autoProductDefaults(input = {}, existing = {}, db = readDb()) {
  const name = clean(input.name, existing.name || titleFromUrl(input.affiliateUrl || existing.affiliateUrl) || "");
  const marketplace = clean(input.marketplace, existing.marketplace || detectMarketplace(input.affiliateUrl || existing.affiliateUrl || ""));
  const categoryId = clean(input.categoryId, existing.categoryId || inferVehicleCategory(name));
  const isMotorbike = categoryId === "cat_motorbike";
  const tagIds = Array.isArray(input.tagIds) && input.tagIds.length
    ? input.tagIds
    : (existing.tagIds && existing.tagIds.length ? existing.tagIds : db.tags.filter(tag => ["tag_new", isMotorbike ? "tag_bike" : "tag_car"].includes(tag.id)).map(tag => tag.id));
  const fallbackImage = defaultVehicleImage(categoryId);
  const affiliateUrl = cleanUrl(input.affiliateUrl, existing.affiliateUrl);
  return {
    ...input,
    name,
    marketplace,
    categoryId,
    tagIds,
    affiliateUrl,
    slug: input.slug || existing.slug || (name ? slugify(name) : ""),
    sku: input.sku || existing.sku || `AUTO-${crypto.randomBytes(3).toString("hex").toUpperCase()}`,
    image: cleanUrl(input.image, existing.image || fallbackImage) || fallbackImage,
    badge: clean(input.badge, existing.badge || "Mới cập nhật"),
    ctaText: clean(input.ctaText, existing.ctaText || `Kiểm tra giá trên ${marketplace}`),
    shortDescription: clean(input.shortDescription, existing.shortDescription || `${name || "Sản phẩm xe cộ"} được tổng hợp để tham khảo nhanh trước khi mua. Hãy kiểm tra giá, thông số và chính sách shop trên sàn.`),
    description: clean(input.description, existing.description || "Nội dung được tạo tự động theo cấu trúc tư vấn an toàn. Admin nên bổ sung dữ liệu thật từ trang bán: thông số kỹ thuật, dòng xe phù hợp, hướng dẫn sử dụng, bảo hành và lưu ý an toàn trước khi publish."),
    benefits: Array.isArray(input.benefits) && input.benefits.length ? input.benefits : existing.benefits || ["Tiết kiệm thời gian tìm sản phẩm", "Có link mua rõ ràng trên sàn", "Dễ so sánh với sản phẩm liên quan"],
    features: Array.isArray(input.features) && input.features.length ? input.features : existing.features || [
      { name: "Sàn bán", value: marketplace },
      { name: "Cần kiểm tra", value: "Giá, ảnh, thông số, bảo hành, dòng xe phù hợp" }
    ],
    pros: Array.isArray(input.pros) && input.pros.length ? input.pros : existing.pros || ["Dễ thêm vào landing affiliate", "CTA sang sàn rõ ràng"],
    cons: Array.isArray(input.cons) && input.cons.length ? input.cons : existing.cons || ["Cần kiểm tra thông tin thật trên sàn", "Giá và voucher có thể thay đổi"],
    goodFor: Array.isArray(input.goodFor) && input.goodFor.length ? input.goodFor : existing.goodFor || ["Người đang tìm sản phẩm liên quan đến xe", "Chiến dịch affiliate đa sàn"],
    notFor: Array.isArray(input.notFor) && input.notFor.length ? input.notFor : existing.notFor || ["Người muốn mua ngay mà chưa kiểm tra thông số"],
    faq: Array.isArray(input.faq) && input.faq.length ? input.faq : existing.faq || [
      { question: "Giá có cố định không?", answer: "Không. Giá, voucher, freeship và tồn kho có thể thay đổi theo từng sàn." },
      { question: "Thông tin đã được xác minh chưa?", answer: "Admin cần kiểm tra dữ liệu thật trên trang bán trước khi publish." }
    ],
    links: Array.isArray(input.links) && input.links.length ? input.links : existing.links || (affiliateUrl ? [{ marketplace, url: affiliateUrl, cta: `Xem trên ${marketplace}` }] : []),
    seoTitle: clean(input.seoTitle, existing.seoTitle || name),
    metaDescription: clean(input.metaDescription, existing.metaDescription || `Tham khảo ${name || "sản phẩm xe cộ"} trên ${marketplace}. Giá và ưu đãi có thể thay đổi theo sàn.`),
    status: input.status || existing.status || "draft"
  };
}

function normalizeProduct(input, existing = {}, db = readDb()) {
  input = autoProductDefaults(input, existing, db);
  const now = new Date().toISOString();
  const slug = slugify(input.slug || input.name || existing.slug || "product");
  if (!clean(input.name, existing.name)) throw new Error("Tên sản phẩm là bắt buộc");
  if (!uniqueSlug(db, "products", slug, existing.id)) throw new Error("Slug sản phẩm đã tồn tại");
  const affiliateUrl = cleanUrl(input.affiliateUrl, existing.affiliateUrl);
  const status = ["draft", "published", "hidden"].includes(input.status) ? input.status : existing.status || "published";
  if (status === "published" && !affiliateUrl) throw new Error("Sản phẩm published cần có link affiliate hợp lệ");
  const links = Array.isArray(input.links) ? input.links : existing.links || [];
  return {
    ...existing,
    id: existing.id || id("prd"),
    name: clean(input.name, existing.name),
    slug,
    sku: clean(input.sku, existing.sku),
    categoryId: clean(input.categoryId, existing.categoryId),
    tagIds: Array.isArray(input.tagIds) ? input.tagIds.map(String) : existing.tagIds || [],
    marketplace: clean(input.marketplace, existing.marketplace || "Shopee"),
    affiliateUrl,
    links: links.map(link => ({ marketplace: clean(link.marketplace), url: cleanUrl(link.url), cta: clean(link.cta) })).filter(x => x.url),
    price: number(input.price, existing.price),
    originalPrice: number(input.originalPrice, existing.originalPrice),
    discountPercent: number(input.discountPercent, existing.discountPercent),
    badge: clean(input.badge, existing.badge),
    image: cleanUrl(input.image, existing.image),
    gallery: Array.isArray(input.gallery) ? input.gallery.map(cleanUrl).filter(Boolean) : existing.gallery || [],
    shortDescription: clean(input.shortDescription, existing.shortDescription),
    description: clean(input.description, existing.description),
    benefits: Array.isArray(input.benefits) ? input.benefits.map(clean).filter(Boolean) : existing.benefits || [],
    features: Array.isArray(input.features) ? input.features : existing.features || [],
    pros: Array.isArray(input.pros) ? input.pros.map(clean).filter(Boolean) : existing.pros || [],
    cons: Array.isArray(input.cons) ? input.cons.map(clean).filter(Boolean) : existing.cons || [],
    goodFor: Array.isArray(input.goodFor) ? input.goodFor.map(clean).filter(Boolean) : existing.goodFor || [],
    notFor: Array.isArray(input.notFor) ? input.notFor.map(clean).filter(Boolean) : existing.notFor || [],
    faq: Array.isArray(input.faq) ? input.faq : existing.faq || [],
    review: clean(input.review, existing.review),
    rating: input.rating === "" || input.rating == null ? null : number(input.rating, existing.rating),
    ctaText: clean(input.ctaText, existing.ctaText || `Xem trên ${clean(input.marketplace, existing.marketplace || "sàn")}`),
    seoTitle: clean(input.seoTitle, existing.seoTitle),
    metaDescription: clean(input.metaDescription, existing.metaDescription),
    ogImage: cleanUrl(input.ogImage, existing.ogImage),
    status,
    featured: Boolean(input.featured ?? existing.featured),
    hotDeal: Boolean(input.hotDeal ?? existing.hotDeal),
    bestSeller: Boolean(input.bestSeller ?? existing.bestSeller),
    internalNote: clean(input.internalNote, existing.internalNote),
    views: number(existing.views),
    clicks: number(existing.clicks),
    createdAt: existing.createdAt || now,
    updatedAt: now
  };
}

function normalizeCategory(input, existing = {}, db = readDb()) {
  const slug = slugify(input.slug || input.name || existing.slug || "category");
  if (!clean(input.name, existing.name)) throw new Error("Tên danh mục là bắt buộc");
  if (!uniqueSlug(db, "categories", slug, existing.id)) throw new Error("Slug danh mục đã tồn tại");
  return {
    ...existing,
    id: existing.id || id("cat"),
    name: clean(input.name, existing.name),
    slug,
    parentId: clean(input.parentId, existing.parentId),
    image: cleanUrl(input.image, existing.image),
    description: clean(input.description, existing.description),
    seoTitle: clean(input.seoTitle, existing.seoTitle),
    metaDescription: clean(input.metaDescription, existing.metaDescription),
    order: number(input.order, existing.order),
    status: input.status === "hidden" ? "hidden" : "published"
  };
}

function normalizeTag(input, existing = {}) {
  return {
    ...existing,
    id: existing.id || id("tag"),
    name: clean(input.name, existing.name),
    slug: slugify(input.slug || input.name || existing.slug),
    color: clean(input.color, existing.color || "#0f766e")
  };
}

function normalizeArticle(input, existing = {}, db = readDb()) {
  const slug = slugify(input.slug || input.title || existing.slug || "article");
  if (!clean(input.title, existing.title)) throw new Error("Tiêu đề bài viết là bắt buộc");
  if (!uniqueSlug(db, "articles", slug, existing.id)) throw new Error("Slug bài viết đã tồn tại");
  return {
    ...existing,
    id: existing.id || id("art"),
    title: clean(input.title, existing.title),
    slug,
    excerpt: clean(input.excerpt, existing.excerpt),
    cover: cleanUrl(input.cover, existing.cover),
    content: clean(input.content, existing.content),
    productIds: Array.isArray(input.productIds) ? input.productIds.map(String) : existing.productIds || [],
    seoTitle: clean(input.seoTitle, existing.seoTitle),
    metaDescription: clean(input.metaDescription, existing.metaDescription),
    status: input.status === "draft" ? "draft" : "published",
    updatedAt: new Date().toISOString()
  };
}

function normalizeLanding(input, existing = {}, db = readDb()) {
  const slug = slugify(input.slug || input.title || existing.slug || "landing");
  if (!clean(input.title, existing.title)) throw new Error("Tên landing page là bắt buộc");
  if (!uniqueSlug(db, "landings", slug, existing.id)) throw new Error("Slug landing đã tồn tại");
  return {
    ...existing,
    id: existing.id || id("lnd"),
    title: clean(input.title, existing.title),
    slug,
    channel: clean(input.channel, existing.channel),
    heroTitle: clean(input.heroTitle, existing.heroTitle),
    heroText: clean(input.heroText, existing.heroText),
    image: cleanUrl(input.image, existing.image),
    productIds: Array.isArray(input.productIds) ? input.productIds.map(String) : existing.productIds || [],
    sections: Array.isArray(input.sections) ? input.sections : existing.sections || [],
    faq: Array.isArray(input.faq) ? input.faq : existing.faq || [],
    seoTitle: clean(input.seoTitle, existing.seoTitle),
    metaDescription: clean(input.metaDescription, existing.metaDescription),
    status: input.status === "draft" ? "draft" : "published",
    views: number(existing.views),
    clicks: number(existing.clicks),
    updatedAt: new Date().toISOString()
  };
}

function normalizeMedia(input, existing = {}) {
  return {
    ...existing,
    id: existing.id || id("med"),
    name: clean(input.name, existing.name || "Ảnh"),
    url: cleanUrl(input.url, existing.url),
    alt: clean(input.alt, existing.alt),
    type: clean(input.type, existing.type || "image"),
    createdAt: existing.createdAt || new Date().toISOString()
  };
}

const normalizers = {
  products: normalizeProduct,
  categories: normalizeCategory,
  tags: normalizeTag,
  articles: normalizeArticle,
  landings: normalizeLanding,
  media: normalizeMedia
};

function publicDb(db) {
  const visibleProducts = db.products.filter(p => p.status === "published");
  return {
    settings: db.settings,
    products: visibleProducts,
    categories: db.categories.filter(c => c.status !== "hidden"),
    tags: db.tags,
    articles: db.articles.filter(a => a.status === "published"),
    landings: db.landings.filter(l => l.status === "published")
  };
}

function dashboard(db) {
  const products = db.products;
  const views = products.reduce((sum, p) => sum + number(p.views), 0) + db.landings.reduce((sum, l) => sum + number(l.views), 0);
  const clicks = products.reduce((sum, p) => sum + number(p.clicks), 0) + db.landings.reduce((sum, l) => sum + number(l.clicks), 0);
  const topProducts = [...products].sort((a, b) => number(b.clicks) - number(a.clicks)).slice(0, 6);
  const byMarket = {};
  products.forEach(p => {
    byMarket[p.marketplace] = byMarket[p.marketplace] || { clicks: 0, products: 0 };
    byMarket[p.marketplace].clicks += number(p.clicks);
    byMarket[p.marketplace].products += 1;
  });
  return {
    totalProducts: products.length,
    totalCategories: db.categories.length,
    totalArticles: db.articles.length,
    totalLandings: db.landings.length,
    views,
    clicks,
    ctr: views ? Math.round((clicks / views) * 10000) / 100 : 0,
    topProducts,
    topCtrProducts: [...products].sort((a, b) => (number(b.clicks) / Math.max(1, number(b.views))) - (number(a.clicks) / Math.max(1, number(a.views)))).slice(0, 6),
    topMarketplaces: Object.entries(byMarket).map(([name, stat]) => ({ name, ...stat })).sort((a, b) => b.clicks - a.clicks),
    recentProducts: [...products].sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt))).slice(0, 6),
    draftProducts: products.filter(p => p.status !== "published")
  };
}

function detectMarketplace(url) {
  let host = "";
  try { host = new URL(url).hostname.toLowerCase(); } catch {}
  if (host.includes("shopee")) return "Shopee";
  if (host.includes("lazada")) return "Lazada";
  if (host.includes("tiktok")) return "TikTok Shop";
  if (host.includes("tiki")) return "Tiki";
  if (host.includes("amazon")) return "Amazon";
  return "Link tùy chỉnh";
}

function titleFromUrl(url) {
  try {
    const parsed = new URL(url);
    const parts = parsed.pathname.split("/").filter(Boolean);
    const candidate = decodeURIComponent(parts[parts.length - 1] || parts[parts.length - 2] || "");
    const cleaned = candidate
      .replace(/\.(html|htm)$/i, "")
      .replace(/i\.[0-9.]+$/i, "")
      .replace(/[-_]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (cleaned && !/^[0-9]+$/.test(cleaned)) return cleaned.slice(0, 90);
  } catch {}
  return "";
}

function inferVehicleCategory(text) {
  const value = String(text || "").toLowerCase();
  if (/camera|cam|sạc|sac|giá đỡ|gia do|taplo|phone|usb|android|màn hình|man hinh/.test(value)) return "cat_accessories";
  if (/sên|sen|nhớt|nhot|xe máy|xe may|moto|motor|nón|non|mũ bảo hiểm|mu bao hiem/.test(value)) return "cat_motorbike";
  if (/bơm|bom|hút bụi|hut bui|dụng cụ|dung cu|tool|máy|may|kích|kich|đồng hồ|dong ho/.test(value)) return "cat_tools";
  return "cat_care";
}

function defaultVehicleImage(categoryId) {
  return {
    cat_care: "https://images.unsplash.com/photo-1607860108855-64acf2078ed9?auto=format&fit=crop&w=900&q=80",
    cat_accessories: "https://images.unsplash.com/photo-1549399542-7e3f8b79c341?auto=format&fit=crop&w=900&q=80",
    cat_motorbike: "https://images.unsplash.com/photo-1558981806-ec527fa84c39?auto=format&fit=crop&w=900&q=80",
    cat_tools: "https://images.unsplash.com/photo-1487754180451-c456f719a1fc?auto=format&fit=crop&w=900&q=80"
  }[categoryId] || "https://images.unsplash.com/photo-1492144534655-ae79c964c9d7?auto=format&fit=crop&w=900&q=80";
}

function absoluteUrl(value, baseUrl) {
  if (!value) return "";
  try { return new URL(value, baseUrl).toString(); } catch { return ""; }
}

function pickMeta(html, name) {
  const patterns = [
    new RegExp(`<meta[^>]+property=["']${name}["'][^>]+content=["']([^"']+)["']`, "i"),
    new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+property=["']${name}["']`, "i"),
    new RegExp(`<meta[^>]+name=["']${name}["'][^>]+content=["']([^"']+)["']`, "i"),
    new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+name=["']${name}["']`, "i")
  ];
  for (const pattern of patterns) {
    const match = html.match(pattern);
    if (match) return clean(decodeHtml(match[1]));
  }
  return "";
}

function decodeHtml(value) {
  return String(value || "")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, " ");
}

function fetchPageMeta(targetUrl, redirects = 0) {
  return new Promise(resolve => {
    let parsed;
    try { parsed = new URL(targetUrl); } catch { return resolve({}); }
    const transport = parsed.protocol === "http:" ? http : https;
    const req = transport.get(parsed, {
      timeout: 7000,
      headers: {
        "User-Agent": "Mozilla/5.0 AutoDealBot/1.0",
        "Accept": "text/html,application/xhtml+xml"
      }
    }, res => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && redirects < 3) {
        res.resume();
        return resolve(fetchPageMeta(absoluteUrl(res.headers.location, targetUrl), redirects + 1));
      }
      const type = String(res.headers["content-type"] || "");
      if (!type.includes("text/html")) {
        res.resume();
        return resolve({});
      }
      let html = "";
      res.on("data", chunk => {
        html += chunk;
        if (html.length > 900000) req.destroy();
      });
      res.on("end", () => {
        const title = pickMeta(html, "og:title") || clean(decodeHtml((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || ""));
        const description = pickMeta(html, "og:description") || pickMeta(html, "description");
        const image = absoluteUrl(pickMeta(html, "og:image"), targetUrl);
        const priceText = pickMeta(html, "product:price:amount") || pickMeta(html, "og:price:amount") || "";
        resolve({ title, description, image, price: parseMoney(priceText), sourceUrl: targetUrl });
      });
    });
    req.on("timeout", () => req.destroy());
    req.on("error", () => resolve({}));
  });
}

async function draftProductFromUrl(url, db, overrides = {}) {
  const affiliateUrl = cleanUrl(url);
  if (!affiliateUrl || !/^https?:\/\//i.test(affiliateUrl)) throw new Error("URL sản phẩm hoặc affiliate không hợp lệ");
  const meta = await fetchPageMeta(affiliateUrl);
  const marketplace = detectMarketplace(affiliateUrl);
  const title = clean(overrides.name) || meta.title || titleFromUrl(affiliateUrl);
  const categoryId = inferVehicleCategory(title);
  const baseName = title || `Sản phẩm xe cộ từ ${marketplace}`;
  const code = crypto.randomBytes(3).toString("hex");
  const tagIds = db.tags.filter(tag => ["tag_new", categoryId === "cat_motorbike" ? "tag_bike" : "tag_car"].includes(tag.id)).map(tag => tag.id);
  return normalizeProduct({
    name: baseName,
    slug: `${slugify(baseName)}-${code}`,
    sku: `AUTO-LINK-${code.toUpperCase()}`,
    categoryId,
    tagIds,
    marketplace,
    affiliateUrl,
    links: [{ marketplace, url: affiliateUrl, cta: `Xem trên ${marketplace}` }],
    price: number(overrides.price, meta.price || 0),
    originalPrice: 0,
    discountPercent: 0,
    badge: "Mới cập nhật",
    image: cleanUrl(overrides.image, meta.image || defaultVehicleImage(categoryId)),
    gallery: [],
    shortDescription: clean(overrides.shortDescription, meta.description || `Bản nháp tạo từ link ${marketplace}. Cần kiểm tra tên, giá, ảnh, thông số, dòng xe phù hợp và chính sách shop trước khi publish.`),
    description: "Bản nháp tự tạo từ link. Hãy bổ sung dữ liệu thật từ trang bán: thông số kỹ thuật, dòng xe phù hợp, hướng dẫn sử dụng, bảo hành và lưu ý an toàn. Không bịa rating, lượt bán hoặc cam kết hiệu quả.",
    benefits: ["Gom link affiliate vào cùng một hub", "Có CTA sang sàn rõ ràng", "Dễ gắn vào landing page xe cộ"],
    features: [
      { name: "Nguồn dữ liệu", value: "Link admin dán thủ công" },
      { name: "Cần kiểm tra", value: "Giá, ảnh, thông số, bảo hành, dòng xe phù hợp" }
    ],
    pros: ["Tạo nhanh từ link", "Có cấu trúc nội dung sẵn để chỉnh sửa"],
    cons: ["Chưa tự crawl dữ liệu thật", "Cần admin xác minh trước khi xuất bản"],
    goodFor: ["Admin cần nhập sản phẩm affiliate nhanh", "Chiến dịch xe cộ đa sàn"],
    notFor: ["Publish ngay mà chưa kiểm tra thông tin thật"],
    faq: [
      { question: "Thông tin này đã được xác minh chưa?", answer: "Chưa. Đây là bản nháp tạo từ link; admin cần kiểm tra dữ liệu thật trên sàn trước khi publish." },
      { question: "Giá và voucher có cố định không?", answer: "Không. Giá, voucher, freeship và tồn kho có thể thay đổi theo từng sàn." }
    ],
    ctaText: `Kiểm tra giá trên ${marketplace}`,
    seoTitle: baseName,
    metaDescription: `Bản nháp sản phẩm xe cộ từ ${marketplace}, cần admin xác minh trước khi publish.`,
    status: "draft",
    internalNote: `Tạo nhanh từ link: ${affiliateUrl}`
  }, {}, db);
}

async function handleApi(req, res) {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const parts = url.pathname.split("/").filter(Boolean);

  try {
    if (req.method === "GET" && url.pathname === "/api/health") {
      const db = await readDbStore();
      return send(res, 200, { ok: true, env: NODE_ENV, storage: useKvStore() ? "kv" : "json", updatedAt: db.updatedAt || null });
    }

    if (req.method === "POST" && url.pathname === "/api/auth/login") {
      if (!loginAllowed(req)) return send(res, 429, { error: "Thử đăng nhập quá nhiều, vui lòng thử lại sau" });
      const body = await readBody(req);
      if (body.username === ADMIN_USER && verifyPassword(body.password)) {
        const token = crypto.randomBytes(24).toString("hex");
        sessions.set(token, { user: ADMIN_USER, createdAt: Date.now() });
        return send(res, 200, { token, user: { username: ADMIN_USER } });
      }
      recordFailedLogin(req);
      return send(res, 401, { error: "Sai tài khoản hoặc mật khẩu" });
    }

    if (req.method === "POST" && url.pathname === "/api/auth/logout") {
      const token = (req.headers.authorization || "").replace("Bearer ", "");
      sessions.delete(token);
      return send(res, 200, { ok: true });
    }

    if (req.method === "GET" && url.pathname === "/api/public") return send(res, 200, publicDb(await readDbStore()));

    if (req.method === "POST" && url.pathname === "/api/track") {
      const body = await readBody(req);
      await updateDb(db => {
        const type = body.type === "view" ? "view" : "click";
        const target = clean(body.target);
        const targetId = clean(body.targetId);
        const position = clean(body.position || "unknown").slice(0, 80);
        const marketplace = clean(body.marketplace || "unknown").slice(0, 80);
        const source = clean(body.source || body.utmSource || "direct").slice(0, 100) || "direct";
        const product = target === "product" ? db.products.find(p => p.id === targetId || p.slug === targetId) : null;
        const landing = target === "landing" ? db.landings.find(l => l.id === targetId || l.slug === targetId) : null;
        if (product) product[type === "view" ? "views" : "clicks"] = number(product[type === "view" ? "views" : "clicks"]) + 1;
        if (landing) landing[type === "view" ? "views" : "clicks"] = number(landing[type === "view" ? "views" : "clicks"]) + 1;
        db.events.push({ id: id("evt"), type, target, targetId, position, marketplace, source, createdAt: new Date().toISOString() });
      });
      return send(res, 200, { ok: true });
    }

    if (url.pathname.startsWith("/api/admin") && !requireAuth(req, res)) return;

    if (req.method === "GET" && url.pathname === "/api/admin/all") return send(res, 200, await readDbStore());
    if (req.method === "GET" && url.pathname === "/api/admin/dashboard") return send(res, 200, dashboard(await readDbStore()));

    if (req.method === "POST" && url.pathname === "/api/admin/products/from-url") {
      const body = await readBody(req);
      const product = await updateDb(async db => {
        const product = await draftProductFromUrl(body.url, db, body);
        db.products.unshift(product);
        return product;
      });
      return send(res, 201, product);
    }

    if (req.method === "PUT" && url.pathname === "/api/admin/settings") {
      const body = await readBody(req);
      const settings = await updateDb(db => {
        db.settings = {
          ...db.settings,
          siteName: clean(body.siteName, db.settings.siteName),
          logo: cleanUrl(body.logo, db.settings.logo),
          favicon: cleanUrl(body.favicon, db.settings.favicon),
          brandColor: clean(body.brandColor, db.settings.brandColor),
          ctaText: clean(body.ctaText, db.settings.ctaText),
          footerText: clean(body.footerText, db.settings.footerText),
          disclaimer: clean(body.disclaimer, db.settings.disclaimer),
          privacyPolicy: clean(body.privacyPolicy, db.settings.privacyPolicy),
          affiliatePolicy: clean(body.affiliatePolicy, db.settings.affiliatePolicy),
          supportedMarketplaces: Array.isArray(body.supportedMarketplaces) ? body.supportedMarketplaces.map(clean).filter(Boolean) : db.settings.supportedMarketplaces,
          socialLinks: body.socialLinks || db.settings.socialLinks || {},
          analytics: {
            googleAnalyticsId: clean(body.analytics?.googleAnalyticsId, db.settings.analytics?.googleAnalyticsId),
            metaPixelId: clean(body.analytics?.metaPixelId, db.settings.analytics?.metaPixelId),
            tiktokPixelId: clean(body.analytics?.tiktokPixelId, db.settings.analytics?.tiktokPixelId)
          }
        };
        return db.settings;
      });
      return send(res, 200, settings);
    }

    const collection = parts[2];
    if (normalizers[collection]) {
      if (req.method === "GET") return send(res, 200, (await readDbStore())[collection]);
      if (req.method === "POST") {
        const body = await readBody(req);
        const item = await updateDb(db => {
          const item = normalizers[collection](body, {}, db);
          db[collection].unshift(item);
          return item;
        });
        return send(res, 201, item);
      }
      if (req.method === "PUT") {
        const body = await readBody(req);
        const next = await updateDb(db => {
          const item = db[collection].find(x => x.id === parts[3]);
          if (!item) throw new Error("Not found");
          const next = normalizers[collection](body, item, db);
          db[collection] = db[collection].map(x => x.id === parts[3] ? next : x);
          return next;
        });
        return send(res, 200, next);
      }
      if (req.method === "DELETE") {
        await updateDb(db => {
          const before = db[collection].length;
          db[collection] = db[collection].filter(x => x.id !== parts[3]);
          if (before === db[collection].length) throw new Error("Not found");
        });
        return send(res, 200, { ok: true });
      }
    }

    if (req.method === "POST" && url.pathname === "/api/admin/import") {
      const body = await readBody(req);
      if (!Array.isArray(body.products)) throw new Error("File import cần có mảng products");
      await updateDb(db => {
        body.products.forEach(product => db.products.unshift(normalizeProduct(product, {}, db)));
      });
      return send(res, 200, { ok: true, imported: body.products.length });
    }

    send(res, 404, { error: "API not found" });
  } catch (error) {
    send(res, 400, { error: error.message });
  }
}

async function serveStatic(req, res) {
  const url = new URL(req.url, `http://${req.headers.host}`);
  if (url.pathname === "/robots.txt") return send(res, 200, "User-agent: *\nAllow: /\nSitemap: /sitemap.xml", { "Content-Type": "text/plain; charset=utf-8" });
  if (url.pathname === "/sitemap.xml") {
    const db = publicDb(await readDbStore());
    const host = requestOrigin(req);
    const pages = ["", "products", "categories", "deals", "compare", "blog", "privacy", "affiliate-policy", "contact", ...db.products.map(p => `products/${p.slug}`), ...db.categories.map(c => `categories/${c.slug}`), ...db.articles.map(a => `blog/${a.slug}`), ...db.landings.map(l => `landing/${l.slug}`)];
    return send(res, 200, `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${pages.map(p => `<url><loc>${host}/${p}</loc></url>`).join("")}</urlset>`, { "Content-Type": "application/xml; charset=utf-8" });
  }
  let filePath = path.normalize(path.join(PUBLIC_DIR, url.pathname === "/" ? "index.html" : url.pathname));
  if (!filePath.startsWith(PUBLIC_DIR)) return send(res, 403, "Forbidden");
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) filePath = path.join(PUBLIC_DIR, "index.html");
  const ext = path.extname(filePath);
  res.writeHead(200, {
    "Content-Type": mime[ext] || "application/octet-stream",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Cache-Control": ext === ".html" ? "no-store" : "public, max-age=3600"
  });
  fs.createReadStream(filePath).pipe(res);
}

function requestHandler(req, res) {
  const task = req.url.startsWith("/api/") ? handleApi(req, res) : serveStatic(req, res);
  Promise.resolve(task).catch(error => send(res, 500, { error: error.message || "Internal server error" }));
}

if (require.main === module) {
  http.createServer(requestHandler).listen(PORT, () => {
    console.log(`Affiliate hub running at http://localhost:${PORT}`);
    console.log(`Admin demo: ${ADMIN_USER} / ${ADMIN_PASSWORD}`);
  });
}

module.exports = requestHandler;
