#!/usr/bin/env node
import crypto from 'crypto';

// Secure one-time Super Admin SQL bootstrap generator for Cloudflare D1
// Usage:
//   ADMIN_NAME="Your Name" ADMIN_EMAIL="admin@domain.my" ADMIN_PASSWORD="StrongPassword123!" node scripts/setup/bootstrap-admin.mjs

const name = (process.env.ADMIN_NAME || '').trim();
const email = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
const password = process.env.ADMIN_PASSWORD || '';

if (!name || !email || password.length < 10) {
  console.error('Error: Provide ADMIN_NAME, ADMIN_EMAIL, and ADMIN_PASSWORD (min 10 chars).');
  process.exit(1);
}

const salt = crypto.randomBytes(16).toString('hex');
const derived = crypto.scryptSync(password, salt, 64).toString('hex');
const hash = `scrypt:${salt}:${derived}`;

const sqlEscape = (s) => s.replace(/'/g, "''");
console.log(
  `INSERT INTO administrators (name, email, password_hash, role, is_active)\n` +
    `SELECT '${sqlEscape(name)}', '${sqlEscape(email)}', '${hash}', 'super_admin', 1\n` +
    `WHERE NOT EXISTS (SELECT 1 FROM administrators);`
);
