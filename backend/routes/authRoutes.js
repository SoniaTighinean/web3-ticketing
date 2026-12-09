const express = require('express');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');

const pool = require('../db');
const { authenticate } = require('../middleware/authMiddleware');

const router = express.Router();

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// POST /auth/register
router.post('/register', async (req, res) => {
  if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
    return res.status(400).json({ error: 'Date invalide' });
  }
  const { email, password, role, organizerName } = req.body;

  if (typeof email !== 'string' || email.length > 255 || !EMAIL_RE.test(email.trim())) {
    return res.status(400).json({ error: 'Email invalid' });
  }

  if (typeof password !== 'string' || password.length < 8 || Buffer.byteLength(password, 'utf8') > 72) {
    return res.status(400).json({
      error: 'Parola trebuie sa aiba minim 8 caractere',
    });
  }

  if (!['participant', 'organizer'].includes(role)) {
    return res.status(400).json({ error: 'Rol invalid' });
  }

  if (role === 'organizer' && (typeof organizerName !== 'string' || !organizerName.trim() || organizerName.trim().length > 150)) {
    return res.status(400).json({
      error: 'Numele organizatorului este obligatoriu',
    });
  }

  let client;
  let transactionStarted = false;

  try {
    client = await pool.connect();
    const passwordHash = await bcrypt.hash(password, 10);

    await client.query('BEGIN');
    transactionStarted = true;

    const result = await client.query(
      `INSERT INTO users (email, password_hash, role)
       VALUES ($1, $2, $3)
       RETURNING user_id, email, role, created_at`,
      [email.trim().toLowerCase(), passwordHash, role]
    );

    const user = result.rows[0];

    if (role === 'organizer') {
      await client.query(
        `INSERT INTO organizer (user_id, name)
         VALUES ($1, $2)`,
        [user.user_id, organizerName.trim()]
      );
    }

    await client.query('COMMIT');
    transactionStarted = false;

    res.status(201).json({
      message: 'Cont creat cu succes',
      user,
    });
  } catch (err) {
    if (transactionStarted && client) {
      try { await client.query('ROLLBACK'); } catch (_) { /* păstrăm eroarea inițială */ }
    }

    if (err.code === '23505') {
      return res.status(409).json({
        error: 'Email deja folosit',
      });
    }

    console.error('Eroare la înregistrare:', err.code || 'necunoscuta');

    res.status(500).json({ error: 'Eroare de server' });
  } finally {
    if (client) client.release();
  }
});

// POST /auth/login
router.post('/login', async (req, res) => {
  if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
    return res.status(400).json({ error: 'Date invalide' });
  }
  const { email, password } = req.body;

  if (typeof email !== 'string' || email.length > 255 || !EMAIL_RE.test(email.trim()) ||
      typeof password !== 'string' || password.length === 0 || Buffer.byteLength(password, 'utf8') > 72) {
    return res.status(400).json({
      error: 'Email si parola sunt obligatorii',
    });
  }

  try {
    const result = await pool.query(
      `SELECT user_id, email, password_hash, role, wallet_address
       FROM users
       WHERE email = $1`,
      [email.trim().toLowerCase()]
    );

    const user = result.rows[0];

    const passwordIsValid =
      user && await bcrypt.compare(password, user.password_hash);

    if (!passwordIsValid) {
      return res.status(401).json({
        error: 'Email sau parola incorecta',
      });
    }

    const token = jwt.sign(
      {
        id: user.user_id,
        role: user.role,
      },
      process.env.JWT_SECRET,
      { expiresIn: '2h', algorithm: 'HS256' }
    );

    res.json({
      message: 'Autentificare reusita',
      token,
      user: {
        id: user.user_id,
        email: user.email,
        role: user.role,
        walletAddress: user.wallet_address,
      },
    });
  } catch (err) {
    console.error('Eroare la autentificare:', err.code || 'necunoscuta');
    res.status(500).json({ error: 'Eroare de server' });
  }
});

// GET /auth/me
router.get('/me', authenticate, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT user_id, email, role, wallet_address, created_at
       FROM users
       WHERE user_id = $1`,
      [req.user.id]
    );

    if (!result.rows[0]) {
      return res.status(404).json({
        error: 'Utilizator inexistent',
      });
    }

    res.json(result.rows[0]);
  } catch (err) {
    console.error('Eroare la citirea profilului:', err.code || 'necunoscuta');
    res.status(500).json({ error: 'Eroare de server' });
  }
});

module.exports = router;
