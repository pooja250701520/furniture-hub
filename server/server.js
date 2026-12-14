const express = require('express');
const fs = require('node:fs');
const path = require('node:path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const { randomBytes, scryptSync, timingSafeEqual } = require('node:crypto');
const bcrypt = require('bcryptjs');
const multer = require('multer');
const { db, hashPassword } = require('./db');
const {
  authStoreEnabled,
  createAuthUser,
  findAuthUser,
  initializeAuthStore,
  updateAuthPassword,
} = require('./auth-store');

const app = express();
const port = Number(process.env.PORT) || 3000;
const publicDirectory = path.join(__dirname, '..', 'public');
const adminSessions = new Map();
const customerSessions = new Map();
const sessionLifetimeMs = 60 * 60 * 1000;
const uploadDirectory = path.join(publicDirectory, 'images', 'uploads');
const imageExtensions = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
};

fs.mkdirSync(uploadDirectory, { recursive: true });

const productImageUpload = multer({
  storage: multer.diskStorage({
    destination: uploadDirectory,
    filename: (req, file, callback) => {
      callback(null, `${randomBytes(16).toString('hex')}${imageExtensions[file.mimetype]}`);
    },
  }),
  fileFilter: (req, file, callback) => {
    if (!imageExtensions[file.mimetype]) {
      return callback(new Error('Upload a JPEG, PNG, or WebP product image.'));
    }
    return callback(null, true);
  },
  limits: { fileSize: 5 * 1024 * 1024 },
});

app.disable('x-powered-by');
app.use(express.json({ limit: '100kb' }));
app.use(express.static(publicDirectory));

function sendError(res, status, message) {
  return res.status(status).json({ error: message });
}

function asyncRoute(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
}

function syncCustomerUser(user, passwordHash) {
  const existing = db.prepare('SELECT id, is_admin AS isAdmin FROM users WHERE email = ?').get(user.email);
  if (existing && existing.isAdmin) return null;
  if (existing) {
    db.prepare(`
      UPDATE users SET name = ?, phone = ?, password_hash = ? WHERE id = ?
    `).run(user.name, user.phone, passwordHash, existing.id);
    return { id: existing.id, email: user.email, name: user.name, phone: user.phone };
  }
  const result = db.prepare(`
    INSERT INTO users (email, name, phone, password_hash, is_admin) VALUES (?, ?, ?, ?, 0)
  `).run(user.email, user.name, user.phone, passwordHash);
  return {
    id: Number(result.lastInsertRowid),
    email: user.email,
    name: user.name,
    phone: user.phone,
  };
}

function slugify(value) {
  return String(value)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'furniture';
}

function getAdminProduct(id) {
  return db.prepare(`
    SELECT p.id, p.category_id AS categoryId, c.name AS category,
           p.name, p.slug, p.description, p.material, p.price, p.stock,
           p.image_url AS imageUrl
    FROM products p
    JOIN categories c ON c.id = p.category_id
    WHERE p.id = ?
  `).get(id);
}

function getAdminProducts() {
  return db.prepare(`
    SELECT p.id, p.category_id AS categoryId, c.name AS category,
           p.name, p.slug, p.description, p.material, p.price, p.stock,
           p.image_url AS imageUrl
    FROM products p
    JOIN categories c ON c.id = p.category_id
    ORDER BY p.id DESC
  `).all();
}

function getAdminCategories() {
  return db.prepare(`
    SELECT c.id, c.name, c.slug, COUNT(p.id) AS productCount
    FROM categories c
    LEFT JOIN products p ON p.category_id = c.id
    GROUP BY c.id
    ORDER BY c.name COLLATE NOCASE
  `).all();
}

function uniqueProductSlug(name, currentId = 0) {
  const base = slugify(name);
  let slug = base;
  let suffix = 2;
  const findSlug = db.prepare('SELECT id FROM products WHERE slug = ? AND id != ?');
  while (findSlug.get(slug, currentId)) {
    slug = `${base}-${suffix}`;
    suffix += 1;
  }
  return slug;
}

function requireAdmin(req, res, next) {
  const header = req.get('authorization') || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  const session = adminSessions.get(token);
  if (!session || session.expiresAt <= Date.now()) {
    adminSessions.delete(token);
    return sendError(res, 401, 'Please sign in as an administrator.');
  }
  const admin = db.prepare('SELECT id FROM users WHERE id = ? AND is_admin = 1').get(session.userId);
  if (!admin) {
    adminSessions.delete(token);
    return sendError(res, 401, 'Please sign in as an administrator.');
  }
  req.admin = admin;
  return next();
}

function uploadProductImage(req, res, next) {
  productImageUpload.single('image')(req, res, (error) => {
    if (!error) return next();
    if (error instanceof multer.MulterError) {
      const status = error.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
      return sendError(res, status, error.code === 'LIMIT_FILE_SIZE'
        ? 'Product images must be 5 MB or smaller.'
        : 'The product image could not be uploaded.');
    }
    return sendError(res, 400, error.message);
  });
}

function requireCustomer(req, res, next) {
  const header = req.get('authorization') || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  const session = customerSessions.get(token);
  if (!session || session.expiresAt <= Date.now()) {
    customerSessions.delete(token);
    return sendError(res, 401, 'Please sign in to access your shopping cart.');
  }
  req.customer = session;
  req.cartToken = session.cartToken;
  return next();
}

function verifyPassword(password, storedHash) {
  if (/^\$2[aby]\$/.test(storedHash)) {
    return Buffer.byteLength(password, 'utf8') <= 72 && bcrypt.compareSync(password, storedHash);
  }
  const [algorithm, saltHex, keyHex] = storedHash.split('$');
  if (algorithm !== 'scrypt' || !saltHex || !keyHex) return false;
  const salt = Buffer.from(saltHex, 'hex');
  const expected = Buffer.from(keyHex, 'hex');
  const actual = scryptSync(password, salt, expected.length);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

function readCart(cartToken) {
  const items = db.prepare(`
    SELECT ci.id AS itemId, ci.product_id AS productId, ci.quantity,
           p.name, p.slug, p.description, p.material, p.price, p.stock, p.image_url AS imageUrl,
           c.name AS category
    FROM cart_items ci
    JOIN products p ON p.id = ci.product_id
    JOIN categories c ON c.id = p.category_id
    WHERE ci.cart_token = ?
    ORDER BY ci.id
  `).all(cartToken);
  const subtotal = items.reduce((sum, item) => sum + item.price * item.quantity, 0);
  const deliveryCharge = 0;
  return {
    items,
    subtotal,
    deliveryCharge,
    total: subtotal + deliveryCharge,
    count: items.reduce((sum, item) => sum + item.quantity, 0),
  };
}

app.get('/api/health', (req, res) => res.json({ status: 'ok' }));

function createCustomerSession(user, res) {
  const token = randomBytes(32).toString('hex');
  const cartToken = `customer-${user.id}-furniturehub-cart`;
  customerSessions.set(token, {
    userId: user.id,
    email: user.email,
    name: user.name,
    phone: user.phone || '',
    cartToken,
    expiresAt: Date.now() + sessionLifetimeMs,
  });
  return res.json({
    token,
    cartToken,
    expiresIn: sessionLifetimeMs,
    customer: { id: user.id, name: user.name, email: user.email, phone: user.phone || '' },
  });
}

app.post('/api/auth/register', asyncRoute(async (req, res) => {
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const phone = typeof req.body?.phone === 'string' ? req.body.phone.trim() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!name || name.length > 120) return sendError(res, 400, 'Enter your name (up to 120 characters).');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    return sendError(res, 400, 'Enter a valid email address.');
  }
  if (!/^\d{10}$/.test(phone)) return sendError(res, 400, 'Enter a valid 10-digit phone number.');
  if (password.length < 8 || Buffer.byteLength(password, 'utf8') > 72) {
    return sendError(res, 400, 'Password must be at least 8 characters and no more than 72 UTF-8 bytes.');
  }
  const existingLocalUser = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
  if (existingLocalUser) {
    return sendError(res, 409, 'An account with that email already exists. Sign in instead.');
  }
  const passwordHash = hashPassword(password);
  let user;
  if (authStoreEnabled) {
    try {
      const authUser = await createAuthUser({ email, name, phone, passwordHash });
      user = syncCustomerUser(authUser, passwordHash);
    } catch (error) {
      if (error.code === '23505') {
        return sendError(res, 409, 'An account with that email already exists. Sign in instead.');
      }
      throw error;
    }
  } else {
    const result = db.prepare(`
      INSERT INTO users (email, name, phone, password_hash, is_admin) VALUES (?, ?, ?, ?, 0)
    `).run(email, name, phone, passwordHash);
    user = { id: Number(result.lastInsertRowid), email, name, phone };
  }
  if (!user) return sendError(res, 409, 'An account with that email already exists. Sign in instead.');
  return createCustomerSession(user, res);
}));

app.post('/api/auth/login', asyncRoute(async (req, res) => {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (authStoreEnabled) {
    let authUser = await findAuthUser(email);
    if (authUser) {
      if (!verifyPassword(password, authUser.passwordHash)) {
        return sendError(res, 401, 'The email or password is incorrect.');
      }
    } else {
      const legacyUser = db.prepare(`
        SELECT id, email, name, phone, password_hash AS passwordHash
        FROM users WHERE email = ? AND is_admin = 0
      `).get(email);
      if (!legacyUser || !verifyPassword(password, legacyUser.passwordHash)) {
        return sendError(res, 401, 'The email or password is incorrect.');
      }
      try {
        authUser = await createAuthUser({
          email,
          name: legacyUser.name,
          phone: legacyUser.phone || '',
          passwordHash: legacyUser.passwordHash,
        });
      } catch (error) {
        if (error.code !== '23505') throw error;
        authUser = await findAuthUser(email);
        if (!authUser || !verifyPassword(password, authUser.passwordHash)) {
          return sendError(res, 401, 'The email or password is incorrect.');
        }
      }
    }

    let passwordHash = authUser.passwordHash;
    if (passwordHash.startsWith('scrypt$') && Buffer.byteLength(password, 'utf8') <= 72) {
      passwordHash = hashPassword(password);
      await updateAuthPassword(email, passwordHash);
    }
    const user = syncCustomerUser(authUser, passwordHash);
    if (!user) return sendError(res, 401, 'The email or password is incorrect.');
    return createCustomerSession(user, res);
  }

  const user = db.prepare(`
    SELECT id, email, name, phone, password_hash AS passwordHash
    FROM users WHERE email = ? AND is_admin = 0
  `).get(email);
  if (!user || !verifyPassword(password, user.passwordHash)) {
    return sendError(res, 401, 'The email or password is incorrect.');
  }
  if (user.passwordHash.startsWith('scrypt$') && Buffer.byteLength(password, 'utf8') <= 72) {
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(password), user.id);
  }
  return createCustomerSession(user, res);
}));

app.post('/api/auth/logout', requireCustomer, (req, res) => {
  const token = req.get('authorization').slice(7);
  customerSessions.delete(token);
  return res.status(204).end();
});

app.get('/api/auth/me', requireCustomer, (req, res) => {
  res.json({
    id: req.customer.userId,
    name: req.customer.name,
    email: req.customer.email,
    phone: req.customer.phone,
  });
});

app.get('/api/customer/address', requireCustomer, (req, res) => {
  const address = db.prepare(`
    SELECT COALESCE(NULLIF(saved_name, ''), name) AS name, email,
           COALESCE(NULLIF(saved_phone, ''), phone) AS phone,
           saved_address_line1 AS addressLine1, saved_address_line2 AS addressLine2,
           saved_city AS city, saved_state AS state, saved_postal_code AS postalCode
    FROM users WHERE id = ?
  `).get(req.customer.userId);
  if (!address) return sendError(res, 404, 'Customer account not found.');
  return res.json(address);
});

app.get('/api/categories', (req, res) => {
  const categories = db.prepare(`
    SELECT c.id, c.name, c.slug, COUNT(p.id) AS productCount
    FROM categories c
    LEFT JOIN products p ON p.category_id = c.id
    GROUP BY c.id
    ORDER BY c.id
  `).all();
  res.json(categories);
});

app.get('/api/products', (req, res) => {
  const conditions = [];
  const parameters = [];
  if (typeof req.query.category === 'string' && req.query.category) {
    const categoryValues = req.query.category.split(',').map((value) => value.trim().toLowerCase()).filter(Boolean);
    if (categoryValues.length === 0 || categoryValues.length > 5) {
      return sendError(res, 400, 'Choose one or more valid categories.');
    }
    const placeholders = categoryValues.map(() => '?').join(', ');
    conditions.push(`(lower(c.slug) IN (${placeholders}) OR lower(c.name) IN (${placeholders}))`);
    parameters.push(...categoryValues, ...categoryValues);
  }
  if (typeof req.query.search === 'string' && req.query.search.trim()) {
    conditions.push('(p.name LIKE ? OR p.description LIKE ? OR p.material LIKE ? OR c.name LIKE ?)');
    const search = `%${req.query.search.trim().slice(0, 100)}%`;
    parameters.push(search, search, search, search);
  }
  if (req.query.featured === 'true') conditions.push('p.is_featured = 1');
  const hasPagination = req.query.page !== undefined;
  const pageSize = 9;
  const page = hasPagination ? Number(req.query.page) : 1;
  const minPrice = req.query.minPrice === undefined ? null : Number(req.query.minPrice);
  const maxPrice = req.query.maxPrice === undefined ? null : Number(req.query.maxPrice);
  if (!Number.isSafeInteger(page) || page < 1 || !Number.isSafeInteger((page - 1) * pageSize)) {
    return sendError(res, 400, 'Page must be a positive whole number.');
  }
  if (minPrice !== null && (!Number.isSafeInteger(minPrice) || minPrice < 0)) {
    return sendError(res, 400, 'Minimum price must be a non-negative whole number.');
  }
  if (maxPrice !== null && (!Number.isSafeInteger(maxPrice) || maxPrice < 0)) {
    return sendError(res, 400, 'Maximum price must be a non-negative whole number.');
  }
  if (minPrice !== null && maxPrice !== null && minPrice > maxPrice) {
    return sendError(res, 400, 'Minimum price cannot exceed maximum price.');
  }
  if (minPrice !== null) {
    conditions.push('p.price >= ?');
    parameters.push(minPrice);
  }
  if (maxPrice !== null) {
    conditions.push('p.price <= ?');
    parameters.push(maxPrice);
  }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const sortOptions = {
    newest: 'p.id DESC',
    'price-asc': 'p.price ASC',
    'price-desc': 'p.price DESC',
    price_asc: 'p.price ASC',
    price_desc: 'p.price DESC',
    featured: 'p.is_featured DESC, p.id ASC',
  };
  if (req.query.sort !== undefined
    && (typeof req.query.sort !== 'string' || !Object.prototype.hasOwnProperty.call(sortOptions, req.query.sort))) {
    return sendError(res, 400, 'Choose a supported product sort order.');
  }
  const sortBy = sortOptions[req.query.sort] || 'p.is_featured DESC, p.id ASC';
  const totalProducts = db.prepare(`
    SELECT COUNT(*) AS count
    FROM products p
    JOIN categories c ON c.id = p.category_id
    ${where}
  `).get(...parameters).count;
  const productParameters = [...parameters];
  let pageClause = '';
  if (hasPagination) {
    pageClause = 'LIMIT ? OFFSET ?';
    productParameters.push(pageSize, (page - 1) * pageSize);
  }
  const results = db.prepare(`
    SELECT p.id, p.name, p.slug, p.description, p.material, p.price,
           p.image_url AS imageUrl, p.stock, p.is_featured AS isFeatured,
           c.name AS category, c.slug AS categorySlug
    FROM products p
    JOIN categories c ON c.id = p.category_id
    ${where}
    ORDER BY ${sortBy}
    ${pageClause}
  `).all(...productParameters);
  if (!hasPagination) return res.json(results);
  return res.json({
    products: results,
    pagination: {
      page,
      pageSize,
      totalProducts,
      totalPages: Math.ceil(totalProducts / pageSize),
    },
  });
});

app.get('/api/cart', requireCustomer, (req, res) => {
  res.json(readCart(req.cartToken));
});

app.put('/api/cart', requireCustomer, (req, res) => {
  const items = req.body && req.body.items;
  if (!Array.isArray(items) || items.length > 100) {
    return sendError(res, 400, 'Provide a valid list of cart items.');
  }
  const productIds = new Set();
  const findProduct = db.prepare('SELECT id, stock FROM products WHERE id = ?');
  for (const item of items) {
    if (!item || !Number.isSafeInteger(item.productId) || item.productId < 1) {
      return sendError(res, 400, 'Choose a valid product.');
    }
    if (productIds.has(item.productId)) {
      return sendError(res, 400, 'A product can only appear once in the cart.');
    }
    productIds.add(item.productId);
    const product = findProduct.get(item.productId);
    if (!product || product.stock < 1) return sendError(res, 404, 'That product is no longer available.');
    if (!Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > Math.min(product.stock, 10)) {
      return sendError(res, 400, `Quantity must be between 1 and ${Math.min(product.stock, 10)} for this product.`);
    }
  }
  const replaceCart = db.transaction((cartItems) => {
    db.prepare('DELETE FROM cart_items WHERE cart_token = ?').run(req.cartToken);
    const insertItem = db.prepare('INSERT INTO cart_items (cart_token, product_id, quantity) VALUES (?, ?, ?)');
    for (const item of cartItems) insertItem.run(req.cartToken, item.productId, item.quantity);
  });
  replaceCart(items);
  return res.json(readCart(req.cartToken));
});

app.post('/api/cart', requireCustomer, (req, res) => {
  const productId = Number(req.body && req.body.productId);
  const quantity = Number(req.body && req.body.quantity !== undefined ? req.body.quantity : 1);
  if (!Number.isSafeInteger(productId) || productId < 1) return sendError(res, 400, 'Choose a valid product.');
  const product = db.prepare('SELECT id, stock FROM products WHERE id = ?').get(productId);
  if (!product || product.stock < 1) return sendError(res, 404, 'That product is no longer available.');
  const existing = db.prepare(`
    SELECT quantity FROM cart_items WHERE cart_token = ? AND product_id = ?
  `).get(req.cartToken, productId);
  const maxQuantity = Math.min(product.stock, 10);
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > maxQuantity) {
    return sendError(res, 400, `Quantity must be between 1 and ${maxQuantity} for this product.`);
  }
  if (existing && existing.quantity + quantity > maxQuantity) {
    return sendError(res, 400, `Only ${maxQuantity} of this product can be in your cart.`);
  }
  db.prepare(`
    INSERT INTO cart_items (cart_token, product_id, quantity) VALUES (?, ?, ?)
    ON CONFLICT(cart_token, product_id) DO UPDATE SET quantity = cart_items.quantity + excluded.quantity
  `).run(req.cartToken, productId, quantity);
  return res.status(201).json(readCart(req.cartToken));
});

app.put('/api/cart/:itemId', requireCustomer, (req, res) => {
  const itemId = Number(req.params.itemId);
  const quantity = Number(req.body && req.body.quantity);
  if (!Number.isSafeInteger(itemId) || itemId < 1) return sendError(res, 400, 'Choose a valid cart item.');
  const item = db.prepare(`
    SELECT p.stock FROM cart_items ci
    JOIN products p ON p.id = ci.product_id
    WHERE ci.id = ? AND ci.cart_token = ?
  `).get(itemId, req.cartToken);
  if (!item) return sendError(res, 404, 'That item is not in your cart.');
  const maxQuantity = Math.min(item.stock, 10);
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > maxQuantity) {
    return sendError(res, 400, `Quantity must be between 1 and ${maxQuantity} for this product.`);
  }
  db.prepare('UPDATE cart_items SET quantity = ? WHERE id = ? AND cart_token = ?')
    .run(quantity, itemId, req.cartToken);
  return res.json(readCart(req.cartToken));
});

app.delete('/api/cart/:itemId', requireCustomer, (req, res) => {
  const itemId = Number(req.params.itemId);
  if (!Number.isSafeInteger(itemId) || itemId < 1) return sendError(res, 400, 'Choose a valid cart item.');
  const result = db.prepare('DELETE FROM cart_items WHERE id = ? AND cart_token = ?')
    .run(itemId, req.cartToken);
  if (result.changes === 0) return sendError(res, 404, 'That item is not in your cart.');
  return res.json(readCart(req.cartToken));
});

app.post('/api/cart/items', requireCustomer, (req, res) => {
  const productId = Number(req.body && req.body.productId);
  const quantity = Number(req.body && req.body.quantity !== undefined ? req.body.quantity : 1);
  if (!Number.isSafeInteger(productId) || productId < 1) return sendError(res, 400, 'Choose a valid product.');
  const product = db.prepare('SELECT id, stock FROM products WHERE id = ?').get(productId);
  if (!product || product.stock < 1) return sendError(res, 404, 'That product is no longer available.');
  const maxQuantity = Math.min(product.stock, 10);
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > maxQuantity) {
    return sendError(res, 400, `Quantity must be between 1 and ${maxQuantity} for this product.`);
  }
  const existing = db.prepare('SELECT quantity FROM cart_items WHERE cart_token = ? AND product_id = ?')
    .get(req.cartToken, productId);
  if (existing && existing.quantity + quantity > maxQuantity) {
    return sendError(res, 400, `Only ${maxQuantity} of this product can be in your cart.`);
  }
  db.prepare(`
    INSERT INTO cart_items (cart_token, product_id, quantity) VALUES (?, ?, ?)
    ON CONFLICT(cart_token, product_id)
    DO UPDATE SET quantity = cart_items.quantity + excluded.quantity
  `).run(req.cartToken, productId, quantity);
  res.status(201).json(readCart(req.cartToken));
});

app.patch('/api/cart/items/:productId', requireCustomer, (req, res) => {
  const productId = Number(req.params.productId);
  const quantity = Number(req.body && req.body.quantity);
  if (!Number.isSafeInteger(productId) || productId < 1) return sendError(res, 400, 'Choose a valid product.');
  const product = db.prepare(`
    SELECT p.stock FROM cart_items ci
    JOIN products p ON p.id = ci.product_id
    WHERE ci.cart_token = ? AND ci.product_id = ?
  `).get(req.cartToken, productId);
  if (!product) return sendError(res, 404, 'That item is not in your cart.');
  const maxQuantity = Math.min(product.stock, 10);
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > maxQuantity) {
    return sendError(res, 400, `Quantity must be between 1 and ${maxQuantity} for this product.`);
  }
  const result = db.prepare(`
    UPDATE cart_items SET quantity = ? WHERE cart_token = ? AND product_id = ?
  `).run(quantity, req.cartToken, productId);
  if (result.changes === 0) return sendError(res, 404, 'That item is not in your cart.');
  res.json(readCart(req.cartToken));
});

app.delete('/api/cart/items/:productId', requireCustomer, (req, res) => {
  const productId = Number(req.params.productId);
  if (!Number.isSafeInteger(productId) || productId < 1) return sendError(res, 400, 'Choose a valid product.');
  db.prepare('DELETE FROM cart_items WHERE cart_token = ? AND product_id = ?').run(req.cartToken, productId);
  res.json(readCart(req.cartToken));
});

app.post('/api/orders', requireCustomer, (req, res) => {
  const body = req.body || {};
  const requiredFields = ['name', 'email', 'phone', 'addressLine1', 'city', 'state', 'postalCode', 'paymentMethod'];
  const fieldLabels = {
    name: 'your full name',
    email: 'your email address',
    phone: 'your phone number',
    addressLine1: 'your street address',
    city: 'your city',
    state: 'your state',
    postalCode: 'your PIN code',
    paymentMethod: 'a payment method',
  };
  for (const field of requiredFields) {
    if (typeof body[field] !== 'string' || !body[field].trim()) {
      return sendError(res, 400, `Please provide ${fieldLabels[field]}.`);
    }
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email.trim())) return sendError(res, 400, 'Enter a valid email address.');
  if (!/^\d{10}$/.test(body.phone.trim())) return sendError(res, 400, 'Enter a valid 10-digit phone number.');
  if (!/^\d{6}$/.test(body.postalCode.trim())) return sendError(res, 400, 'Enter a valid 6-digit PIN code.');
  if (!['cod', 'upi', 'card'].includes(body.paymentMethod)) return sendError(res, 400, 'Choose a supported payment method.');

  const placeOrder = db.transaction(() => {
    const cart = readCart(req.cartToken);
    if (cart.items.length === 0) return { error: 'Your cart is empty.', status: 400 };
    const unavailableItem = cart.items.find((item) => item.stock < item.quantity);
    if (unavailableItem) {
      return {
        error: `Only ${unavailableItem.stock} of ${unavailableItem.name} are currently available.`,
        status: 409,
      };
    }

    const sequence = db.prepare(`
      SELECT COALESCE(MAX(seq), 0) AS value FROM sqlite_sequence WHERE name = 'orders'
    `).get().value;
    const orderNumber = `FH-${new Date().getFullYear()}-${String(sequence + 1).padStart(5, '0')}`;
    const order = db.prepare(`
      INSERT INTO orders
        (order_number, cart_token, user_id, customer_name, email, phone, address_line1,
         address_line2, city, state, postal_code, payment_method, subtotal, total)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      orderNumber,
      req.cartToken,
      req.customer.userId,
      body.name.trim().slice(0, 120),
      body.email.trim().slice(0, 254),
      body.phone.trim().slice(0, 20),
      body.addressLine1.trim().slice(0, 200),
      typeof body.addressLine2 === 'string' ? body.addressLine2.trim().slice(0, 200) : '',
      body.city.trim().slice(0, 100),
      body.state.trim().slice(0, 100),
      body.postalCode.trim(),
      body.paymentMethod,
      cart.subtotal,
      cart.subtotal,
    );
    const addItem = db.prepare(`
      INSERT INTO order_items (order_id, product_id, product_name, image_url, unit_price, quantity)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    const reduceStock = db.prepare(`
      UPDATE products SET stock = stock - ? WHERE id = ? AND stock >= ?
    `);
    for (const item of cart.items) {
      addItem.run(order.lastInsertRowid, item.productId, item.name, item.imageUrl, item.price, item.quantity);
      if (reduceStock.run(item.quantity, item.productId, item.quantity).changes !== 1) {
        throw new Error('Product stock changed while placing this order.');
      }
    }
    db.prepare('DELETE FROM cart_items WHERE cart_token = ?').run(req.cartToken);
    if (body.saveAddress === 'true' || body.saveAddress === true) {
      db.prepare(`
        UPDATE users
        SET saved_name = ?, saved_phone = ?, saved_address_line1 = ?, saved_address_line2 = ?,
            saved_city = ?, saved_state = ?, saved_postal_code = ?
        WHERE id = ?
      `).run(
        body.name.trim().slice(0, 120),
        body.phone.trim(),
        body.addressLine1.trim().slice(0, 200),
        typeof body.addressLine2 === 'string' ? body.addressLine2.trim().slice(0, 200) : '',
        body.city.trim().slice(0, 100),
        body.state.trim().slice(0, 100),
        body.postalCode.trim(),
        req.customer.userId,
      );
    }
    return { id: Number(order.lastInsertRowid), orderNumber };
  })();
  const result = placeOrder.immediate();
  if (result.error) return sendError(res, result.status, result.error);
  return res.status(201).json({ ...result, reference: result.orderNumber });
});

app.get('/api/orders', requireCustomer, (req, res) => {
  const orders = db.prepare(`
    SELECT id, order_number AS orderNumber, customer_name AS customerName,
           created_at AS createdAt, total, status
    FROM orders WHERE user_id = ? ORDER BY created_at DESC, id DESC
  `).all(req.customer.userId);
  const getItems = db.prepare(`
    SELECT product_name AS name, image_url AS imageUrl, unit_price AS price, quantity
    FROM order_items WHERE order_id = ? ORDER BY id
  `);
  for (const order of orders) {
    order.items = getItems.all(order.id);
    order.itemCount = order.items.reduce((sum, item) => sum + item.quantity, 0);
  }
  return res.json(orders);
});

app.get('/api/orders/:id', requireCustomer, (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) return sendError(res, 400, 'Choose a valid order.');
  const order = db.prepare(`
    SELECT id, order_number AS orderNumber, customer_name AS customerName,
           email, phone, address_line1 AS addressLine1, address_line2 AS addressLine2,
           city, state, postal_code AS postalCode, payment_method AS paymentMethod,
           subtotal, delivery_charge AS deliveryCharge, total, status, created_at AS createdAt
    FROM orders WHERE id = ? AND user_id = ?
  `).get(id, req.customer.userId);
  if (!order) return sendError(res, 404, 'Order not found.');
  order.items = db.prepare(`
    SELECT product_name AS name, image_url AS imageUrl, unit_price AS price, quantity
    FROM order_items WHERE order_id = ? ORDER BY id
  `).all(id);
  res.json(order);
});

app.post('/api/admin/login', (req, res) => {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const user = db.prepare('SELECT id, email, password_hash FROM users WHERE email = ? AND is_admin = 1').get(email);
  if (!user || !verifyPassword(password, user.password_hash)) {
    return sendError(res, 401, 'The email or password is incorrect.');
  }
  if (user.password_hash.startsWith('scrypt$') && Buffer.byteLength(password, 'utf8') <= 72) {
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(password), user.id);
  }
  const token = randomBytes(32).toString('hex');
  adminSessions.set(token, { userId: user.id, expiresAt: Date.now() + sessionLifetimeMs });
  res.json({ token, email: user.email, expiresIn: sessionLifetimeMs });
});

app.post('/api/admin/logout', requireAdmin, (req, res) => {
  const token = req.get('authorization').slice(7);
  adminSessions.delete(token);
  res.status(204).end();
});

app.get('/api/admin/stats', requireAdmin, (req, res) => {
  const stats = db.prepare(`
    SELECT
      (SELECT COUNT(*) FROM products) AS totalProducts,
      (SELECT COUNT(*) FROM categories) AS totalCategories,
      (SELECT COUNT(*) FROM orders) AS totalOrders,
      (SELECT COUNT(*) FROM orders WHERE status = 'Processing') AS pendingOrders
  `).get();
  return res.json(stats);
});

app.get('/api/admin/categories', requireAdmin, (req, res) => {
  return res.json(getAdminCategories());
});

app.post('/api/admin/categories', requireAdmin, (req, res) => {
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  if (!name || name.length > 60) return sendError(res, 400, 'Enter a category name up to 60 characters.');
  if (db.prepare('SELECT id FROM categories WHERE name = ? COLLATE NOCASE').get(name)) {
    return sendError(res, 409, 'A category with that name already exists.');
  }
  const slug = slugify(name);
  if (db.prepare('SELECT id FROM categories WHERE slug = ?').get(slug)) {
    return sendError(res, 409, 'A category with a similar URL name already exists.');
  }
  const result = db.prepare('INSERT INTO categories (name, slug) VALUES (?, ?)').run(name, slug);
  const category = getAdminCategories().find((entry) => entry.id === Number(result.lastInsertRowid));
  return res.status(201).json(category);
});

app.put('/api/admin/categories/:id', requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) return sendError(res, 400, 'Choose a valid category.');
  const current = db.prepare('SELECT id FROM categories WHERE id = ?').get(id);
  if (!current) return sendError(res, 404, 'Category not found.');
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  if (!name || name.length > 60) return sendError(res, 400, 'Enter a category name up to 60 characters.');
  if (db.prepare('SELECT id FROM categories WHERE name = ? COLLATE NOCASE AND id != ?').get(name, id)) {
    return sendError(res, 409, 'A category with that name already exists.');
  }
  const slug = slugify(name);
  if (db.prepare('SELECT id FROM categories WHERE slug = ? AND id != ?').get(slug, id)) {
    return sendError(res, 409, 'A category with a similar URL name already exists.');
  }
  db.prepare('UPDATE categories SET name = ?, slug = ? WHERE id = ?').run(name, slug, id);
  const category = getAdminCategories().find((entry) => entry.id === id);
  return res.json(category);
});

app.delete('/api/admin/categories/:id', requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) return sendError(res, 400, 'Choose a valid category.');
  if (!db.prepare('SELECT id FROM categories WHERE id = ?').get(id)) {
    return sendError(res, 404, 'Category not found.');
  }
  const productCount = db.prepare('SELECT COUNT(*) AS count FROM products WHERE category_id = ?').get(id).count;
  if (productCount > 0) return sendError(res, 409, 'Move or delete this category’s products before deleting it.');
  db.prepare('DELETE FROM categories WHERE id = ?').run(id);
  return res.status(204).end();
});

function readAdminProductInput(req, res, current = null) {
  const body = req.body || {};
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const description = typeof body.description === 'string' ? body.description.trim() : '';
  const categoryId = Number(body.categoryId);
  const price = Number(body.price);
  const stock = Number(body.stock);
  if (!name || name.length > 120) {
    sendError(res, 400, 'Enter a product name up to 120 characters.');
    return null;
  }
  if (!description || description.length > 2000) {
    sendError(res, 400, 'Enter a product description up to 2,000 characters.');
    return null;
  }
  if (!Number.isSafeInteger(categoryId) || categoryId < 1
      || !db.prepare('SELECT id FROM categories WHERE id = ?').get(categoryId)) {
    sendError(res, 400, 'Choose an existing category.');
    return null;
  }
  if (!Number.isSafeInteger(price) || price < 1 || price > 1000000000) {
    sendError(res, 400, 'Enter a whole-number price between 1 and 1,000,000,000.');
    return null;
  }
  if (body.stock === '' || body.stock === undefined || body.stock === null
      || !Number.isSafeInteger(stock) || stock < 0 || stock > 1000000) {
    sendError(res, 400, 'Enter a whole-number stock quantity between 0 and 1,000,000.');
    return null;
  }
  return {
    categoryId,
    name,
    slug: uniqueProductSlug(name, current ? current.id : 0),
    description,
    material: current ? current.material : 'FurnitureHub selection',
    price,
    stock,
    imageUrl: req.file ? `/images/uploads/${req.file.filename}` : current ? current.image_url : '/images/product-placeholder.svg',
  };
}

app.get('/api/admin/products', requireAdmin, (req, res) => {
  return res.json(getAdminProducts());
});

app.post('/api/admin/products', requireAdmin, uploadProductImage, (req, res) => {
  const input = readAdminProductInput(req, res);
  if (!input) return;
  const result = db.prepare(`
    INSERT INTO products
      (category_id, name, slug, description, material, price, image_url, stock)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    input.categoryId, input.name, input.slug, input.description,
    input.material, input.price, input.imageUrl, input.stock,
  );
  return res.status(201).json(getAdminProduct(Number(result.lastInsertRowid)));
});

app.put('/api/admin/products/:id', requireAdmin, uploadProductImage, (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) return sendError(res, 400, 'Choose a valid product.');
  const current = db.prepare('SELECT id, image_url, material FROM products WHERE id = ?').get(id);
  if (!current) return sendError(res, 404, 'Product not found.');
  const input = readAdminProductInput(req, res, current);
  if (!input) return;
  db.prepare(`
    UPDATE products
    SET category_id = ?, name = ?, slug = ?, description = ?, material = ?,
        price = ?, image_url = ?, stock = ?
    WHERE id = ?
  `).run(
    input.categoryId, input.name, input.slug, input.description,
    input.material, input.price, input.imageUrl, input.stock, id,
  );
  return res.json(getAdminProduct(id));
});

app.delete('/api/admin/products/:id', requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) return sendError(res, 400, 'Choose a valid product.');
  if (!db.prepare('SELECT id FROM products WHERE id = ?').get(id)) {
    return sendError(res, 404, 'Product not found.');
  }
  db.prepare('DELETE FROM products WHERE id = ?').run(id);
  return res.status(204).end();
});

app.get('/api/admin/orders', requireAdmin, (req, res) => {
  const orders = db.prepare(`
    SELECT id, order_number AS orderNumber, customer_name AS customerName,
           created_at AS createdAt, total, status
    FROM orders ORDER BY created_at DESC, id DESC LIMIT 5
  `).all();
  return res.json(orders);
});

app.put('/api/admin/orders/:id/status', requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) return sendError(res, 400, 'Choose a valid order.');
  const statuses = ['Processing', 'Shipped', 'Delivered', 'Cancelled'];
  const status = typeof req.body?.status === 'string' ? req.body.status : '';
  if (!statuses.includes(status)) return sendError(res, 400, 'Choose a valid order status.');
  const order = db.prepare('SELECT id FROM orders WHERE id = ?').get(id);
  if (!order) return sendError(res, 404, 'Order not found.');
  db.prepare('UPDATE orders SET status = ? WHERE id = ?').run(status, id);
  return res.json({ id, status });
});

app.get('/api/admin/summary', requireAdmin, (req, res) => {
  const counts = db.prepare(`
    SELECT
      (SELECT COUNT(*) FROM products) AS products,
      (SELECT COUNT(*) FROM categories) AS categories,
      (SELECT COUNT(*) FROM orders) AS orders,
      (SELECT COUNT(*) FROM orders WHERE status = 'Processing') AS pendingOrders
  `).get();
  const products = db.prepare(`
    SELECT p.id, p.name, p.price, p.stock, c.name AS category
    FROM products p JOIN categories c ON c.id = p.category_id
    ORDER BY p.id
  `).all();
  const orders = db.prepare(`
    SELECT order_number AS orderNumber, customer_name AS customerName,
           created_at AS createdAt, total, status
    FROM orders ORDER BY id DESC LIMIT 5
  `).all();
  res.json({ counts, products, orders });
});

app.get('/', (req, res) => res.sendFile(path.join(publicDirectory, 'index.html')));

app.use((req, res) => sendError(res, 404, 'The requested page or API route was not found.'));
app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  if (error instanceof SyntaxError && 'body' in error) {
    return sendError(res, 400, 'Request body must be valid JSON.');
  }
  console.error(error);
  return sendError(res, 500, 'An unexpected server error occurred.');
});

initializeAuthStore()
  .then(() => {
    app.listen(port, () => {
      console.log(`FurnitureHub is running at http://localhost:${port}`);
    });
  })
  .catch((error) => {
    console.error('Unable to initialize the authentication database.', error);
    process.exitCode = 1;
  });