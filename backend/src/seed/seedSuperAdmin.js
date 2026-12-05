// Run with: npm run seed:superadmin
// Creates the Super Admin login (above every business system) from .env: SUPERADMIN_NAME, SUPERADMIN_EMAIL,
// SUPERADMIN_PASSWORD. It never changes an existing account: if the email is already used, nothing is written.
const path = require('path');
const dotenv = require('dotenv');
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const mongoose = require('mongoose');
const connectDB = require('../config/db');
const User = require('../models/User');
const { SUPER_ADMIN } = require('../constants/platform');

const seedSuperAdmin = async () => {
  const email = String(process.env.SUPERADMIN_EMAIL || '').toLowerCase().trim();
  const password = String(process.env.SUPERADMIN_PASSWORD || '');
  const name = String(process.env.SUPERADMIN_NAME || 'Super Admin').trim();
  if (!/^\S+@\S+\.\S+$/.test(email) || password.length < 8) {
    console.error('Set SUPERADMIN_EMAIL and SUPERADMIN_PASSWORD (at least 8 characters) in backend/.env, then run again.');
    process.exit(1);
  }

  await connectDB();
  const existing = await User.findOne({ email }).select('role');
  if (existing) {
    console.log(`An account with ${email} already exists (role: ${existing.role}). Nothing was changed. Use another email.`);
  } else {
    await User.create({ name, email, password, role: SUPER_ADMIN, isActive: true });
    console.log('Super Admin account created:');
    console.log(`  Email: ${email}`);
    console.log('Log in with the password from .env, then remove SUPERADMIN_PASSWORD from .env.');
  }

  await mongoose.connection.close();
  process.exit(0);
};

seedSuperAdmin().catch((err) => {
  console.error('Seeding failed:', err);
  process.exit(1);
});
