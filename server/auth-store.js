const { Pool } = require('pg');

const pool = process.env.DATABASE_URL
  ? new Pool({
    connectionString: process.env.DATABASE_URL,
    max: 5,
    connectionTimeoutMillis: 10000,
    ssl: {
  rejectUnauthorized: false
},
  })
  : null;

async function initializeAuthStore() {
  if (!pool) {
    if (process.env.NODE_ENV === 'production' || process.env.RENDER === 'true') {
      throw new Error('DATABASE_URL must point to a persistent PostgreSQL database in production.');
    }
    return;
  }

  await pool.query(`
    CREATE TABLE IF NOT EXISTS furniturehub_auth_users (
      id BIGSERIAL PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      phone TEXT NOT NULL DEFAULT '',
      password_hash TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `);
}

async function findAuthUser(email) {
  const result = await pool.query(`
    SELECT email, name, phone, password_hash AS "passwordHash"
    FROM furniturehub_auth_users
    WHERE email = $1
  `, [email]);
  return result.rows[0] || null;
}

async function createAuthUser({ email, name, phone, passwordHash }) {
  const result = await pool.query(`
    INSERT INTO furniturehub_auth_users (email, name, phone, password_hash)
    VALUES ($1, $2, $3, $4)
    RETURNING email, name, phone, password_hash AS "passwordHash"
  `, [email, name, phone, passwordHash]);
  return result.rows[0];
}

async function updateAuthPassword(email, passwordHash) {
  await pool.query(`
    UPDATE furniturehub_auth_users
    SET password_hash = $1
    WHERE email = $2
  `, [passwordHash, email]);
}

module.exports = {
  authStoreEnabled: Boolean(pool),
  createAuthUser,
  findAuthUser,
  initializeAuthStore,
  updateAuthPassword,
};
