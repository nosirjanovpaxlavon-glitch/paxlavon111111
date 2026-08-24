/* =============================================
   CAKECRAFT 3D — Server.js
   Express + SQLite backend
   ============================================= */
const express = require('express');
const path    = require('path');
const sqlite3 = require('sqlite3').verbose();
const bcrypt  = require('bcryptjs');
const jwt     = require('jsonwebtoken');
const cors    = require('cors');

const app        = express();
const PORT       = process.env.PORT || 4001;
const JWT_SECRET = 'cakecraft_secret_2026';

// ===== DATABASE =====
const db = new sqlite3.Database(path.join(__dirname, 'cakecraft.db'), err => {
  if (err) console.error('DB xatosi:', err.message);
  else     console.log('✅ Ma\'lumotlar bazasiga ulandi');
});

const run = (sql, p=[]) => new Promise((ok,err) => db.run(sql, p, function(e){ e ? err(e) : ok(this); }));
const get = (sql, p=[]) => new Promise((ok,err) => db.get(sql, p, (e,r) => e ? err(e) : ok(r)));
const all = (sql, p=[]) => new Promise((ok,err) => db.all(sql, p, (e,r) => e ? err(e) : ok(r)));

async function initDB() {
  await run(`PRAGMA journal_mode = WAL`);

  await run(`CREATE TABLE IF NOT EXISTS users (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    name       TEXT    NOT NULL,
    phone      TEXT    NOT NULL UNIQUE,
    email      TEXT,
    password   TEXT,
    role       TEXT    NOT NULL DEFAULT 'customer',
    created_at TEXT    NOT NULL DEFAULT (datetime('now'))
  )`);

  await run(`CREATE TABLE IF NOT EXISTS orders (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    order_number TEXT    NOT NULL UNIQUE,
    customer_name TEXT   NOT NULL,
    customer_phone TEXT  NOT NULL,
    address      TEXT    NOT NULL,
    delivery_date TEXT   NOT NULL,
    delivery_time TEXT   NOT NULL,
    occasion     TEXT,
    note         TEXT,
    payment      TEXT    NOT NULL DEFAULT 'cash',
    tiers        INTEGER NOT NULL DEFAULT 2,
    shape        TEXT    NOT NULL DEFAULT 'round',
    cake_color   TEXT    NOT NULL DEFAULT '#FFB6C1',
    color_name   TEXT    NOT NULL DEFAULT 'Pushti',
    cream_type   TEXT    NOT NULL DEFAULT 'smooth',
    decor        TEXT    NOT NULL DEFAULT 'flowers',
    decor_name   TEXT    NOT NULL DEFAULT 'Gullar',
    candles      TEXT    NOT NULL DEFAULT '0',
    cake_text    TEXT,
    flavor       TEXT    NOT NULL DEFAULT 'vanilla',
    flavor_name  TEXT    NOT NULL DEFAULT 'Vanil',
    weight       REAL    NOT NULL DEFAULT 2,
    allergies    TEXT    NOT NULL DEFAULT '[]',
    total_price  REAL    NOT NULL,
    status       TEXT    NOT NULL DEFAULT 'new',
    created_at   TEXT    NOT NULL DEFAULT (datetime('now'))
  )`);

  await run(`CREATE TABLE IF NOT EXISTS reviews (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    order_id   INTEGER,
    name       TEXT    NOT NULL,
    rating     INTEGER NOT NULL DEFAULT 5,
    comment    TEXT    NOT NULL,
    created_at TEXT    NOT NULL DEFAULT (datetime('now'))
  )`);

  await run(`CREATE TABLE IF NOT EXISTS newsletter (
    id    INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`);

  await seedData();
  console.log('✅ Jadvallar tayyor');
}

async function seedData() {
  const c = await get(`SELECT COUNT(*) as n FROM reviews`);
  if (c.n > 0) return;

  const reviews = [
    ['Malika Yusupova', 5, 'To\'y tortim ajoyib chiqdi! 3D builder orqali o\'zim dizayn qildim.'],
    ['Aziza Rahimova',  5, 'Bolam uchun unicorn tort buyurtma berdim. Juda chiroyli!'],
    ['Jasur Mirzayev',  5, 'Korporativ tortimizga logotipni tushirishdi. Mukammal xizmat!'],
  ];
  for (const [n,r,c] of reviews)
    await run(`INSERT INTO reviews (name,rating,comment) VALUES (?,?,?)`, [n,r,c]);
  console.log('✅ Demo ma\'lumotlar yuklandi');
}

// ===== MIDDLEWARE =====
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

function auth(req, res, next) {
  const token = req.headers.authorization?.split(' ')[1];
  if (!token) return res.status(401).json({ error: 'Token kerak' });
  try { req.user = jwt.verify(token, JWT_SECRET); next(); }
  catch { res.status(401).json({ error: 'Token yaroqsiz' }); }
}

// ===== ROUTES =====

// --- Buyurtma berish ---
app.post('/api/orders', async (req, res) => {
  try {
    const { cake, customer, totalPrice } = req.body;
    if (!customer?.name || !customer?.phone || !customer?.address)
      return res.status(400).json({ error: 'Ism, telefon va manzil majburiy' });

    const orderNumber = 'CC-' + Date.now().toString().slice(-6);

    await run(`INSERT INTO orders (
      order_number, customer_name, customer_phone, address,
      delivery_date, delivery_time, occasion, note, payment,
      tiers, shape, cake_color, color_name, cream_type,
      decor, decor_name, candles, cake_text,
      flavor, flavor_name, weight, allergies, total_price
    ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, [
      orderNumber, customer.name, customer.phone, customer.address,
      customer.date, customer.time, customer.occasion||'', customer.note||'',
      customer.payment||'cash',
      cake.tiers, cake.shape, cake.color, cake.colorName, cake.creamType,
      cake.decor, cake.decorName, String(cake.candles), cake.text||'',
      cake.flavor, cake.flavorName, cake.weight,
      JSON.stringify(cake.allergies||[]), totalPrice
    ]);

    res.json({ success:true, orderNumber, message:'Buyurtma qabul qilindi!' });
  } catch(err) {
    console.error(err);
    res.status(500).json({ error: 'Server xatosi' });
  }
});

// --- Barcha buyurtmalar (admin) ---
app.get('/api/orders', auth, async (req, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ error:'Ruxsat yo\'q' });
  const orders = await all(`SELECT * FROM orders ORDER BY created_at DESC`);
  res.json(orders.map(o => ({ ...o, allergies: JSON.parse(o.allergies) })));
});

// --- Buyurtma holati yangilash ---
app.put('/api/orders/:id/status', auth, async (req, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ error:'Ruxsat yo\'q' });
  const { status } = req.body;
  const valid = ['new','confirmed','baking','ready','delivered','cancelled'];
  if (!valid.includes(status)) return res.status(400).json({ error:'Noto\'g\'ri holat' });
  await run(`UPDATE orders SET status=? WHERE id=?`, [status, req.params.id]);
  res.json({ success:true });
});

// --- Mijoz buyurtmalarini ko'rish ---
app.get('/api/orders/track/:phone', async (req, res) => {
  const orders = await all(
    `SELECT order_number,customer_name,delivery_date,status,total_price,flavor_name,tiers,created_at
     FROM orders WHERE customer_phone=? ORDER BY created_at DESC`,
    [req.params.phone]
  );
  if (!orders.length) return res.status(404).json({ error:'Buyurtma topilmadi' });
  res.json(orders);
});

// --- Sharhlar ---
app.get('/api/reviews', async (req, res) => {
  const reviews = await all(`SELECT * FROM reviews ORDER BY created_at DESC LIMIT 20`);
  res.json(reviews);
});

app.post('/api/reviews', async (req, res) => {
  const { name, rating, comment, orderId } = req.body;
  if (!name || !comment) return res.status(400).json({ error:'Ism va izoh kerak' });
  if (rating < 1 || rating > 5) return res.status(400).json({ error:'Reyting 1-5 orasida' });
  await run(`INSERT INTO reviews (order_id,name,rating,comment) VALUES (?,?,?,?)`,
    [orderId||null, name, rating||5, comment]);
  res.json({ success:true });
});

// --- Statistika ---
app.get('/api/stats', async (req, res) => {
  const [orders, revenue, reviews, newOrders] = await Promise.all([
    get(`SELECT COUNT(*) as n FROM orders`),
    get(`SELECT COALESCE(SUM(total_price),0) as s FROM orders WHERE status != 'cancelled'`),
    get(`SELECT COUNT(*) as n FROM reviews`),
    get(`SELECT COUNT(*) as n FROM orders WHERE status='new'`),
  ]);
  res.json({
    totalOrders:  orders.n,
    totalRevenue: revenue.s,
    totalReviews: reviews.n,
    newOrders:    newOrders.n,
  });
});

// --- Admin login ---
app.post('/api/admin/login', async (req, res) => {
  const { password } = req.body;
  if (password !== 'admin2026') return res.status(401).json({ error:'Parol noto\'g\'ri' });
  const token = jwt.sign({ role:'admin' }, JWT_SECRET, { expiresIn:'8h' });
  res.json({ token });
});

// --- Newsletter ---
app.post('/api/newsletter', async (req, res) => {
  const { email } = req.body;
  if (!email) return res.status(400).json({ error:'Email kerak' });
  try {
    await run(`INSERT INTO newsletter (email) VALUES (?)`, [email]);
    res.json({ success:true, message:'Obuna bo\'ldingiz!' });
  } catch { res.status(400).json({ error:'Bu email allaqachon obuna' }); }
});

// --- Static sahifalar ---
app.get('/',          (_, r) => r.sendFile(path.join(__dirname,'public','pages','index.html')));
app.get('/builder',   (_, r) => r.sendFile(path.join(__dirname,'public','pages','builder.html')));

// ===== START =====
initDB().then(() => {
  app.listen(PORT, () => {
    console.log(`
  ╔════════════════════════════════════════╗
  ║   🎂 CAKECRAFT 3D — Ishga tushdi!     ║
  ║   http://localhost:${PORT}               ║
  ║   Builder: http://localhost:${PORT}/builder ║
  ╚════════════════════════════════════════╝
    `);
  });
}).catch(err => console.error('Server xatosi:', err));

module.exports = app;
