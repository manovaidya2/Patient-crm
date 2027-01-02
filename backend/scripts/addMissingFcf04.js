// Adds FCF-04 (Panchakarma Home Care) to the phases scheduled before it was made for every phase (user, 2026-12-17).
// See src/utils/careFcf04.js for what it does.
//   node scripts/addMissingFcf04.js           -> report only, nothing is written
//   node scripts/addMissingFcf04.js --apply   -> writes
//   --ahead-only                              -> only the phases whose foundation week is still ahead
// It uses MONGO_URI from backend/.env: check the database it prints before running with --apply.
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const mongoose = require('mongoose');
const { addMissingFcf04 } = require('../src/utils/careFcf04');

(async () => {
  const apply = process.argv.includes('--apply');
  const aheadOnly = process.argv.includes('--ahead-only');
  await mongoose.connect(process.env.MONGO_URI);
  console.log(`Database: ${mongoose.connection.host} / ${mongoose.connection.name}${apply ? ' (WRITING)' : ' (report only)'}`);
  const out = await addMissingFcf04({ apply, aheadOnly });
  for (const p of out.phases) {
    console.log(`${p.patientCode} ${p.patientName} - Phase ${p.phase} - FCF-04 on ${p.date} (${p.ahead ? 'week still ahead' : 'week gone: due today'})${p.owner ? ` - PCC ${p.owner}` : ''}${p.moves.length ? ` - moves: ${p.moves.join(', ')}` : ''}`);
  }
  console.log(`${apply ? 'Added' : 'Would add'} FCF-04 to ${out.added} phase(s) (${out.phases.filter((p) => p.ahead).length} with the week still ahead), ${out.moved} later session(s) moved back to their day; ${out.skippedInactive} phase(s) of inactive patients left out${aheadOnly ? `, ${out.skippedGone} phase(s) whose week has gone left out` : ''}.`);
  await mongoose.disconnect();
})().catch(async (error) => { console.error(error.message); await mongoose.disconnect().catch(() => {}); process.exit(1); });
