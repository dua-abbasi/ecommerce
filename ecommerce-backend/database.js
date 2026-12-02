const fs = require('node:fs');
const path = require('node:path');
const Database = require('better-sqlite3');

const databasePath = process.env.DB_PATH || path.join(__dirname, 'ecommerce.db');
fs.mkdirSync(path.dirname(databasePath), { recursive: true });

const db = new Database(databasePath);

db.exec(`
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'user'
  );

  CREATE TABLE IF NOT EXISTS products (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    description TEXT NOT NULL,
    price REAL NOT NULL,
    category TEXT NOT NULL,
    stock INTEGER NOT NULL,
    image_url TEXT
  );

  CREATE TABLE IF NOT EXISTS orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id TEXT,
    guest_email TEXT,
    items TEXT NOT NULL,
    shipping_address TEXT NOT NULL,
    total_amount REAL NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS app_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
`);

const sampleProducts = [
  ['Everyday Sneakers', 'Lightweight sneakers made for comfortable all-day wear.', 59.99, 'Footwear', 24, 'https://images.unsplash.com/photo-1542291026-7eec264c27ff?auto=format&fit=crop&w=900&q=80'],
  ['Classic Backpack', 'A durable everyday backpack with room for all your essentials.', 44.5, 'Accessories', 18, 'https://images.unsplash.com/photo-1553062407-98eeb64c6a62?auto=format&fit=crop&w=900&q=80'],
  ['Wireless Headphones', 'Over-ear wireless headphones with rich, balanced sound.', 89.99, 'Electronics', 15, 'https://images.unsplash.com/photo-1505740420928-5e560c06d30e?auto=format&fit=crop&w=900&q=80'],
  ['Minimal Wristwatch', 'A clean, versatile watch for workdays and weekends.', 74.0, 'Accessories', 12, 'https://images.unsplash.com/photo-1523275335684-37898b6baf30?auto=format&fit=crop&w=900&q=80'],
  ['Everyday Cotton Tee', 'A soft cotton T-shirt with a comfortable classic fit.', 24.99, 'Apparel', 32, 'https://images.unsplash.com/photo-1521572163474-6864f9cf17ab?auto=format&fit=crop&w=900&q=80'],
  ['Ceramic Coffee Mug', 'A sturdy ceramic mug for your morning coffee or tea.', 14.5, 'Home', 20, 'https://images.unsplash.com/photo-1514228742587-6b1558fcca3d?auto=format&fit=crop&w=900&q=80'],
  ['Modern Desk Lamp', 'A compact lamp that adds warm light to your workspace.', 39.0, 'Home', 9, 'https://images.unsplash.com/photo-1507473885765-e6ed057f782c?auto=format&fit=crop&w=900&q=80'],
  ['Everyday Sunglasses', 'Lightweight sunglasses with a timeless everyday shape.', 29.99, 'Accessories', 16, 'https://images.unsplash.com/photo-1511499767150-a48a237f0083?auto=format&fit=crop&w=900&q=80'],
];

const seedInitialProducts = db.transaction(() => {
  const alreadySeeded = db.prepare(
    'SELECT value FROM app_settings WHERE key = ?'
  ).get('sample-products-seeded');
  if (alreadySeeded) {
    return;
  }

  const productCount = db.prepare('SELECT COUNT(*) AS count FROM products').get().count;
  if (productCount === 0) {
    const insertProduct = db.prepare(`
      INSERT INTO products (name, description, price, category, stock, image_url)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    for (const product of sampleProducts) {
      insertProduct.run(...product);
    }
  }

  db.prepare('INSERT INTO app_settings (key, value) VALUES (?, ?)')
    .run('sample-products-seeded', 'true');
});

seedInitialProducts.immediate();

module.exports = db;
