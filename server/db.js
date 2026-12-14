const path = require('node:path');
const { timingSafeEqual, scryptSync } = require('node:crypto');
const bcrypt = require('bcryptjs');
const Database = require('better-sqlite3');

const databasePath = process.env.DB_FILE || path.join(__dirname, 'furniturehub.sqlite');
const db = new Database(databasePath);

db.pragma('foreign_keys = ON');
db.pragma('journal_mode = WAL');
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT NOT NULL UNIQUE COLLATE NOCASE,
    name TEXT NOT NULL,
    phone TEXT NOT NULL DEFAULT '',
    password_hash TEXT NOT NULL,
    is_admin INTEGER NOT NULL DEFAULT 0 CHECK (is_admin IN (0, 1)),
    saved_name TEXT NOT NULL DEFAULT '',
    saved_phone TEXT NOT NULL DEFAULT '',
    saved_address_line1 TEXT NOT NULL DEFAULT '',
    saved_address_line2 TEXT NOT NULL DEFAULT '',
    saved_city TEXT NOT NULL DEFAULT '',
    saved_state TEXT NOT NULL DEFAULT '',
    saved_postal_code TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS categories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    slug TEXT NOT NULL UNIQUE
  );

  CREATE TABLE IF NOT EXISTS products (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    category_id INTEGER NOT NULL REFERENCES categories(id),
    name TEXT NOT NULL,
    slug TEXT NOT NULL UNIQUE,
    description TEXT NOT NULL,
    material TEXT NOT NULL,
    price INTEGER NOT NULL CHECK (price >= 0),
    image_url TEXT NOT NULL,
    stock INTEGER NOT NULL DEFAULT 10 CHECK (stock >= 0),
    is_featured INTEGER NOT NULL DEFAULT 0 CHECK (is_featured IN (0, 1)),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS cart_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    cart_token TEXT NOT NULL,
    product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    quantity INTEGER NOT NULL CHECK (quantity BETWEEN 1 AND 10),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (cart_token, product_id)
  );

  CREATE TABLE IF NOT EXISTS orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    order_number TEXT NOT NULL UNIQUE,
    cart_token TEXT NOT NULL,
    user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    customer_name TEXT NOT NULL,
    email TEXT NOT NULL,
    phone TEXT NOT NULL,
    address_line1 TEXT NOT NULL,
    address_line2 TEXT NOT NULL DEFAULT '',
    city TEXT NOT NULL,
    state TEXT NOT NULL,
    postal_code TEXT NOT NULL,
    payment_method TEXT NOT NULL,
    subtotal INTEGER NOT NULL CHECK (subtotal >= 0),
    delivery_charge INTEGER NOT NULL DEFAULT 0 CHECK (delivery_charge >= 0),
    total INTEGER NOT NULL CHECK (total >= 0),
    status TEXT NOT NULL DEFAULT 'Processing',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS order_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
    product_name TEXT NOT NULL,
    image_url TEXT NOT NULL,
    unit_price INTEGER NOT NULL CHECK (unit_price >= 0),
    quantity INTEGER NOT NULL CHECK (quantity BETWEEN 1 AND 10)
  );

  CREATE INDEX IF NOT EXISTS idx_products_category ON products(category_id);
  CREATE INDEX IF NOT EXISTS idx_cart_token ON cart_items(cart_token);
  CREATE INDEX IF NOT EXISTS idx_orders_cart_token ON orders(cart_token);
`);

const userColumns = new Set(db.prepare('PRAGMA table_info(users)').all().map((column) => column.name));
if (!userColumns.has('phone')) db.exec("ALTER TABLE users ADD COLUMN phone TEXT NOT NULL DEFAULT ''");
const savedAddressColumns = {
  saved_name: "TEXT NOT NULL DEFAULT ''",
  saved_phone: "TEXT NOT NULL DEFAULT ''",
  saved_address_line1: "TEXT NOT NULL DEFAULT ''",
  saved_address_line2: "TEXT NOT NULL DEFAULT ''",
  saved_city: "TEXT NOT NULL DEFAULT ''",
  saved_state: "TEXT NOT NULL DEFAULT ''",
  saved_postal_code: "TEXT NOT NULL DEFAULT ''",
};
for (const [column, definition] of Object.entries(savedAddressColumns)) {
  if (!userColumns.has(column)) db.exec(`ALTER TABLE users ADD COLUMN ${column} ${definition}`);
}

function hashPassword(password) {
  if (Buffer.byteLength(password, 'utf8') > 72) {
    throw new Error('Passwords must be no more than 72 UTF-8 bytes to use bcrypt.');
  }
  return bcrypt.hashSync(password, 12);
}

function verifyLegacyPassword(password, storedHash) {
  const [algorithm, saltHex, keyHex] = storedHash.split('$');
  if (algorithm !== 'scrypt' || !saltHex || !keyHex) return false;
  const salt = Buffer.from(saltHex, 'hex');
  const expected = Buffer.from(keyHex, 'hex');
  const actual = scryptSync(password, salt, expected.length);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

const categoryRows = [
  ['Sofas', 'sofas'],
  ['Beds', 'beds'],
  ['Chairs', 'chairs'],
  ['Tables', 'tables'],
  ['Wardrobes', 'wardrobes'],
];

const addCategory = db.prepare(`
  INSERT INTO categories (name, slug) VALUES (?, ?)
  ON CONFLICT(name) DO NOTHING
`);
for (const category of categoryRows) addCategory.run(...category);

const adminEmail = process.env.ADMIN_EMAIL || 'admin@furniturehub.com';
const adminPassword = process.env.ADMIN_PASSWORD || 'admin123';
const existingAdmin = db.prepare('SELECT id, password_hash AS passwordHash FROM users WHERE email = ?').get(adminEmail);
if (!existingAdmin) {
  db.prepare(`
    INSERT INTO users (email, name, password_hash, is_admin)
    VALUES (?, 'FurnitureHub Admin', ?, 1)
  `).run(adminEmail, hashPassword(adminPassword));
} else if (existingAdmin.passwordHash.startsWith('scrypt$')
    && verifyLegacyPassword(adminPassword, existingAdmin.passwordHash)) {
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?')
    .run(hashPassword(adminPassword), existingAdmin.id);
}

const products = [
  ['sofas', 'Aarav 3-Seater Sofa', 'aarav-3-seater-sofa', 'A generous three-seater with a relaxed, timeless silhouette.', 'Solid Sheesham & oatmeal linen', 44900, 1],
  ['sofas', 'Rhea 2-Seater Sofa', 'rhea-2-seater-sofa', 'A compact, inviting sofa upholstered in soft cream bouclé.', 'Cream bouclé & solid teak', 34500, 1],
  ['sofas', 'Ira Loveseat Sofa', 'ira-loveseat-sofa', 'A warm, space-conscious loveseat with hand-finished wood legs.', 'Natural linen & Sheesham wood', 38900, 0],
  ['beds', 'Ashoka King-Size Bed', 'ashoka-king-size-bed', 'A sculptural king bed with a woven cane headboard.', 'Solid walnut & woven cane', 58500, 1],
  ['beds', 'Zoya Queen Platform Bed', 'zoya-queen-platform-bed', 'A low-profile platform bed with a softly upholstered headboard.', 'Natural oak & beige linen', 46200, 1],
  ['beds', 'Veda Solid Wood Bed', 'veda-solid-wood-bed', 'A considered solid-wood bed with clean, enduring lines.', 'Solid Sheesham wood', 71200, 0],
  ['chairs', 'Kiran Ergonomic Chair', 'kiran-ergonomic-chair', 'A supportive work chair with breathable upholstery and warm wood arms.', 'Oatmeal mesh & walnut arms', 18900, 1],
  ['chairs', 'Meera Cane Lounge Chair', 'meera-cane-lounge-chair', 'A relaxed lounge chair pairing woven cane with a soft sage cushion.', 'Woven rattan & sage linen', 19400, 1],
  ['chairs', 'Vihaan Sculpted Dining Chair', 'vihaan-sculpted-dining-chair', 'A crafted dining chair with a sculpted walnut frame and padded seat.', 'Solid walnut & beige upholstery', 11900, 1],
  ['tables', 'Kaveri Oak Dining Table', 'kaveri-oak-dining-table', 'A six-seater dining table with a beautifully simple tapered profile.', 'Natural white oak & matte finish', 52000, 1],
  ['tables', 'Devon Teak Coffee Table', 'devon-teak-coffee-table', 'A rounded coffee table with a useful slatted lower shelf.', 'Burma teak', 16800, 1],
  ['tables', 'Nisha Walnut Sideboard', 'nisha-walnut-sideboard', 'A considered storage piece finished with subtle matte-brass details.', 'Walnut veneer & matte brass', 36200, 0],
  ['wardrobes', 'Mira 3-Door Wardrobe', 'mira-3-door-wardrobe', 'A generous three-door wardrobe with refined brass hardware.', 'Solid walnut & matte brass', 64900, 1],
  ['wardrobes', 'Tara 2-Door Wardrobe', 'tara-2-door-wardrobe', 'A streamlined wardrobe with thoughtful everyday storage.', 'Solid Sheesham wood', 53900, 0],
  ['wardrobes', 'Nilaya 4-Door Wardrobe', 'nilaya-4-door-wardrobe', 'A spacious four-door wardrobe for a calm, uncluttered bedroom.', 'Natural oak & soft-close hardware', 78900, 0],
];

const productImages = {
  'aarav-3-seater-sofa': '/images/aarav 3 seater sofa.jpeg',
  'rhea-2-seater-sofa': '/images/rhea 2 seater sofa.jpeg',
  'ira-loveseat-sofa': '/images/ira loveseat soa.jpeg',
  'ashoka-king-size-bed': '/images/ashoka king size bed.jpeg',
  'kiran-ergonomic-chair': '/images/kiran ergonomic chair .jpeg',
  'meera-cane-lounge-chair': '/images/meera cane lounge chair.jpeg',
  'vihaan-sculpted-dining-chair': '/images/vihaan-sculpted-dining-chair-in-solid-walnut-with-beige-upholstered-seat.png',
  'kaveri-oak-dining-table': '/images/kaveri oak dinning table .jpeg',
  'devon-teak-coffee-table': '/images/devon teak coffee table.jpeg',
  'nisha-walnut-sideboard': '/images/nisha walnut sideboard.jpeg',
  'zoya-queen-platform-bed': '/images/zoya queen platform bed.jpeg',
  'veda-solid-wood-bed': '/images/veda solid wood bed.jpeg',
  'mira-3-door-wardrobe': '/images/3 door wardrobe.jpeg',
  'tara-2-door-wardrobe': '/images/tara 2 door wardrobe.jpeg',
};

const productCount = db.prepare('SELECT COUNT(*) AS count FROM products').get().count;
if (productCount === 0) {
  const categoryId = Object.fromEntries(
    db.prepare('SELECT id, slug FROM categories').all().map((row) => [row.slug, row.id]),
  );
  const addProduct = db.prepare(`
    INSERT INTO products
      (category_id, name, slug, description, material, price, image_url, stock, is_featured)
    VALUES (?, ?, ?, ?, ?, ?, ?, 12, ?)
  `);
  const insertProducts = db.transaction((rows) => {
    for (const [category, name, slug, description, material, price, featured] of rows) {
      addProduct.run(
        categoryId[category],
        name,
        slug,
        description,
        material,
        price,
        productImages[slug] || '/images/product-placeholder.svg',
        featured,
      );
    }
  });
  insertProducts(products);
}

const updatePlaceholderImage = db.prepare(`
  UPDATE products
  SET image_url = ?
  WHERE slug = ? AND image_url = '/images/product-placeholder.svg'
`);
for (const [slug, imageUrl] of Object.entries(productImages)) {
  updatePlaceholderImage.run(imageUrl, slug);
}

module.exports = { db, hashPassword };