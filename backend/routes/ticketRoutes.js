const express = require('express');
const pool = require('../db');

const {
  authenticate,
  requireRole,
} = require('../middleware/authMiddleware');

const router = express.Router();

// POST /tickets/buy
// Body: { ticketTypeId }
router.post(
  '/buy',
  authenticate,
  requireRole('participant'),
  async (req, res) => {
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body) ||
        Object.keys(req.body).some((key) => key !== 'ticketTypeId')) {
      return res.status(400).json({ error: 'Date invalide' });
    }
    const { ticketTypeId } = req.body;

    if (!Number.isSafeInteger(ticketTypeId) || ticketTypeId <= 0 || ticketTypeId > 2147483647) {
      return res.status(400).json({
        error: 'ticketTypeId invalid',
      });
    }

    let client;
    let transactionStarted = false;

    try {
      client = await pool.connect();
      await client.query('BEGIN');
      transactionStarted = true;

      // Crestem stocul vandut numai daca mai exista bilete
      // si evenimentul este activ.
      const updateResult = await client.query(
        `UPDATE ticket_type AS tt
         SET sold = tt.sold + 1
         FROM event AS e
         WHERE tt.ticket_type_id = $1
           AND e.event_id = tt.event_id
           AND e.status = 'active'
           AND tt.sold < tt.total_supply
         RETURNING tt.ticket_type_id, tt.price`,
        [ticketTypeId]
      );

      if (updateResult.rows.length === 0) {
        await client.query('ROLLBACK');
        transactionStarted = false;

        return res.status(400).json({
          error: 'Bilete indisponibile sau eveniment inactiv',
        });
      }

      const ticketType = updateResult.rows[0];

      // Cream biletul pentru utilizatorul autentificat.
      const ticketResult = await client.query(
        `INSERT INTO ticket (
           ticket_type_id,
           owner_id,
           token_id,
           status,
           original_price
         )
         VALUES ($1, $2, NULL, 'valid', $3)
         RETURNING *`,
        [
          ticketType.ticket_type_id,
          req.user.id,
          ticketType.price,
        ]
      );

      await client.query('COMMIT');
      transactionStarted = false;

      res.status(201).json({
        message: 'Bilet cumparat cu succes',
        ticket: ticketResult.rows[0],
      });
    } catch (err) {
      if (transactionStarted && client) {
        try { await client.query('ROLLBACK'); } catch (_) { /* păstrăm eroarea inițială */ }
      }

      console.error('Eroare la cumpararea biletului:', err.code || 'necunoscuta');

      res.status(500).json({
        error: 'Eroare la cumpararea biletului',
      });
    } finally {
      if (client) client.release();
    }
  }
);

// GET /tickets/my
// Afiseaza biletele utilizatorului autentificat.
router.get(
  '/my',
  authenticate,
  requireRole('participant'),
  async (req, res) => {
    try {
      const result = await pool.query(
        `SELECT
           t.ticket_id,
           t.status AS ticket_status,
           t.original_price,
           tt.name AS ticket_type,
           e.event_id,
           e.title AS event_title,
           e.start_date,
           e.status AS event_status,
           v.name AS venue_name,
           v.city
         FROM ticket t
         JOIN ticket_type tt
           ON tt.ticket_type_id = t.ticket_type_id
         JOIN event e
           ON e.event_id = tt.event_id
         JOIN venue v
           ON v.venue_id = e.venue_id
         WHERE t.owner_id = $1
         ORDER BY e.start_date`,
        [req.user.id]
      );

      res.json(result.rows);
    } catch (err) {
      console.error('Eroare la afisarea biletelor:', err.code || 'necunoscuta');

      res.status(500).json({
        error: 'Eroare la afisarea biletelor',
      });
    }
  }
);

module.exports = router;
