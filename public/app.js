const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const app = $("#app");
const state = { data: null, admin: null, compare: JSON.parse(localStorage.getItem("compare") || "[]") };

const api = async (url, options = {}) => {
  const token = localStorage.getItem("adminToken");
  const res = await fetch(url, {
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(options.headers || {}) },
    ...options
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Có lỗi xảy ra");
  return data;
};

const esc = value => String(value ?? "").replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
const vnd = value => Number(value || 0).toLocaleString("vi-VN") + "đ";
const lines = value => String(value || "").split("\n").map(x => x.trim()).filter(Boolean);
const toLines = list => (list || []).join("\n");
const slug = value => String(value || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const byId = (items, id) => (items || []).find(x => x.id === id);
const source = () => new URLSearchParams(location.search).get("utm_source") || new URLSearchParams(location.search).get("source") || "direct";
const toast = msg => { const t = $("#toast"); t.textContent = msg; t.classList.add("show"); setTimeout(() => t.classList.remove("show"), 2600); };
const go = path => { history.pushState({}, "", path); router(); };

document.addEventListener("click", event => {
  const link = event.target.closest("[data-link]");
  if (link) { event.preventDefault(); go(link.getAttribute("href")); }
  const cta = event.target.closest("[data-affiliate]");
  if (cta) track("click", cta.dataset.target, cta.dataset.id, cta.dataset.position, cta.dataset.marketplace);
});
document.addEventListener("change", async event => {
  const fileInput = event.target.closest("[data-image-file]");
  if (!fileInput) return;
  const file = fileInput.files?.[0];
  if (!file) return;
  if (!file.type.startsWith("image/")) return toast("File ảnh không hợp lệ");
  setImageValue(fileInput.dataset.imageFile, await fileToDataUrl(file), document);
});
document.addEventListener("paste", async event => {
  const modal = $("#modal.open");
  if (!modal) return;
  const item = [...(event.clipboardData?.items || [])].find(x => x.type.startsWith("image/"));
  const targetName = $("[data-image-file]", modal)?.dataset.imageFile;
  if (!item || !targetName) return;
  setImageValue(targetName, await fileToDataUrl(item.getAsFile()), modal);
  toast("Đã dán ảnh vào sản phẩm");
});
window.addEventListener("popstate", router);

async function loadPublic() {
  state.data = await api("/api/public");
  document.documentElement.style.setProperty("--brand", state.data.settings.brandColor || "#0f766e");
  return state.data;
}

async function loadAdmin() {
  state.admin = await api("/api/admin/all");
  state.data = state.admin;
  document.documentElement.style.setProperty("--brand", state.admin.settings.brandColor || "#0f766e");
  return state.admin;
}

function setMeta(title, description, image) {
  const site = state.data?.settings?.siteName || "DealHub Việt";
  document.title = title ? `${title} | ${site}` : site;
  $("meta[name='description']")?.setAttribute("content", description || state.data?.settings?.footerText || "");
  upsertMeta("property", "og:title", title || site);
  upsertMeta("property", "og:description", description || "");
  if (image) upsertMeta("property", "og:image", image);
}

function upsertMeta(attr, key, content) {
  let node = $(`meta[${attr}="${key}"]`);
  if (!node) { node = document.createElement("meta"); node.setAttribute(attr, key); document.head.appendChild(node); }
  node.setAttribute("content", content);
}

function track(type, target, targetId, position = "unknown", marketplace = "unknown") {
  api("/api/track", { method: "POST", body: JSON.stringify({ type, target, targetId, position, marketplace, source: source() }) }).catch(() => {});
}

function publicLayout(content) {
  const s = state.data.settings;
  app.innerHTML = `
    <header class="site-header">
      <div class="container nav">
        <a class="brand" href="/" data-link><span class="brand-mark">${esc((s.siteName || "D")[0])}</span>${esc(s.siteName)}</a>
        <nav class="nav-links">
          <a href="/" data-link>Trang chủ</a><a href="/categories" data-link>Danh mục</a><a href="/products" data-link>Sản phẩm nổi bật</a><a href="/deals" data-link>Mã giảm giá</a><a href="/blog" data-link>Blog/Tư vấn</a><a href="#contact">Liên hệ</a><a href="/admin/login" data-link>Admin</a>
        </nav>
      </div>
    </header>
    ${content}
    <footer class="footer" id="contact"><div class="container footer-grid">
      <div><strong>${esc(s.siteName)}</strong><p>${esc(s.footerText)}</p><p class="fine">${esc(s.disclaimer)}</p></div>
      <div><a href="/products" data-link>Sản phẩm</a><a href="/deals" data-link>Deal</a><a href="/blog" data-link>Tư vấn</a><a href="/affiliate-policy" data-link>Chính sách affiliate</a><a href="/privacy" data-link>Bảo mật</a><a href="/admin/login" data-link>Quản trị</a></div>
      <div><strong>Liên hệ</strong><p>Facebook, TikTok, YouTube cấu hình trong admin.</p><p class="fine">${esc(s.affiliatePolicy)}</p></div>
    </div></footer>`;
}

function productCard(p, compact = false) {
  const cat = byId(state.data.categories, p.categoryId);
  const tags = (p.tagIds || []).map(id => byId(state.data.tags, id)).filter(Boolean);
  return `<article class="product-card">
    <a href="/products/${esc(p.slug)}" data-link class="product-image"><img src="${esc(p.image)}" alt="${esc(p.name)}" loading="lazy"></a>
    <div class="product-body">
      <div class="card-top"><span class="market">${esc(p.marketplace)}</span>${p.badge ? `<span class="badge">${esc(p.badge)}</span>` : ""}</div>
      <h3><a href="/products/${esc(p.slug)}" data-link>${esc(p.name)}</a></h3>
      <p>${esc(p.shortDescription)}</p>
      <div class="tag-row">${tags.slice(0, 3).map(t => `<span style="--tag:${esc(t.color)}">${esc(t.name)}</span>`).join("")}</div>
      <div class="price-row"><strong>${vnd(p.price)}</strong>${p.originalPrice ? `<del>${vnd(p.originalPrice)}</del>` : ""}${p.discountPercent ? `<em>-${p.discountPercent}%</em>` : ""}</div>
      ${p.rating ? `<div class="rating">★ ${esc(p.rating)} - dữ liệu thật</div>` : `<div class="fine">Chưa có rating thật</div>`}
      <div class="card-actions">
        <a class="btn" href="${esc(p.affiliateUrl)}" target="_blank" rel="nofollow sponsored noopener" data-affiliate data-target="product" data-id="${esc(p.id)}" data-position="product-card" data-marketplace="${esc(p.marketplace)}">${esc(p.ctaText || "Xem ưu đãi")}</a>
        <a class="btn secondary" href="/products/${esc(p.slug)}" data-link>Chi tiết</a>
        ${compact ? "" : `<button class="icon-btn" title="Thêm so sánh" onclick="toggleCompare('${esc(p.id)}')">⇄</button>`}
      </div>
      <div class="fine">${cat ? esc(cat.name) : ""}</div>
    </div>
  </article>`;
}

window.toggleCompare = id => {
  const set = new Set(state.compare);
  set.has(id) ? set.delete(id) : set.size < 4 ? set.add(id) : toast("Chỉ so sánh tối đa 4 sản phẩm");
  state.compare = [...set];
  localStorage.setItem("compare", JSON.stringify(state.compare));
  toast("Đã cập nhật danh sách so sánh");
};

function filterProducts() {
  const q = ($("#q")?.value || new URLSearchParams(location.search).get("q") || "").toLowerCase();
  const cat = $("#filterCat")?.value || "";
  const market = $("#filterMarket")?.value || "";
  const tag = $("#filterTag")?.value || "";
  const minDiscount = Number($("#filterDiscount")?.value || 0);
  const sort = $("#sort")?.value || "new";
  let items = [...state.data.products].filter(p =>
    (!q || [p.name, p.shortDescription, p.marketplace, ...(p.tagIds || []).map(id => byId(state.data.tags, id)?.name)].join(" ").toLowerCase().includes(q)) &&
    (!cat || p.categoryId === cat) && (!market || p.marketplace === market) && (!tag || (p.tagIds || []).includes(tag)) && (Number(p.discountPercent || 0) >= minDiscount)
  );
  if (sort === "price-asc") items.sort((a, b) => a.price - b.price);
  if (sort === "price-desc") items.sort((a, b) => b.price - a.price);
  if (sort === "clicks") items.sort((a, b) => (b.clicks || 0) - (a.clicks || 0));
  if (sort === "deal") items.sort((a, b) => Number(b.hotDeal) - Number(a.hotDeal) || (b.discountPercent || 0) - (a.discountPercent || 0));
  if (sort === "new") items.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
  $("#productResults").innerHTML = items.length ? items.map(p => productCard(p)).join("") : `<div class="empty">Không tìm thấy sản phẩm phù hợp.</div>`;
}

async function renderHome() {
  await loadPublic();
  setMeta("Affiliate hub đa sàn", state.data.settings.footerText);
  const featured = state.data.products.filter(p => p.featured).slice(0, 4);
  const deals = state.data.products.filter(p => p.hotDeal).slice(0, 4);
  publicLayout(`<main>
    <section class="hero"><div class="container hero-grid">
      <div>
        <span class="eyebrow">Affiliate hub đa sàn</span>
        <h1>Gom deal chăm xe, phụ kiện ô tô - xe máy và dụng cụ garage.</h1>
        <p>So sánh nhanh sản phẩm xe cộ từ Shopee, Lazada, TikTok Shop, Tiki, Amazon và link tùy chỉnh. Nội dung tập trung vào thông số, mức phù hợp và lưu ý sử dụng, không bịa review hay cam kết quá mức.</p>
        <form class="searchbar" onsubmit="event.preventDefault(); go('/products?q=' + encodeURIComponent(this.q.value))"><input name="q" placeholder="Tìm camera hành trình, bơm lốp, phụ gia..." aria-label="Tìm kiếm"><button class="btn">Tìm sản phẩm phù hợp</button></form>
        <div class="hero-actions"><a class="btn" href="/products" data-link>Khám phá sản phẩm xe cộ</a><a class="btn secondary" href="/deals" data-link>Xem deal hôm nay</a></div>
      </div>
      <div class="hero-panel"><img src="${esc(state.data.categories[0].image)}" alt="Affiliate hub xe cộ"><div class="trust-strip"><span>Sàn rõ ràng</span><span>Thông số minh bạch</span><span>Tracking click</span></div></div>
    </div></section>
    <section class="section"><div class="container"><div class="section-head"><div><span class="eyebrow">Danh mục</span><h2>Danh mục nổi bật</h2></div><a href="/categories" data-link>Xem tất cả</a></div><div class="category-grid">${state.data.categories.map(c => categoryCard(c)).join("")}</div></div></section>
    <section class="section alt"><div class="container"><div class="section-head"><div><span class="eyebrow">Nổi bật</span><h2>Sản phẩm được đề xuất</h2></div><a href="/products" data-link>Xem thêm</a></div><div class="product-grid">${featured.map(p => productCard(p)).join("")}</div></div></section>
    <section class="section"><div class="container"><div class="section-head"><div><span class="eyebrow">Ưu đãi</span><h2>Deal tốt và ưu đãi hot</h2></div><a href="/deals" data-link>Vào trang deal</a></div><p class="notice">Giá và ưu đãi có thể thay đổi theo thời gian trên từng sàn.</p><div class="product-grid">${deals.map(p => productCard(p)).join("")}</div></div></section>
    <section class="section alt"><div class="container steps"><div><h2>Mua qua link affiliate như thế nào?</h2><p>Chọn sản phẩm, đọc điểm phù hợp, bấm CTA để sang sàn và kiểm tra giá mới nhất trước khi thanh toán.</p></div><ol><li>Đọc thông tin và hạn chế.</li><li>Kiểm tra giá, voucher, vận chuyển trên sàn.</li><li>Mua trên sàn theo chính sách của sàn.</li></ol></div></section>
  </main>`);
}

function categoryCard(c) {
  const count = state.data.products.filter(p => p.categoryId === c.id).length;
  return `<a class="category-card" href="/categories/${esc(c.slug)}" data-link><img src="${esc(c.image)}" alt="${esc(c.name)}" loading="lazy"><strong>${esc(c.name)}</strong><p>${esc(c.description)}</p><span>${count} sản phẩm</span></a>`;
}

async function renderProducts() {
  await loadPublic();
  setMeta("Danh sách sản phẩm", "Tìm, lọc và so sánh sản phẩm affiliate đa sàn.");
  publicLayout(`<main class="section"><div class="container">
    <div class="section-head"><div><span class="eyebrow">Catalog</span><h1>Danh sách sản phẩm</h1></div><a href="/compare" data-link>So sánh (${state.compare.length})</a></div>
    ${filters()}
    <div id="productResults" class="product-grid"></div>
  </div></main>`);
  $("#q").value = new URLSearchParams(location.search).get("q") || "";
  $$(".filters input,.filters select").forEach(el => el.addEventListener("input", filterProducts));
  filterProducts();
}

function filters() {
  const markets = [...new Set(state.data.products.map(p => p.marketplace))];
  return `<div class="filters">
    <input id="q" placeholder="Tìm sản phẩm, danh mục, tag, sàn">
    <select id="filterCat"><option value="">Tất cả danh mục</option>${state.data.categories.map(c => `<option value="${c.id}">${esc(c.name)}</option>`).join("")}</select>
    <select id="filterMarket"><option value="">Tất cả sàn</option>${markets.map(m => `<option>${esc(m)}</option>`).join("")}</select>
    <select id="filterTag"><option value="">Tất cả tag</option>${state.data.tags.map(t => `<option value="${t.id}">${esc(t.name)}</option>`).join("")}</select>
    <select id="filterDiscount"><option value="0">Mọi mức giảm</option><option value="20">Từ 20%</option><option value="30">Từ 30%</option></select>
    <select id="sort"><option value="new">Mới nhất</option><option value="price-asc">Giá thấp đến cao</option><option value="price-desc">Giá cao đến thấp</option><option value="clicks">Nhiều lượt click</option><option value="deal">Deal nổi bật</option></select>
  </div>`;
}

async function renderProduct(slugValue) {
  await loadPublic();
  const p = state.data.products.find(x => x.slug === slugValue);
  if (!p) return notFound();
  track("view", "product", p.id, "detail-page", p.marketplace);
  setMeta(p.seoTitle || p.name, p.metaDescription || p.shortDescription, p.ogImage || p.image);
  const related = state.data.products.filter(x => x.id !== p.id && x.categoryId === p.categoryId).slice(0, 3);
  publicLayout(`<main>
    <section class="product-detail"><div class="container detail-grid">
      <div><img class="detail-main" src="${esc(p.image)}" alt="${esc(p.name)}">${(p.gallery || []).length ? `<div class="thumb-row">${p.gallery.map(img => `<img src="${esc(img)}" alt="${esc(p.name)}" loading="lazy">`).join("")}</div>` : ""}</div>
      <div class="detail-info">
        <span class="market">${esc(p.marketplace)}</span><h1>${esc(p.name)}</h1><p>${esc(p.shortDescription)}</p>
        <div class="price-row big"><strong>${vnd(p.price)}</strong>${p.originalPrice ? `<del>${vnd(p.originalPrice)}</del>` : ""}${p.discountPercent ? `<em>-${p.discountPercent}%</em>` : ""}</div>
        <a class="btn wide" href="${esc(p.affiliateUrl)}" target="_blank" rel="nofollow sponsored noopener" data-affiliate data-target="product" data-id="${esc(p.id)}" data-position="detail-primary" data-marketplace="${esc(p.marketplace)}">${esc(p.ctaText)}</a>
        <div class="alt-links">${(p.links || []).map(l => `<a class="btn secondary" href="${esc(l.url)}" target="_blank" rel="nofollow sponsored noopener" data-affiliate data-target="product" data-id="${esc(p.id)}" data-position="detail-secondary" data-marketplace="${esc(l.marketplace)}">${esc(l.cta || l.marketplace)}</a>`).join("")}</div>
        <p class="notice">Giá, voucher, freeship và tồn kho có thể thay đổi trên từng sàn. Hãy kiểm tra lại trước khi mua.</p>
      </div>
    </div></section>
    <section class="section"><div class="container info-grid">${infoBlock("Lợi ích chính", p.benefits)}${tableBlock("Thông số nổi bật", p.features)}${infoBlock("Ưu điểm", p.pros)}${infoBlock("Hạn chế", p.cons)}${infoBlock("Phù hợp với ai", p.goodFor)}${infoBlock("Không phù hợp với ai", p.notFor)}</div></section>
    <section class="section alt"><div class="container"><h2>FAQ sản phẩm</h2>${(p.faq || []).map(f => `<details open><summary>${esc(f.question)}</summary><p>${esc(f.answer)}</p></details>`).join("") || `<p class="empty">Chưa có FAQ.</p>`}<p class="fine">Disclaimer: ${esc(state.data.settings.disclaimer)} ${p.categoryId === "cat_beauty" ? "Hiệu quả mỹ phẩm có thể khác nhau tùy người dùng." : ""}</p></div></section>
    <section class="section"><div class="container"><h2>Sản phẩm liên quan</h2><div class="product-grid">${related.map(x => productCard(x, true)).join("")}</div></div></section>
    <div class="mobile-sticky"><span>${vnd(p.price)} - ${esc(p.marketplace)}</span><a class="btn" href="${esc(p.affiliateUrl)}" target="_blank" rel="nofollow sponsored noopener" data-affiliate data-target="product" data-id="${esc(p.id)}" data-position="sticky-mobile" data-marketplace="${esc(p.marketplace)}">Xem ưu đãi</a></div>
  </main>`);
}

function infoBlock(title, items) {
  return `<section class="info-card"><h3>${esc(title)}</h3><ul>${(items || []).map(x => `<li>${esc(x)}</li>`).join("") || "<li>Chưa có dữ liệu.</li>"}</ul></section>`;
}

function tableBlock(title, rows) {
  return `<section class="info-card"><h3>${esc(title)}</h3><table>${(rows || []).map(r => `<tr><td>${esc(r.name)}</td><td>${esc(r.value)}</td></tr>`).join("") || "<tr><td>Đang cập nhật</td><td></td></tr>"}</table></section>`;
}

async function renderCategories(slugValue) {
  await loadPublic();
  if (!slugValue) {
    setMeta("Danh mục", "Danh sách danh mục sản phẩm affiliate.");
    return publicLayout(`<main class="section"><div class="container"><h1>Danh mục</h1><div class="category-grid">${state.data.categories.map(c => categoryCard(c)).join("")}</div></div></main>`);
  }
  const c = state.data.categories.find(x => x.slug === slugValue);
  if (!c) return notFound();
  setMeta(c.seoTitle || c.name, c.metaDescription || c.description, c.image);
  const items = state.data.products.filter(p => p.categoryId === c.id);
  publicLayout(`<main class="section"><div class="container"><span class="eyebrow">Danh mục</span><h1>${esc(c.name)}</h1><p>${esc(c.description)}</p><div class="product-grid">${items.map(p => productCard(p)).join("")}</div></div></main>`);
}

async function renderDeals() {
  await loadPublic();
  setMeta("Deal và ưu đãi", "Sản phẩm có ưu đãi, voucher, freeship và flash sale.");
  const items = state.data.products.filter(p => p.hotDeal || p.discountPercent >= 20);
  publicLayout(`<main class="section"><div class="container"><span class="eyebrow">Deals</span><h1>Deal tốt / ưu đãi hot</h1><p class="notice">Giá và ưu đãi có thể thay đổi theo thời gian trên từng sàn.</p>${filters()}<div id="productResults" class="product-grid">${items.map(p => productCard(p)).join("")}</div></div></main>`);
  $$(".filters input,.filters select").forEach(el => el.addEventListener("input", filterProducts));
}

async function renderCompare() {
  await loadPublic();
  const selected = state.data.products.filter(p => state.compare.includes(p.id)).slice(0, 4);
  setMeta("So sánh sản phẩm", "So sánh 2-4 sản phẩm theo giá, sàn, tính năng, ưu nhược điểm.");
  publicLayout(`<main class="section"><div class="container"><h1>So sánh sản phẩm</h1><p>Chọn sản phẩm từ trang danh sách để thêm vào bảng so sánh.</p>${selected.length < 2 ? `<div class="empty">Cần chọn ít nhất 2 sản phẩm. <a href="/products" data-link>Chọn sản phẩm</a></div>` : compareTable(selected)}</div></main>`);
}

function compareTable(items) {
  const row = (label, fn) => `<tr><th>${label}</th>${items.map(p => `<td>${fn(p)}</td>`).join("")}</tr>`;
  return `<div class="table-wrap"><table class="compare-table">
    ${row("Sản phẩm", p => `<strong>${esc(p.name)}</strong>`)}
    ${row("Giá", p => vnd(p.price))}
    ${row("Sàn bán", p => esc(p.marketplace))}
    ${row("Tính năng", p => (p.features || []).map(f => `${esc(f.name)}: ${esc(f.value)}`).join("<br>"))}
    ${row("Ưu điểm", p => (p.pros || []).map(esc).join("<br>"))}
    ${row("Hạn chế", p => (p.cons || []).map(esc).join("<br>"))}
    ${row("Phù hợp", p => (p.goodFor || []).map(esc).join("<br>"))}
    ${row("Link mua", p => `<a class="btn small" href="${esc(p.affiliateUrl)}" target="_blank" rel="nofollow sponsored noopener" data-affiliate data-target="product" data-id="${esc(p.id)}" data-position="compare" data-marketplace="${esc(p.marketplace)}">Xem ưu đãi</a>`)}
  </table></div>`;
}

async function renderBlog(slugValue) {
  await loadPublic();
  if (!slugValue) {
    setMeta("Blog tư vấn", "Bài viết review, top list và hướng dẫn chọn sản phẩm.");
    return publicLayout(`<main class="section"><div class="container"><h1>Blog / Tư vấn mua hàng</h1><div class="article-grid">${state.data.articles.map(a => `<article class="article-card"><img src="${esc(a.cover)}" alt="${esc(a.title)}"><div><h2><a href="/blog/${esc(a.slug)}" data-link>${esc(a.title)}</a></h2><p>${esc(a.excerpt)}</p><a href="/blog/${esc(a.slug)}" data-link>Đọc bài</a></div></article>`).join("")}</div></div></main>`);
  }
  const a = state.data.articles.find(x => x.slug === slugValue);
  if (!a) return notFound();
  setMeta(a.seoTitle || a.title, a.metaDescription || a.excerpt, a.cover);
  const products = state.data.products.filter(p => (a.productIds || []).includes(p.id));
  publicLayout(`<main class="article-page"><div class="container"><img class="article-cover" src="${esc(a.cover)}" alt="${esc(a.title)}"><article><h1>${esc(a.title)}</h1><p class="lead">${esc(a.excerpt)}</p><aside class="toc"><strong>Mục lục</strong><a href="#content">Nội dung chính</a><a href="#products">Sản phẩm nhắc tới</a></aside><section id="content"><p>${esc(a.content)}</p></section><section id="products"><h2>Sản phẩm liên quan</h2><div class="product-grid">${products.map(p => productCard(p, true)).join("")}</div></section></article></div></main>`);
}

async function renderLanding(slugValue) {
  await loadPublic();
  const l = state.data.landings.find(x => x.slug === slugValue);
  if (!l) return notFound();
  track("view", "landing", l.id, "landing", l.channel);
  setMeta(l.seoTitle || l.title, l.metaDescription || l.heroText, l.image);
  const products = state.data.products.filter(p => (l.productIds || []).includes(p.id));
  publicLayout(`<main><section class="campaign" style="background-image:url('${esc(l.image)}')"><div class="container campaign-inner"><span class="eyebrow">${esc(l.channel)}</span><h1>${esc(l.heroTitle)}</h1><p>${esc(l.heroText)}</p><a class="btn" href="#deals">Xem deal hôm nay</a></div></section><section id="deals" class="section"><div class="container"><h2>Sản phẩm trong chiến dịch</h2><div class="product-grid">${products.map(p => productCard(p)).join("")}</div></div></section><section class="section alt"><div class="container"><h2>FAQ</h2>${(l.faq || []).map(f => `<details open><summary>${esc(f.question)}</summary><p>${esc(f.answer)}</p></details>`).join("")}</div></section></main>`);
}

async function renderStaticPage(type) {
  await loadPublic();
  const s = state.data.settings;
  const pages = {
    privacy: {
      title: "Chính sách bảo mật",
      body: s.privacyPolicy || "Website chỉ lưu dữ liệu cần thiết cho quản trị nội dung và tracking cơ bản. Không bán dữ liệu cá nhân của người dùng."
    },
    "affiliate-policy": {
      title: "Chính sách affiliate",
      body: s.affiliatePolicy || s.disclaimer || "Website có thể nhận hoa hồng khi bạn mua hàng qua liên kết affiliate. Điều này không làm tăng giá sản phẩm của bạn."
    },
    contact: {
      title: "Liên hệ",
      body: "Bạn có thể cấu hình Facebook, TikTok, YouTube hoặc email liên hệ trong trang Admin -> Cài đặt."
    }
  };
  const page = pages[type] || pages.contact;
  setMeta(page.title, page.body);
  publicLayout(`<main class="section"><div class="container text-page"><span class="eyebrow">${esc(s.siteName)}</span><h1>${esc(page.title)}</h1><p class="lead">${esc(page.body)}</p><div class="info-grid"><section class="info-card"><h3>Minh bạch</h3><p>Giá, voucher, freeship và tồn kho có thể thay đổi trên từng sàn.</p></section><section class="info-card"><h3>Không phóng đại</h3><p>Nội dung chỉ hỗ trợ tham khảo, không cam kết kết quả tuyệt đối.</p></section><section class="info-card"><h3>Link mua</h3><p>CTA affiliate luôn mở sang sàn trong tab mới để bạn kiểm tra trước khi mua.</p></section></div></div></main>`);
}

function notFound() {
  publicLayout(`<main class="section"><div class="container"><div class="empty"><h1>Không tìm thấy nội dung</h1><a class="btn" href="/" data-link>Về trang chủ</a></div></div></main>`);
}

function loginPage() {
  app.innerHTML = `<main class="login-page"><form id="loginForm" class="login-card"><div class="brand"><span class="brand-mark">D</span>Affiliate CMS</div><h1>Đăng nhập admin</h1><label>Tài khoản<input name="username" value="admin" required></label><label>Mật khẩu<input name="password" type="password" value="admin123" required></label><button class="btn wide">Đăng nhập</button><p class="fine">Demo local: admin / admin123. Không dùng cấu hình này cho production.</p></form></main>`;
  $("#loginForm").onsubmit = async e => {
    e.preventDefault();
    try {
      const data = await api("/api/auth/login", { method: "POST", body: JSON.stringify(Object.fromEntries(new FormData(e.target))) });
      localStorage.setItem("adminToken", data.token);
      go("/admin");
    } catch (err) { toast(err.message); }
  };
}

async function adminRoute(path) {
  if (!localStorage.getItem("adminToken")) return go("/admin/login");
  try { await loadAdmin(); } catch { localStorage.removeItem("adminToken"); return go("/admin/login"); }
  const section = path.split("/")[2] || "dashboard";
  if (section === "products") return adminProducts();
  if (section === "categories") return adminSimple("categories", "Danh mục", categoryFields);
  if (section === "tags") return adminSimple("tags", "Tag", tagFields);
  if (section === "articles") return adminSimple("articles", "Bài viết", articleFields);
  if (section === "landings") return adminSimple("landings", "Landing page", landingFields);
  if (section === "media") return adminSimple("media", "Media", mediaFields);
  if (section === "analytics") return adminAnalytics();
  if (section === "settings") return adminSettings();
  return adminDashboard();
}

function adminLayout(active, content) {
  const links = [["dashboard", "Dashboard", "/admin"], ["products", "Sản phẩm", "/admin/products"], ["categories", "Danh mục", "/admin/categories"], ["tags", "Tag", "/admin/tags"], ["articles", "Bài viết", "/admin/articles"], ["landings", "Landing", "/admin/landings"], ["media", "Media", "/admin/media"], ["analytics", "Tracking", "/admin/analytics"], ["settings", "Cài đặt", "/admin/settings"]];
  app.innerHTML = `<div class="admin-shell"><aside class="sidebar"><div class="brand"><span class="brand-mark">D</span>CMS</div>${links.map(l => `<a class="${active === l[0] ? "active" : ""}" href="${l[2]}" data-link>${l[1]}</a>`).join("")}<button class="btn secondary" onclick="logout()">Đăng xuất</button></aside><main class="admin-main">${content}</main></div>`;
}

window.logout = async () => { await api("/api/auth/logout", { method: "POST" }).catch(() => {}); localStorage.removeItem("adminToken"); go("/admin/login"); };

async function adminDashboard() {
  const d = await api("/api/admin/dashboard");
  adminLayout("dashboard", `<h1>Dashboard</h1><div class="stat-grid">${stat("Sản phẩm", d.totalProducts)}${stat("Danh mục", d.totalCategories)}${stat("Landing/Article", d.totalLandings + d.totalArticles)}${stat("Views", d.views)}${stat("Clicks", d.clicks)}${stat("CTR", d.ctr + "%")}</div><div class="admin-grid"><section class="panel"><h2>Top click</h2>${miniList(d.topProducts)}</section><section class="panel"><h2>CTR cao</h2>${miniList(d.topCtrProducts, true)}</section><section class="panel"><h2>Top sàn</h2>${d.topMarketplaces.map(m => `<p><strong>${esc(m.name)}</strong> - ${m.clicks} click / ${m.products} sản phẩm</p>`).join("")}</section><section class="panel"><h2>Draft/ẩn</h2>${miniList(d.draftProducts)}</section></div>`);
}

function stat(label, value) { return `<div class="stat"><span>${label}</span><strong>${value}</strong></div>`; }
function miniList(items, ctr = false) { return (items || []).map(p => `<p><strong>${esc(p.name)}</strong><br><span>${p.clicks || 0} click${ctr ? ` / ${Math.max(1, p.views || 0)} view` : ""}</span></p>`).join("") || `<p class="empty">Chưa có dữ liệu.</p>`; }

function adminProducts() {
  const rows = state.admin.products.map(p => `<tr><td><img class="mini" src="${esc(p.image)}" alt=""></td><td><strong>${esc(p.name)}</strong><br><span>${esc(p.marketplace)} - ${esc(p.status)}</span></td><td>${vnd(p.price)}</td><td>${p.clicks || 0}</td><td><button onclick="editProduct('${p.id}')">Sửa</button><button onclick="duplicateProduct('${p.id}')">Nhân bản</button><button onclick="deleteItem('products','${p.id}')">Xóa</button></td></tr>`).join("");
  adminLayout("products", `<div class="section-head"><h1>Quản lý sản phẩm xe cộ</h1><button class="btn" onclick="editProduct()">Thêm thủ công</button></div>
    <div class="panel quick-create">
      <h2>Tạo nhanh từ link affiliate / link sản phẩm</h2>
      <p class="fine">Dán link Shopee, Lazada, TikTok Shop, Tiki, Amazon hoặc link tùy chỉnh. Hệ thống sẽ tạo sản phẩm nháp với cấu trúc nội dung chuẩn ngành xe để bạn kiểm tra và publish.</p>
      <div class="quick-row"><input id="quickUrl" placeholder="https://shopee.vn/... hoặc link affiliate của bạn"><button class="btn" onclick="quickCreateProduct()">Tạo nháp từ link</button></div>
    </div>
    <div class="panel"><input id="adminSearch" placeholder="Tìm sản phẩm trong bảng" oninput="filterAdminTable(this.value)"><table class="admin-table"><thead><tr><th>Ảnh</th><th>Sản phẩm</th><th>Giá</th><th>Click</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>
    <div class="panel"><h2>Import / Export JSON</h2><textarea id="importJson" placeholder='{"products":[...]}'></textarea><button onclick="importProducts()">Import</button><button onclick="downloadJson()">Export toàn bộ</button></div>`);
}

window.filterAdminTable = q => $$(".admin-table tbody tr").forEach(tr => tr.hidden = !tr.textContent.toLowerCase().includes(q.toLowerCase()));
window.downloadJson = () => {
  const blob = new Blob([JSON.stringify(state.admin, null, 2)], { type: "application/json" });
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "affiliate-hub-export.json"; a.click();
};
window.importProducts = async () => {
  try { await api("/api/admin/import", { method: "POST", body: $("#importJson").value }); toast("Đã import"); adminRoute(location.pathname); } catch (e) { toast(e.message); }
};
window.duplicateProduct = async id => {
  const p = { ...byId(state.admin.products, id) }; delete p.id; p.name += " (copy)"; p.slug += "-copy";
  await api("/api/admin/products", { method: "POST", body: JSON.stringify(p) }); adminRoute(location.pathname);
};
window.deleteItem = async (collection, id) => {
  if (!confirm("Xóa mục này?")) return;
  await api(`/api/admin/${collection}/${id}`, { method: "DELETE" }); toast("Đã xóa"); adminRoute(location.pathname);
};

window.editProduct = id => {
  const p = id ? byId(state.admin.products, id) : { status: "draft", marketplace: "Shopee", tagIds: [], links: [], features: [], faq: [] };
  const body = productFields(p);
  openForm(id ? "Sửa sản phẩm" : "Thêm sản phẩm", body, async raw => {
    const data = normalizeProductForm(raw);
    if (!data.name || !data.affiliateUrl) throw new Error("Tên sản phẩm và link affiliate là bắt buộc");
    data.price = Number(data.price || 0); data.originalPrice = Number(data.originalPrice || 0); data.discountPercent = Number(data.discountPercent || 0);
    ["benefits", "pros", "cons", "goodFor", "notFor", "gallery"].forEach(k => data[k] = lines(data[k]));
    data.features = parsePairs(data.features); data.faq = parseFaq(data.faq); data.links = parsePairs(data.links, "marketplace", "url");
    await api(`/api/admin/products${id ? "/" + id : ""}`, { method: id ? "PUT" : "POST", body: JSON.stringify(data) });
    toast("Đã lưu sản phẩm"); adminRoute("/admin/products");
  }, "Đăng");
};

window.quickCreateProduct = async () => {
  const url = $("#quickUrl").value.trim();
  if (!/^https?:\/\//i.test(url)) return toast("Vui lòng dán URL hợp lệ bắt đầu bằng http hoặc https");
  try {
    await api("/api/admin/products/from-url", { method: "POST", body: JSON.stringify({ url }) });
    toast("Đã tạo sản phẩm nháp từ link. Hãy mở sửa để bổ sung thông tin thật trước khi publish.");
    adminRoute("/admin/products");
  } catch (err) {
    toast(err.message);
  }
};

function normalizeProductForm(data) {
  const tagIds = Array.isArray(data.tagIds) ? data.tagIds : (data.tagIds ? [data.tagIds] : []);
  if (data.hotDeal === "on") tagIds.push("tag_hot");
  if (data.bestSeller === "on") tagIds.push("tag_best");
  return {
    ...data,
    tagIds: [...new Set(tagIds)],
    featured: data.featured === "on",
    hotDeal: data.hotDeal === "on",
    bestSeller: data.bestSeller === "on"
  };
}
function adminSimple(collection, title, fieldsFn) {
  const rows = state.admin[collection].map(item => `<tr><td><strong>${esc(item.name || item.title)}</strong><br><span>${esc(item.slug || item.url || "")}</span></td><td>${esc(item.status || item.color || item.type || "")}</td><td><button onclick="editSimple('${collection}','${item.id}')">Sửa</button><button onclick="deleteItem('${collection}','${item.id}')">Xóa</button></td></tr>`).join("");
  adminLayout(collection, `<div class="section-head"><h1>Quản lý ${title}</h1><button class="btn" onclick="editSimple('${collection}')">Thêm</button></div><div class="panel"><table class="admin-table"><tbody>${rows}</tbody></table></div>`);
}

const categoryFields = x => `${input("name","Tên danh mục",x.name,true)}${input("slug","Slug",x.slug)}${input("parentId","Danh mục cha ID",x.parentId)}${input("image","Ảnh đại diện",x.image)}${textarea("description","Mô tả",x.description)}${input("seoTitle","SEO title",x.seoTitle)}${textarea("metaDescription","Meta description",x.metaDescription)}${input("order","Thứ tự",x.order)}${select("status","Trạng thái",[["published","published"],["hidden","hidden"]],x.status)}`;
const tagFields = x => `${input("name","Tên tag",x.name,true)}${input("slug","Slug",x.slug)}${input("color","Màu",x.color)}`;
const articleFields = x => `${input("title","Tiêu đề",x.title,true)}${input("slug","Slug",x.slug)}${input("cover","Ảnh cover",x.cover)}${textarea("excerpt","Mô tả ngắn",x.excerpt)}${textarea("content","Nội dung",x.content)}${input("productIds","Product IDs", (x.productIds || []).join(","))}${input("seoTitle","SEO title",x.seoTitle)}${textarea("metaDescription","Meta description",x.metaDescription)}${select("status","Trạng thái",[["published","published"],["draft","draft"]],x.status)}`;
const landingFields = x => `${input("title","Tên landing",x.title,true)}${input("slug","Slug",x.slug)}${input("channel","Kênh chiến dịch",x.channel)}${input("heroTitle","Hero title",x.heroTitle)}${textarea("heroText","Hero text",x.heroText)}${input("image","Ảnh hero",x.image)}${input("productIds","Product IDs", (x.productIds || []).join(","))}${textarea("faq","FAQ: câu hỏi|trả lời",faqToText(x.faq))}${input("seoTitle","SEO title",x.seoTitle)}${textarea("metaDescription","Meta description",x.metaDescription)}${select("status","Trạng thái",[["published","published"],["draft","draft"]],x.status)}`;
const mediaFields = x => `${input("name","Tên ảnh",x.name,true)}${input("url","URL hoặc data URL",x.url,true)}${input("alt","Alt text",x.alt)}${input("type","Loại",x.type || "image")}`;

window.editSimple = (collection, id) => {
  const item = id ? byId(state.admin[collection], id) : {};
  const fields = { categories: categoryFields, tags: tagFields, articles: articleFields, landings: landingFields, media: mediaFields }[collection](item);
  openForm(id ? "Sửa" : "Thêm", `<div class="form-grid">${fields}</div>`, async data => {
    if (data.productIds) data.productIds = data.productIds.split(",").map(x => x.trim()).filter(Boolean);
    if (data.faq) data.faq = parseFaq(data.faq);
    await api(`/api/admin/${collection}${id ? "/" + id : ""}`, { method: id ? "PUT" : "POST", body: JSON.stringify(data) });
    toast("Đã lưu"); adminRoute(`/admin/${collection}`);
  });
};

function adminAnalytics() {
  const events = state.admin.events.slice(-200).reverse();
  adminLayout("analytics", `<h1>Tracking</h1><div class="stat-grid">${stat("Events", state.admin.events.length)}${stat("Click", state.admin.events.filter(e => e.type === "click").length)}${stat("View", state.admin.events.filter(e => e.type === "view").length)}</div><div class="panel"><table class="admin-table"><thead><tr><th>Thời gian</th><th>Loại</th><th>Target</th><th>CTA</th><th>Sàn</th><th>Nguồn</th></tr></thead><tbody>${events.map(e => `<tr><td>${esc(e.createdAt)}</td><td>${esc(e.type)}</td><td>${esc(e.targetId)}</td><td>${esc(e.position)}</td><td>${esc(e.marketplace)}</td><td>${esc(e.source)}</td></tr>`).join("")}</tbody></table></div>`);
}

function adminSettings() {
  const s = state.admin.settings;
  adminLayout("settings", `<h1>Cài đặt chung</h1><form id="settingsForm" class="panel form-grid">${input("siteName","Tên website",s.siteName)}${input("logo","Logo URL",s.logo)}${input("favicon","Favicon URL",s.favicon)}${input("brandColor","Màu thương hiệu",s.brandColor)}${input("ctaText","CTA mặc định",s.ctaText)}${textarea("footerText","Footer",s.footerText)}${textarea("disclaimer","Disclaimer affiliate",s.disclaimer)}${textarea("privacyPolicy","Chính sách bảo mật",s.privacyPolicy)}${textarea("affiliatePolicy","Chính sách affiliate",s.affiliatePolicy)}${input("supportedMarketplaces","Sàn hỗ trợ",s.supportedMarketplaces.join(","))}${input("ga","Google Analytics ID",s.analytics.googleAnalyticsId)}${input("meta","Meta Pixel ID",s.analytics.metaPixelId)}${input("tiktok","TikTok Pixel ID",s.analytics.tiktokPixelId)}<button class="btn">Lưu cài đặt</button></form>`);
  $("#settingsForm").onsubmit = async e => {
    e.preventDefault();
    const d = Object.fromEntries(new FormData(e.target));
    await api("/api/admin/settings", { method: "PUT", body: JSON.stringify({ ...d, supportedMarketplaces: d.supportedMarketplaces.split(",").map(x => x.trim()), analytics: { googleAnalyticsId: d.ga, metaPixelId: d.meta, tiktokPixelId: d.tiktok } }) });
    toast("Đã lưu cài đặt"); adminRoute("/admin/settings");
  };
}

function input(name, label, value = "", required = false) { return `<label>${label}<input name="${name}" value="${esc(value)}" ${required ? "required" : ""}></label>`; }
function numberInput(name, label, value = "") { return `<label>${label}<input name="${name}" type="number" min="0" step="1" value="${esc(value || "")}"></label>`; }
function textarea(name, label, value = "") { return `<label>${label}<textarea name="${name}">${esc(value)}</textarea></label>`; }
function select(name, label, options, value = "") { return `<label>${label}<select name="${name}">${options.map(o => `<option value="${esc(o[0])}" ${o[0] === value ? "selected" : ""}>${esc(o[1])}</option>`).join("")}</select></label>`; }
function parsePairs(text, a = "name", b = "value") { return lines(text).map(x => { const [left, ...right] = x.split("|"); return { [a]: left.trim(), [b]: right.join("|").trim() }; }).filter(x => x[a]); }
function parseFaq(text) { return parsePairs(text, "question", "answer"); }
function pairsToText(rows = [], a = "name", b = "value") { return rows.map(r => `${r[a] || ""}|${r[b] || ""}`).join("\n"); }
function faqToText(rows = []) { return pairsToText(rows, "question", "answer"); }

function imageInput(name, label, value = "") {
  return `<label>${label}
    <input name="${name}" value="${esc(value)}" placeholder="Dán URL ảnh, paste ảnh, hoặc chọn file bên dưới">
    <input type="file" accept="image/*" data-image-file="${name}">
    <span class="fine">Có thể dán ảnh trực tiếp vào form bằng Ctrl+V. Ảnh từ máy sẽ được lưu dạng data URL trong JSON.</span>
    <img class="image-preview" data-image-preview="${name}" src="${esc(value || "")}" alt="">
  </label>`;
}

function setupImageInputs(root = document) {
  $$("[data-image-file]", root).forEach(fileInput => {
    fileInput.onchange = async () => {
      const file = fileInput.files?.[0];
      if (!file) return;
      if (!file.type.startsWith("image/")) return toast("File ảnh không hợp lệ");
      const dataUrl = await fileToDataUrl(file);
      setImageValue(fileInput.dataset.imageFile, dataUrl, root);
    };
  });
  root.addEventListener("paste", async event => {
    const item = [...(event.clipboardData?.items || [])].find(x => x.type.startsWith("image/"));
    if (!item) return;
    const targetName = $("[data-image-file]", root)?.dataset.imageFile;
    if (!targetName) return;
    const dataUrl = await fileToDataUrl(item.getAsFile());
    setImageValue(targetName, dataUrl, root);
    toast("Đã dán ảnh vào sản phẩm");
  });
}

function setImageValue(name, value, root = document) {
  const input = $(`input[name="${name}"]`, root);
  const preview = $(`[data-image-preview="${name}"]`, root);
  if (input) input.value = value;
  if (preview) preview.src = value;
}

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function productQuickToggles(p) {
  const tagIds = p.tagIds || [];
  const tagToggle = (id, label) => `<label class="pill-check"><input type="checkbox" name="tagIds" value="${id}" ${tagIds.includes(id) ? "checked" : ""}><span>${label}</span></label>`;
  return `<div class="quick-toggle-grid">
    <label class="pill-check"><input type="checkbox" name="hotDeal" ${p.hotDeal ? "checked" : ""}><span>Deal bật</span></label>
    <label class="pill-check"><input type="checkbox" name="bestSeller" ${p.bestSeller ? "checked" : ""}><span>Bán chạy</span></label>
    ${tagToggle("tag_ship", "Freeship")}
    ${tagToggle("tag_good", "Giá tốt")}
    ${tagToggle("tag_car", "Cho ô tô")}
    ${tagToggle("tag_bike", "Cho xe máy")}
    ${tagToggle("tag_new", "Mới cập nhật")}
    ${tagToggle("tag_worth", "Đáng mua")}
    <label class="pill-check"><input type="checkbox" name="featured" ${p.featured ? "checked" : ""}><span>Nổi bật</span></label>
  </div>`;
}

function productFields(p) {
  return `<div class="product-form product-editor">
    <section class="form-section">
      <h3>Thông tin bắt buộc</h3>
      <div class="form-grid two-col">
        ${input("name", "Tên sản phẩm", p.name, true)}
        ${input("affiliateUrl", "Link affiliate chính", p.affiliateUrl, true)}
        ${select("marketplace", "Sàn bán hàng", state.admin.settings.supportedMarketplaces.map(m => [m, m]), p.marketplace)}
        ${select("categoryId", "Danh mục", state.admin.categories.map(c => [c.id, c.name]), p.categoryId)}
        ${numberInput("price", "Giá hiện tại", p.price)}
        ${numberInput("originalPrice", "Giá gốc", p.originalPrice)}
        ${numberInput("discountPercent", "% giảm giá", p.discountPercent)}
        ${input("badge", "Badge ưu đãi", p.badge)}
        ${imageInput("image", "Ảnh chính", p.image)}
        ${select("status", "Trạng thái", [["draft","Draft"],["published","Published"],["hidden","Hidden"]], p.status || "draft")}
      </div>
      <label class="full-field">Mô tả ngắn<textarea name="shortDescription" class="large-textarea">${esc(p.shortDescription || "")}</textarea></label>
    </section>

    <section class="form-section compact-section">
      <h3>Tag lựa chọn nhanh</h3>
      ${productQuickToggles(p)}
    </section>

    <section class="form-section advanced-section">
      <h3>Nội dung tư vấn, thông số và SEO nâng cao</h3>
      <div class="form-grid two-col">
        ${input("slug", "Slug URL", p.slug)}
        ${input("sku", "SKU/Mã nội bộ", p.sku)}
        ${input("ctaText", "CTA text", p.ctaText)}
        ${input("seoTitle", "SEO title", p.seoTitle)}
        ${input("ogImage", "Open Graph Image", p.ogImage)}
        ${input("rating", "Rating thật nếu có", p.rating || "")}
      </div>
      <label class="full-field">Mô tả chi tiết<textarea name="description" class="large-textarea">${esc(p.description || "")}</textarea></label>
      <div class="form-grid two-col list-grid">
        ${textarea("benefits", "Lợi ích chính", toLines(p.benefits))}
        ${textarea("features", "Thông số (tên|giá trị)", pairsToText(p.features))}
        ${textarea("pros", "Ưu điểm", toLines(p.pros))}
        ${textarea("cons", "Hạn chế", toLines(p.cons))}
        ${textarea("goodFor", "Phù hợp với ai", toLines(p.goodFor))}
        ${textarea("notFor", "Không phù hợp với ai", toLines(p.notFor))}
        ${textarea("faq", "FAQ (câu hỏi|trả lời)", faqToText(p.faq))}
        ${textarea("links", "Link phụ marketplace|url", pairsToText(p.links, "marketplace", "url"))}
        ${textarea("gallery", "Gallery ảnh (mỗi dòng một URL)", toLines(p.gallery))}
        ${textarea("metaDescription", "Meta description", p.metaDescription)}
      </div>
      ${textarea("review", "Review thật nếu có", p.review)}
      ${textarea("internalNote", "Ghi chú nội bộ", p.internalNote)}
    </section>
  </div>`;
}
function formDataObject(form) {
  const fd = new FormData(form);
  const data = {};
  for (const key of fd.keys()) {
    const values = fd.getAll(key);
    data[key] = values.length > 1 ? values : values[0];
  }
  return data;
}

function openForm(title, fields, onSave, submitLabel = "Lưu") {
  const modal = $("#modal");
  modal.className = "modal open";
  modal.innerHTML = `<form class="modal-panel" id="modalForm"><div class="section-head modal-titlebar"><h2>${esc(title)}</h2><div class="title-actions"><button class="btn publish-button">${esc(submitLabel)}</button><button class="btn secondary" type="button" onclick="closeModal()">Đóng</button></div></div>${fields}<div class="form-actions"><button class="btn">${esc(submitLabel)}</button><button class="btn secondary" type="button" onclick="closeModal()">Hủy</button></div></form>`;
  $("#modalForm").onsubmit = async e => { e.preventDefault(); try { await onSave(formDataObject(e.target)); closeModal(); } catch (err) { toast(err.message); } };
}
window.closeModal = () => { $("#modal").className = "modal"; $("#modal").innerHTML = ""; };
window.onbeforeunload = () => $(".modal.open") ? "Bạn có thay đổi chưa lưu." : null;

async function router() {
  const path = location.pathname;
  if (path === "/admin/login") return loginPage();
  if (path.startsWith("/admin")) return adminRoute(path);
  if (path === "/search") return renderProducts();
  if (path === "/products") return renderProducts();
  if (path.startsWith("/products/")) return renderProduct(path.split("/").pop());
  if (path === "/categories") return renderCategories();
  if (path.startsWith("/categories/")) return renderCategories(path.split("/").pop());
  if (path === "/deals") return renderDeals();
  if (path === "/compare") return renderCompare();
  if (path === "/blog") return renderBlog();
  if (path.startsWith("/blog/")) return renderBlog(path.split("/").pop());
  if (path.startsWith("/landing/")) return renderLanding(path.split("/").pop());
  if (path === "/privacy") return renderStaticPage("privacy");
  if (path === "/affiliate-policy") return renderStaticPage("affiliate-policy");
  if (path === "/contact") return renderStaticPage("contact");
  return renderHome();
}

router().catch(err => {
  app.innerHTML = `<main class="section"><div class="container"><div class="empty"><h1>Ứng dụng gặp lỗi</h1><p>${esc(err.message)}</p></div></div></main>`;
});
