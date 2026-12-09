const jwt = require('jsonwebtoken');
const pool = require('../db');

function authenticate(req, res, next) {
  const header = req.headers.authorization || '';
  const [scheme, token, extra] = header.trim().split(/\s+/);

  if (scheme !== 'Bearer' || !token || extra) {
    return res.status(401).json({ error: 'Token lipsa' });
  }

  try {
    req.user = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] });
    next();
  } catch (err) {
    return res.status(401).json({ error: 'Token invalid sau expirat' });
  }
}

// Permite accesul doar rolurilor date, ex: requireRole('organizer')
function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Acces interzis' });
    }
    next();
  };
}

function requireEventStaff(req, res, next) {
  if (!/^\d+$/.test(String(req.params.id || ''))) {
    return res.status(400).json({ error: 'ID invalid' });
  }

  pool.query(
    `SELECT 1
     FROM event_staff
     WHERE event_id = $1 AND user_id = $2`,
    [req.params.id, req.user.id]
  ).then((result) => {
    if (result.rowCount === 0) {
      return res.status(403).json({ error: 'Nu ai acces la acest eveniment' });
    }
    return next();
  }).catch(() => res.status(500).json({ error: 'Eroare de server' }));
}

module.exports = { authenticate, requireRole, requireEventStaff };
