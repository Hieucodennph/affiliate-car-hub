const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const dbFile = process.env.DB_FILE ? path.resolve(process.env.DB_FILE) : path.join(root, "data", "db.json");
const backupDir = process.env.BACKUP_DIR ? path.resolve(process.env.BACKUP_DIR) : path.join(root, "backups");

if (!fs.existsSync(dbFile)) {
  console.error(`DB file not found: ${dbFile}`);
  process.exit(1);
}

fs.mkdirSync(backupDir, { recursive: true });

const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const target = path.join(backupDir, `db-${stamp}.json`);
fs.copyFileSync(dbFile, target);

console.log(`Backup created: ${target}`);
