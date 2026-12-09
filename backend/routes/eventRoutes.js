const express = require('express');
const pool = require('../db');

const {
  authenticate,
  requireRole,
  requireEventStaff,
} = require('../middleware/authMiddleware');

const router = express.Router();

const MAX_INT = 2147483647; // limita unui INTEGER din PostgreSQL



// Transforma un ID primit de la client intr-un numar valid, sau null.
function parseId(value) {
  if (!/^\d+$/.test(String(value))) return null;
  const n = Number(value);
  return Number.isSafeInteger(n) && n > 0 && n <= MAX_INT ? n : null;
}

// Verifica o data de forma 2026-12-31 sau 2026-12-31T20:00:00Z
// si ca data exista cu adevarat in calendar (nu 2026-02-31).
function isValidDate(value) {
  if (typeof value !== 'string' || value.length > 40) return false;
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|[+-]\d{2}:\d{2})?)?$/.exec(value);
  if (!match) return false;
  const [, year, month, day, hour = '0', minute = '0', second = '0'] = match;
  const date = new Date(Date.UTC(+year, +month - 1, +day, +hour, +minute, +second));
  return date.getUTCFullYear() === +year && date.getUTCMonth() === +month - 1 &&
    date.getUTCDate() === +day && +hour <= 23 && +minute <= 59 && +second <= 59 &&
    !Number.isNaN(Date.parse(value));
}

// Text nevid, de maxim maxLength caractere.
const isText = (value, maxLength) =>
  typeof value === 'string' && value.trim().length > 0 && value.trim().length <= maxLength;

function serverError(res, err) {
  console.error('Eroare la operatia cu evenimentul:', err.code || 'necunoscuta');
  return res.status(500).json({ error: 'Eroare de server' });
}

// Cere ca body-ul sa fie un obiect JSON (nu array, nu text).
function requireJsonBody(req, res, next) {
  if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
    return res.status(400).json({ error: 'Date invalide' });
  }
  next();
}

// Valideaza :id din URL si il pune in req.eventId ca numar.
function validateEventId(req, res, next) {
  const id = parseId(req.params.id);
  if (!id) return res.status(400).json({ error: 'ID invalid' });
  req.eventId = id;
  next();
}

// Validarea campurilor unui eveniment, folosita si la creare, si la editare.
// Returneaza textul erorii sau null daca totul e in regula.
function validateEventBody(body) {
  const { title, description, category, venueId, startDate, endDate } = body;

  if (!isText(title, 150) || !isText(category, 50)) {
    return 'Title si category sunt obligatorii';
  }
  if (description != null && (typeof description !== 'string' || description.length > 10000)) {
    return 'Descriere invalida';
  }
  if (!parseId(venueId)) return 'venueId invalid';
  if (!isValidDate(startDate)) return 'startDate invalida';
  if (endDate != null && !isValidDate(endDate)) return 'endDate invalida';
  if (endDate && Date.parse(endDate) <= Date.parse(startDate)) {
    return 'endDate trebuie sa fie dupa startDate';
  }
  return null;
}

// GET /venues - lista locatiilor
router.get('/venues', async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT venue_id, name, address, city
       FROM venue
       ORDER BY city, name`
    );
    res.json(result.rows);
  } catch (err) {
    serverError(res, err);
  }
});

// POST /venues - doar organizatorii adauga locatii
router.post('/venues', authenticate, requireRole('organizer'), requireJsonBody, async (req, res) => {
  const { name, address, city } = req.body;

  if (!isText(name, 150) || !isText(address, 255) || !isText(city, 100)) {
    return res.status(400).json({ error: 'name, address si city sunt obligatorii' });
  }

  try {
    const result = await pool.query(
      `INSERT INTO venue (name, address, city)
       VALUES ($1, $2, $3)
       RETURNING *`,
      [name.trim(), address.trim(), city.trim()]
    );
    res.status(201).json(result.rows[0]);
  } catch (err) {
    serverError(res, err);
  }
});

// GET /events?city=&category=&q=&from=&to=&status=
router.get('/events', async (req, res) => {
  const { city, category, q, from, to, status } = req.query;

  if ([city, category, q].some((v) => v !== undefined && (typeof v !== 'string' || v.length > 200))) {
    return res.status(400).json({ error: 'Filtru invalid' });
  }
  if (from && !isValidDate(from)) return res.status(400).json({ error: 'Data from invalida' });
  if (to && !isValidDate(to)) return res.status(400).json({ error: 'Data to invalida' });
  if (from && to && Date.parse(from) > Date.parse(to)) {
    return res.status(400).json({ error: 'Intervalul de date este invalid' });
  }
  if (status && !['active', 'cancelled', 'completed'].includes(status)) {
    return res.status(400).json({ error: 'Status invalid' });
  }

  // Construim WHERE-ul pas cu pas. Valorile merg separat in params
  // ($1, $2, ...), niciodata lipite in textul SQL (protectie SQL injection).
  const conditions = [];
  const params = [];
  function addCondition(sql, value) {
    params.push(value);
    conditions.push(sql.replace('?', `$${params.length}`));
  }

  addCondition('e.status = ?', status || 'active');
  if (city) addCondition('v.city ILIKE ?', `%${city}%`);
  if (category) addCondition('e.category ILIKE ?', `%${category}%`);
  if (q) addCondition('e.title ILIKE ?', `%${q}%`);
  if (from) addCondition('e.start_date >= ?', from);
  if (to) addCondition('e.start_date <= ?', to);

  try {
    const result = await pool.query(
      `SELECT
         e.event_id, e.title, e.description, e.category,
         e.start_date, e.end_date, e.status,
         v.name AS venue_name, v.city,
         o.name AS organizer_name,
         MIN(tt.price) AS min_price
       FROM event e
       JOIN venue v ON v.venue_id = e.venue_id
       JOIN organizer o ON o.user_id = e.organizer_id
       LEFT JOIN ticket_type tt ON tt.event_id = e.event_id
       WHERE ${conditions.join(' AND ')}
       GROUP BY e.event_id, v.venue_id, o.user_id
       ORDER BY e.start_date`,
      params
    );
    res.json(result.rows);
  } catch (err) {
    serverError(res, err);
  }
});

// GET /events/:id - detalii eveniment + tipurile de bilete
router.get('/events/:id', validateEventId, async (req, res) => {
  try {
    const eventResult = await pool.query(
      `SELECT e.*, v.name AS venue_name, v.address, v.city, o.name AS organizer_name
       FROM event e
       JOIN venue v ON v.venue_id = e.venue_id
       JOIN organizer o ON o.user_id = e.organizer_id
       WHERE e.event_id = $1`,
      [req.eventId]
    );

    const event = eventResult.rows[0];
    if (!event) return res.status(404).json({ error: 'Eveniment inexistent' });

    const typesResult = await pool.query(
      `SELECT ticket_type_id, name, price, total_supply, sold,
              total_supply - sold AS available
       FROM ticket_type
       WHERE event_id = $1
       ORDER BY price`,
      [req.eventId]
    );

    res.json({ ...event, ticketTypes: typesResult.rows });
  } catch (err) {
    serverError(res, err);
  }
});

// GET /events/:id/staff - doar staff-ul asociat evenimentului
router.get('/events/:id/staff', authenticate, requireRole('staff'), requireEventStaff, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT e.event_id, e.title, e.description, e.category, e.start_date,
              e.end_date, e.status, v.name AS venue_name, v.address, v.city
       FROM event e
       JOIN venue v ON v.venue_id = e.venue_id
       WHERE e.event_id = $1`,
      [req.params.id]
    );
    if (!result.rows[0]) return res.status(404).json({ error: 'Eveniment inexistent' });
    res.json(result.rows[0]);
  } catch (err) {
    serverError(res, err);
  }
});

// POST /events - doar organizatorii creeaza evenimente
router.post('/events', authenticate, requireRole('organizer'), requireJsonBody, async (req, res) => {
  const error = validateEventBody(req.body);
  if (error) return res.status(400).json({ error });

  const { title, description, category, venueId, startDate, endDate } = req.body;

  try {
    const result = await pool.query(
      `INSERT INTO event (organizer_id, venue_id, title, description, category, start_date, end_date)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING *`,
      [req.user.id, Number(venueId), title.trim(), description?.trim() || null,
        category.trim(), startDate, endDate || null]
    );
    res.status(201).json(result.rows[0]);
  } catch (err) {
    if (err.code === '23503') return res.status(400).json({ error: 'Locatie inexistenta' });
    serverError(res, err);
  }
});

// PUT /events/:id - doar organizatorul proprietar modifica evenimentul
router.put('/events/:id', authenticate, requireRole('organizer'), validateEventId, requireJsonBody, async (req, res) => {
  const allowed = ['title', 'description', 'category', 'venueId', 'startDate', 'endDate'];
  if (Object.keys(req.body).some((key) => !allowed.includes(key))) {
    return res.status(400).json({ error: 'Camp nepermis pentru modificare' });
  }

  const error = validateEventBody(req.body);
  if (error) return res.status(400).json({ error });

  const { title, description, category, venueId, startDate, endDate } = req.body;

  try {
    // "AND organizer_id = $8" asigura ca modifici doar evenimentul tau.
    const result = await pool.query(
      `UPDATE event
       SET title = $1, description = $2, category = $3, venue_id = $4,
           start_date = $5, end_date = $6
       WHERE event_id = $7 AND organizer_id = $8
       RETURNING *`,
      [title.trim(), description?.trim() || null, category.trim(), Number(venueId),
        startDate, endDate || null, req.eventId, req.user.id]
    );

    if (result.rowCount > 0) return res.json(result.rows[0]);

    // Niciun rand modificat: ori nu exista, ori nu e al tau.
    const exists = await pool.query('SELECT 1 FROM event WHERE event_id = $1', [req.eventId]);
    if (!exists.rowCount) return res.status(404).json({ error: 'Eveniment inexistent' });
    res.status(403).json({ error: 'Nu esti organizatorul acestui eveniment' });
  } catch (err) {
    if (err.code === '23503') return res.status(400).json({ error: 'Locatie inexistenta' });
    serverError(res, err);
  }
});

// PATCH /events/:id/cancel - anuleaza un eveniment activ
router.patch('/events/:id/cancel', authenticate, requireRole('organizer'), validateEventId, async (req, res) => {
  if (req.body && (typeof req.body !== 'object' || Array.isArray(req.body) || Object.keys(req.body).length)) {
    return res.status(400).json({ error: 'Endpoint-ul nu accepta campuri in body' });
  }

  try {
    const result = await pool.query(
      `UPDATE event SET status = 'cancelled'
       WHERE event_id = $1 AND organizer_id = $2 AND status = 'active'
       RETURNING *`,
      [req.eventId, req.user.id]
    );
    if (result.rowCount) return res.json(result.rows[0]);

    // Nu s-a modificat nimic: aflam de ce, ca sa dam eroarea potrivita.
    const existing = await pool.query(
      'SELECT organizer_id FROM event WHERE event_id = $1',
      [req.eventId]
    );
    if (!existing.rowCount) return res.status(404).json({ error: 'Eveniment inexistent' });
    if (existing.rows[0].organizer_id !== req.user.id) {
      return res.status(403).json({ error: 'Nu esti organizatorul acestui eveniment' });
    }
    res.status(409).json({ error: 'Evenimentul este deja anulat sau finalizat' });
  } catch (err) {
    serverError(res, err);
  }
});

// POST /events/:id/ticket-types - doar organizatorul evenimentului
router.post('/events/:id/ticket-types', authenticate, requireRole('organizer'), validateEventId, requireJsonBody, async (req, res) => {
  const { name, price, totalSupply } = req.body;

  if (!isText(name, 100)) {
    return res.status(400).json({ error: 'Numele este obligatoriu' });
  }
  // Pretul e in unitati mici (ex. wei), poate fi enorm: il acceptam ca string de cifre.
  const priceOk = (typeof price === 'string' && /^\d{1,78}$/.test(price)) ||
    (Number.isSafeInteger(price) && price >= 0);
  if (!priceOk) {
    return res.status(400).json({ error: 'Price trebuie sa fie un string numeric' });
  }
  if (!Number.isSafeInteger(totalSupply) || totalSupply <= 0 || totalSupply > MAX_INT) {
    return res.status(400).json({ error: 'totalSupply trebuie sa fie un intreg pozitiv' });
  }

  try {
    const eventResult = await pool.query(
      'SELECT organizer_id, status FROM event WHERE event_id = $1',
      [req.eventId]
    );
    const event = eventResult.rows[0];

    if (!event) return res.status(404).json({ error: 'Eveniment inexistent' });
    if (event.organizer_id !== req.user.id) {
      return res.status(403).json({ error: 'Nu esti organizatorul acestui eveniment' });
    }
    if (event.status !== 'active') {
      return res.status(400).json({ error: 'Evenimentul nu este activ' });
    }

    const result = await pool.query(
      `INSERT INTO ticket_type (event_id, name, price, total_supply)
       VALUES ($1, $2, $3, $4)
       RETURNING *`,
      [req.eventId, name.trim(), price, totalSupply]
    );
    res.status(201).json(result.rows[0]);
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ error: 'Exista deja o categorie cu acest nume' });
    }
    serverError(res, err);
  }
});

module.exports = router;