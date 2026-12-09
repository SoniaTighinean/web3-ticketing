require('dotenv').config();
const express = require('express');
const cors = require('cors');
const pool = require('./db');

const app = express();
app.use(cors());
app.use(express.json());

app.use('/auth', require('./routes/authRoutes'));
app.use(require('./routes/eventRoutes'));

app.use('/tickets', require('./routes/ticketRoutes'));


app.get('/health', async (req, res) => {
  try {
    const result = await pool.query('SELECT COUNT(*) FROM users');

    res.json({
      status: 'ok',
      users: result.rows[0].count,
    });
  } catch (err) {
    console.error('Eroare health check:', err.code || 'necunoscuta');
    res.status(500).json({ error: 'Baza de date nu este disponibilă' });
  }
});

const PORT = process.env.PORT || 3000;

app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'JSON invalid' });
  }
  console.error('Eroare HTTP:', err.code || 'necunoscuta');
  return res.status(500).json({ error: 'Eroare de server' });
});

app.listen(PORT, () => {
  console.log(`Server pornit pe portul ${PORT}`);
});
