require('dotenv').config();

const bcrypt = require('bcryptjs');
const cors = require('cors');
const express = require('express');
const jwt = require('jsonwebtoken');
const { db, initializeDatabase } = require('./database');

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
  return { ...product, id: String(product.id), price: Number(product.price) };
}

function formatOrder(order) {
  return {
    ...order,
    id: String(order.id),
    user_id: order.user_id === null ? null : String(order.user_id),
    items: typeof order.items === 'string' ? JSON.parse(order.items) : order.items,
    total_amount: Number(order.total_amount),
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

  const normalizedEmail = email.trim().toLowerCase();
  const existingUser = await db.query('SELECT id FROM users WHERE email = $1', [normalizedEmail]);
  if (existingUser.rowCount > 0) {
    return sendError(res, 400, 'Email already exists');
  }

  try {
    const result = await db.query(
      'INSERT INTO users (name, email, password) VALUES ($1, $2, $3) RETURNING id',
      [name.trim(), normalizedEmail, await bcrypt.hash(password, 10)]
    );

    return res.status(200).json({
      message: 'User registered successfully',
      id: String(result.rows[0].id),
    });
  } catch (error) {
    if (error.code === '23505') {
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

  const result = await db.query('SELECT * FROM users WHERE email = $1', [email.trim().toLowerCase()]);
  const user = result.rows[0];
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

app.post('/users/make-admin', async (req, res) => {
  if (!process.env.ADMIN_SECRET || req.query.secret !== process.env.ADMIN_SECRET) {
    return sendError(res, 403, 'Invalid secret');
  }

  const email = req.query.email;
  if (typeof email !== 'string') {
    return sendError(res, 422, 'Email is required');
  }

  const result = await db.query(
    'UPDATE users SET role = $1 WHERE email = $2 RETURNING email',
    ['admin', email.trim().toLowerCase()]
  );
  if (result.rowCount === 0) {
    return sendError(res, 404, 'User not found');
  }

  return res.json({ message: `${email} is now an admin` });
});

app.get('/users/me', requireUser, async (req, res) => {
  const result = await db.query(
    'SELECT id, name, email, role FROM users WHERE email = $1',
    [req.user.email]
  );
  const user = result.rows[0];
  if (!user) {
    return sendError(res, 404, 'User not found');
  }

  return res.json({ ...user, id: String(user.id) });
});

app.get('/products/', async (req, res) => {
  const result = await db.query('SELECT * FROM products ORDER BY id');
  return res.json(result.rows.map(formatProduct));
});

app.get('/products/search/:keyword', async (req, res) => {
  const keyword = `%${req.params.keyword.toLowerCase()}%`;
  const result = await db.query(
    'SELECT * FROM products WHERE LOWER(name) LIKE $1 OR LOWER(category) LIKE $1 ORDER BY id',
    [keyword]
  );
  return res.json(result.rows.map(formatProduct));
});

app.get('/products/:product_id', async (req, res) => {
  const id = getId(req.params.product_id);
  const result = id === null
    ? { rows: [] }
    : await db.query('SELECT * FROM products WHERE id = $1', [id]);
  const product = result.rows[0];
  if (!product) {
    return sendError(res, 404, 'Product not found');
  }

  return res.json(formatProduct(product));
});

app.post('/products/', requireAdmin, async (req, res) => {
  const product = getProductInput(req.body);
  if (!product) {
    return sendError(res, 422, 'Invalid product data');
  }

  const result = await db.query(`
    INSERT INTO products (name, description, price, category, stock, image_url)
    VALUES ($1, $2, $3, $4, $5, $6)
    RETURNING id
  `, [
    product.name,
    product.description,
    product.price,
    product.category,
    product.stock,
    product.image_url,
  ]);
  return res.status(200).json({ message: 'Product added', id: String(result.rows[0].id) });
});

app.put('/products/:product_id', requireAdmin, async (req, res) => {
  const id = getId(req.params.product_id);
  const product = getProductInput(req.body);
  if (id === null) {
    return sendError(res, 404, 'Product not found');
  }
  if (!product) {
    return sendError(res, 422, 'Invalid product data');
  }

  const result = await db.query(`
    UPDATE products
    SET name = $1, description = $2, price = $3, category = $4, stock = $5, image_url = $6
    WHERE id = $7
    RETURNING id
  `, [
    product.name,
    product.description,
    product.price,
    product.category,
    product.stock,
    product.image_url,
    id,
  ]);
  if (result.rowCount === 0) {
    return sendError(res, 404, 'Product not found');
  }

  return res.json({ message: 'Product updated' });
});

app.delete('/products/:product_id', requireAdmin, async (req, res) => {
  const id = getId(req.params.product_id);
  const result = id === null
    ? { rowCount: 0 }
    : await db.query('DELETE FROM products WHERE id = $1 RETURNING id', [id]);
  if (result.rowCount === 0) {
    return sendError(res, 404, 'Product not found');
  }

  return res.json({ message: 'Product deleted' });
});

app.post('/orders/', async (req, res) => {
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

  const client = await db.connect();
  let inTransaction = false;
  try {
    await client.query('BEGIN');
    inTransaction = true;

    let total = 0;
    const orderItems = [];
    const quantityByProduct = new Map();
    const productIds = [...new Set(
      items.map(item => getId(String(item.product_id)))
    )].sort((left, right) => left - right);
    const productsById = new Map();

    for (const productId of productIds) {
      const result = await client.query(
        'SELECT * FROM products WHERE id = $1 FOR UPDATE',
        [productId]
      );
      const product = result.rows[0];
      if (!product) {
        await client.query('ROLLBACK');
        inTransaction = false;
        return sendError(res, 404, `Product ${productId} not found`);
      }
      productsById.set(String(product.id), product);
    }

    for (const item of items) {
      const productId = getId(String(item.product_id));
      const product = productsById.get(String(productId));
      total += Number(product.price) * item.quantity;
      quantityByProduct.set(
        String(productId),
        (quantityByProduct.get(String(productId)) || 0) + item.quantity
      );
      orderItems.push({
        product_id: String(productId),
        name: product.name,
        price: Number(product.price),
        quantity: item.quantity,
      });
    }

    for (const [productId, quantity] of quantityByProduct) {
      const product = productsById.get(productId);
      if (product.stock < quantity) {
        await client.query('ROLLBACK');
        inTransaction = false;
        return sendError(res, 400, `Not enough stock for ${product.name}`);
      }
    }

    for (const [productId, quantity] of quantityByProduct) {
      const product = productsById.get(productId);
      await client.query(
        'UPDATE products SET stock = $1 WHERE id = $2',
        [Number(product.stock) - quantity, productId]
      );
    }

    const result = await client.query(`
      INSERT INTO orders (user_id, guest_email, items, shipping_address, total_amount, created_at)
      VALUES ($1, $2, $3::jsonb, $4, $5, $6)
      RETURNING id
    `, [
      userId === null ? null : String(userId),
      guestEmail,
      JSON.stringify(orderItems),
      address.trim(),
      total,
      new Date().toISOString(),
    ]);

    await client.query('COMMIT');
    inTransaction = false;
    return res.json({
      message: 'Order placed successfully',
      order_id: String(result.rows[0].id),
      total,
    });
  } catch (error) {
    if (inTransaction) {
      await client.query('ROLLBACK');
    }
    throw error;
  } finally {
    client.release();
  }
});

app.get('/orders/', async (req, res) => {
  const result = await db.query('SELECT * FROM orders ORDER BY id DESC');
  return res.json(result.rows.map(formatOrder));
});

app.get('/orders/user/:user_id', async (req, res) => {
  const userId = getId(req.params.user_id);
  if (userId === null) {
    return res.json([]);
  }

  const result = await db.query(
    'SELECT * FROM orders WHERE user_id = $1 ORDER BY id DESC',
    [String(userId)]
  );
  return res.json(result.rows.map(formatOrder));
});

app.get('/orders/:order_id', async (req, res) => {
  const id = getId(req.params.order_id);
  const result = id === null
    ? { rows: [] }
    : await db.query('SELECT * FROM orders WHERE id = $1', [id]);
  const order = result.rows[0];
  if (!order) {
    return sendError(res, 404, 'Order not found');
  }

  return res.json(formatOrder(order));
});

app.put('/orders/:order_id/status', async (req, res) => {
  const id = getId(req.params.order_id);
  const { status } = req.query;
  if (typeof status !== 'string' || !validOrderStatuses.includes(status)) {
    return sendError(res, 400, `Status must be one of ${validOrderStatuses}`);
  }
  if (id === null) {
    return sendError(res, 404, 'Order not found');
  }

  const result = await db.query(
    'UPDATE orders SET status = $1 WHERE id = $2 RETURNING id',
    [status, id]
  );
  if (result.rowCount === 0) {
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

async function start() {
  await initializeDatabase();
  app.listen(port, () => {
    console.log(`Ecommerce API listening on http://localhost:${port}`);
  });
}

start().catch((error) => {
  console.error('Failed to start ecommerce API:', error);
  process.exitCode = 1;
});
