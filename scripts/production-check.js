const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const dbFile = process.env.DB_FILE ? path.resolve(process.env.DB_FILE) : path.join(root, "data", "db.json");
const errors = [];
const warnings = [];

function fail(message) {
  errors.push(message);
}

function warn(message) {
  warnings.push(message);
}

if (process.env.NODE_ENV === "production" && !process.env.ADMIN_PASSWORD_HASH) {
  fail("NODE_ENV=production requires ADMIN_PASSWORD_HASH.");
}

if (!fs.existsSync(dbFile)) {
  fail(`DB file not found: ${dbFile}`);
} else {
  try {
    const db = JSON.parse(fs.readFileSync(dbFile, "utf8"));
    if (!Array.isArray(db.products) || db.products.length === 0) warn("No products found.");
    if (!Array.isArray(db.categories) || db.categories.length === 0) warn("No categories found.");
    if (!db.settings || !db.settings.siteName) warn("settings.siteName is empty.");
  } catch (error) {
    fail(`DB JSON is invalid: ${error.message}`);
  }
}

try {
  const dir = path.dirname(dbFile);
  const probe = path.join(dir, `.write-test-${Date.now()}.tmp`);
  fs.writeFileSync(probe, "ok");
  fs.unlinkSync(probe);
} catch (error) {
  fail(`DB directory is not writable: ${error.message}`);
}

if (!process.env.PUBLIC_BASE_URL) {
  warn("PUBLIC_BASE_URL is not set. Sitemap will infer host from request headers.");
}

warnings.forEach(message => console.warn(`WARN: ${message}`));

if (errors.length) {
  errors.forEach(message => console.error(`ERROR: ${message}`));
  process.exit(1);
}

console.log("Production check passed.");
