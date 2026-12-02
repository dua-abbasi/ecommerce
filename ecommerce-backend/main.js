require('dotenv').config();

const bcrypt = require('bcryptjs');
const cors = require('cors');
const express = require('express');
const jwt = require('jsonwebtoken');
const db = require('./database');

const app = express();
const port = Number(process.env.PORT) || 8000;
const jwtSecret = process.env.JWT_SECRET || 'local-development-secret-change-before-deploy';
const validOrderStatuses = ['pending', 'confirmed', 'shipped', 'delivered', 'cancelled'];

if (process.env.NODE_ENV === 'production' && !process.env.JWT_SECRET) {
  throw new Error('JWT_SECRET must be set in production');
}

app.use(cors());
app.use(express.json());

function sendError(res, status, detail) {
  return res.status(status).json({ detail });
}

function getId(value) {
  if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value)) {
    return null;
  }

  const id = Number(value);
  return Number.isSafeInteger(id) ? id : null;
}

function getProductInput(body) {
  const { name, description, price, category, stock, image_url: imageUrl = null } = body;

  if (
    typeof name !== 'string' ||
    !name.trim() ||
    typeof description !== 'string' ||
    typeof category !== 'string' ||
    typeof price !== 'number' ||
    !Number.isFinite(price) ||
    price < 0 ||
    !Number.isInteger(stock) ||
    stock < 0 ||
    (imageUrl !== null && typeof imageUrl !== 'string')
  ) {
    return null;
  }

  return {
    name: name.trim(),
    description,
    price,
    category,
    stock,
    image_url: imageUrl,
  };
}

function formatProduct(product) {
  return { ...product, id: String(product.id) };
}

function formatOrder(order) {
  return {
    ...order,
    id: String(order.id),
    user_id: order.user_id === null ? null : String(order.user_id),
    items: JSON.parse(order.items),
  };
}

function requireUser(req, res, next) {
  const authorization = req.get('authorization');
  const token = authorization?.match(/^Bearer\s+(.+)$/i)?.[1];

  if (!token) {
    return sendError(res, 401, 'Not authenticated');
  }

  try {
    req.user = jwt.verify(token, jwtSecret);
    return next();
  } catch {
    return sendError(res, 401, 'Invalid token');
  }
}

function requireAdmin(req, res, next) {
  return requireUser(req, res, () => {
    if (req.user.role !== 'admin') {
      return sendError(res, 403, 'Admin access required');
    }

    return next();
  });
}

app.get('/', (req, res) => {
  res.json({ message: 'Ecommerce API is running!' });
});

app.post('/users/register', async (req, res) => {
  const { name, email, password } = req.body;

  if (
    typeof name !== 'string' ||
    !name.trim() ||
    typeof email !== 'string' ||
    !email.trim() ||
    typeof password !== 'string' ||
    !password
  ) {
    return sendError(res, 422, 'Name, email, and password are required');
  }

  if (db.prepare('SELECT id FROM users WHERE email = ?').get(email.trim())) {
    return sendError(res, 400, 'Email already exists');
  }

  try {
    const result = db.prepare(
      'INSERT INTO users (name, email, password) VALUES (?, ?, ?)'
    ).run(name.trim(), email.trim(), await bcrypt.hash(password, 10));

    return res.status(200).json({ message: 'User registered successfully', id: String(result.lastInsertRowid) });
  } catch (error) {
    if (error.code === 'SQLITE_CONSTRAINT_UNIQUE') {
      return sendError(res, 400, 'Email already exists');
    }
    throw error;
  }
});

app.post('/users/login', async (req, res) => {
  const { email, password } = req.body;
  if (typeof email !== 'string' || typeof password !== 'string') {
    return sendError(res, 401, 'Invalid credentials');
  }

  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email.trim());
  if (!user || !(await bcrypt.compare(password, user.password))) {
    return sendError(res, 401, 'Invalid credentials');
  }

  const role = user.role || 'user';
  const accessToken = jwt.sign(
    { id: String(user.id), email: user.email, role },
    jwtSecret,
    { expiresIn: '7d' }
  );

  return res.json({ access_token: accessToken, token_type: 'bearer', role });
});

app.post('/users/make-admin', (req, res) => {
  if (!process.env.ADMIN_SECRET || req.query.secret !== process.env.ADMIN_SECRET) {
    return sendError(res, 403, 'Invalid secret');
  }

  const email = req.query.email;
  if (typeof email !== 'string') {
    return sendError(res, 422, 'Email is required');
  }

  const result = db.prepare('UPDATE users SET role = ? WHERE email = ?')
    .run('admin', email.trim());
  if (result.changes === 0) {
    return sendError(res, 404, 'User not found');
  }

  return res.json({ message: `${email} is now an admin` });
});

app.get('/users/me', requireUser, (req, res) => {
  const user = db.prepare('SELECT id, name, email, role FROM users WHERE email = ?')
    .get(req.user.email);
  if (!user) {
    return sendError(res, 404, 'User not found');
  }

  return res.json({ ...user, id: String(user.id) });
});

app.get('/products/', (req, res) => {
  const products = db.prepare('SELECT * FROM products ORDER BY id').all();
  return res.json(products.map(formatProduct));
});

app.get('/products/search/:keyword', (req, res) => {
  const keyword = `%${req.params.keyword.toLowerCase()}%`;
  const products = db.prepare(
    'SELECT * FROM products WHERE LOWER(name) LIKE ? OR LOWER(category) LIKE ? ORDER BY id'
  ).all(keyword, keyword);
  return res.json(products.map(formatProduct));
});

app.get('/products/:product_id', (req, res) => {
  const id = getId(req.params.product_id);
  const product = id === null ? null : db.prepare('SELECT * FROM products WHERE id = ?').get(id);
  if (!product) {
    return sendError(res, 404, 'Product not found');
  }

  return res.json(formatProduct(product));
});

app.post('/products/', requireAdmin, (req, res) => {
  const product = getProductInput(req.body);
  if (!product) {
    return sendError(res, 422, 'Invalid product data');
  }

  const result = db.prepare(`
    INSERT INTO products (name, description, price, category, stock, image_url)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(
    product.name,
    product.description,
    product.price,
    product.category,
    product.stock,
    product.image_url
  );
  return res.status(200).json({ message: 'Product added', id: String(result.lastInsertRowid) });
});

app.put('/products/:product_id', requireAdmin, (req, res) => {
  const id = getId(req.params.product_id);
  const product = getProductInput(req.body);
  if (id === null) {
    return sendError(res, 404, 'Product not found');
  }
  if (!product) {
    return sendError(res, 422, 'Invalid product data');
  }

  const result = db.prepare(`
    UPDATE products
    SET name = ?, description = ?, price = ?, category = ?, stock = ?, image_url = ?
    WHERE id = ?
  `).run(
    product.name,
    product.description,
    product.price,
    product.category,
    product.stock,
    product.image_url,
    id
  );
  if (result.changes === 0) {
    return sendError(res, 404, 'Product not found');
  }

  return res.json({ message: 'Product updated' });
});

app.delete('/products/:product_id', requireAdmin, (req, res) => {
  const id = getId(req.params.product_id);
  const result = id === null ? { changes: 0 } : db.prepare('DELETE FROM products WHERE id = ?').run(id);
  if (result.changes === 0) {
    return sendError(res, 404, 'Product not found');
  }

  return res.json({ message: 'Product deleted' });
});

app.post('/orders/', (req, res) => {
  const { user_id: userId = null, guest_email: guestEmail = null, items, shipping_address: address } = req.body;

  if (
    !Array.isArray(items) ||
    items.length === 0 ||
    typeof address !== 'string' ||
    !address.trim() ||
    (userId !== null && typeof userId !== 'string' && typeof userId !== 'number') ||
    (guestEmail !== null && typeof guestEmail !== 'string') ||
    items.some(item => !item || getId(String(item.product_id)) === null || !Number.isInteger(item.quantity) || item.quantity < 1)
  ) {
    return sendError(res, 422, 'Invalid order data');
  }

  const createOrder = db.transaction(() => {
    let total = 0;
    const orderItems = [];
    const quantityByProduct = new Map();

    for (const item of items) {
      const product = db.prepare('SELECT * FROM products WHERE id = ?')
        .get(getId(String(item.product_id)));
      if (!product) {
        return { error: `Product ${item.product_id} not found`, status: 404 };
      }

      total += product.price * item.quantity;
      quantityByProduct.set(
        product.id,
        (quantityByProduct.get(product.id) || 0) + item.quantity
      );
      orderItems.push({
        product_id: String(product.id),
        name: product.name,
        price: product.price,
        quantity: item.quantity,
      });
    }

    for (const [productId, quantity] of quantityByProduct) {
      const product = db.prepare('SELECT name, stock FROM products WHERE id = ?').get(productId);
      if (product.stock < quantity) {
        return { error: `Not enough stock for ${product.name}`, status: 400 };
      }
    }

    for (const [productId, quantity] of quantityByProduct) {
      db.prepare('UPDATE products SET stock = stock - ? WHERE id = ?').run(quantity, productId);
    }

    const result = db.prepare(`
      INSERT INTO orders (user_id, guest_email, items, shipping_address, total_amount, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(
      userId === null ? null : String(userId),
      guestEmail,
      JSON.stringify(orderItems),
      address.trim(),
      total,
      new Date().toISOString()
    );

    return { id: String(result.lastInsertRowid), total };
  });

  const order = createOrder.immediate();
  if (order.error) {
    return sendError(res, order.status, order.error);
  }

  return res.json({
    message: 'Order placed successfully',
    order_id: order.id,
    total: order.total,
  });
});

app.get('/orders/', (req, res) => {
  const orders = db.prepare('SELECT * FROM orders ORDER BY id DESC').all();
  return res.json(orders.map(formatOrder));
});

app.get('/orders/user/:user_id', (req, res) => {
  const userId = getId(req.params.user_id);
  if (userId === null) {
    return res.json([]);
  }

  const orders = db.prepare('SELECT * FROM orders WHERE user_id = ? ORDER BY id DESC')
    .all(String(userId));
  return res.json(orders.map(formatOrder));
});

app.get('/orders/:order_id', (req, res) => {
  const id = getId(req.params.order_id);
  const order = id === null ? null : db.prepare('SELECT * FROM orders WHERE id = ?').get(id);
  if (!order) {
    return sendError(res, 404, 'Order not found');
  }

  return res.json(formatOrder(order));
});

app.put('/orders/:order_id/status', (req, res) => {
  const id = getId(req.params.order_id);
  const { status } = req.query;
  if (typeof status !== 'string' || !validOrderStatuses.includes(status)) {
    return sendError(res, 400, `Status must be one of ${validOrderStatuses}`);
  }
  if (id === null) {
    return sendError(res, 404, 'Order not found');
  }

  const result = db.prepare('UPDATE orders SET status = ? WHERE id = ?').run(status, id);
  if (result.changes === 0) {
    return sendError(res, 404, 'Order not found');
  }

  return res.json({ message: `Order status updated to ${status}` });
});

app.use((error, req, res, next) => {
  if (res.headersSent) {
    return next(error);
  }
  if (error instanceof SyntaxError && error.status === 400 && 'body' in error) {
    return sendError(res, 400, 'Invalid JSON body');
  }

  console.error(error);
  return sendError(res, 500, 'Internal server error');
});

app.listen(port, () => {
  console.log(`Ecommerce API listening on http://localhost:${port}`);
});
