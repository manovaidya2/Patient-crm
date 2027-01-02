// FCF-04 (Panchakarma Home Care, day 4) for every phase (user, 2026-12-17). It used to be left out when the
// formulation sheet had no nasya / oil / abhyang line; that rule is gone (careService.foundationSkips), and the phases
// scheduled before get their FCF-04 here - run once by hand (scripts/addMissingFcf04.js), never at startup.
// - The foundation week still ahead (FCF-04's day in the full week is today or later): FCF-04 gets that day, and the
//   later foundation sessions still open, with no call time and never rescheduled, go back to their own day of the
//   full week (they had moved up one day to fill the gap).
// - The week already gone: FCF-04 is due today (the next working day when today is a Wednesday); nothing else moves.
// A phase that has FCF-04 in any state (also closed as not applicable by the PCC) is left as it is.
const C = require('./careSchedule');

const CODE = 'FCF-04';

// Pure: what one phase needs. `part`: its first supply (offsetDays 0); `sessions`: its Care Schedule sessions.
// -> null (nothing to do) | { item, ahead, moves: [{ session, to }] }
const planFcf04 = ({ part, sessions, today }) => {
  if (!part || Number(part.offsetDays || 0) !== 0 || sessions.some((s) => s.code === CODE)) return null;
  if (!sessions.some((s) => s.kind === 'foundation')) return null;
  const doctorDay = sessions.some(C.isDoctorDay);
  const week = C.itemsForPart({ startDate: part.startDate, offsetDays: 0, days: Number(part.days || 0), doctorDay });
  const item = week.find((i) => i.code === CODE);
  if (!item) return null;
  const ahead = item.targetDate >= today;
  const dayOf = new Map(week.map((i) => [i.code, i.targetDate]));
  const moves = !ahead ? [] : sessions
    .filter((s) => s.kind === 'foundation' && Number(s.seq) > 4 && C.isOpen(s) && !s.callAt && !(s.reschedules || []).length)
    .map((s) => ({ session: s, to: dayOf.get(s.code) }))
    .filter((m) => m.to && m.to > m.session.targetDate);
  return { item: { ...item, targetDate: ahead ? item.targetDate : C.workingDay(today) }, ahead, moves };
};

// Every phase of an active patient that has foundation sessions and no FCF-04. `apply`: false only reports.
// `aheadOnly`: only the phases whose foundation week is still ahead (the real DB, user 2026-12-17: the phases whose week
// has gone are left as they are, so the PCCs do not get them all at once today).
const addMissingFcf04 = async ({ apply = false, aheadOnly = false, now = new Date(), byName = 'System (FCF-04 for every phase)' } = {}) => {
  const CareSession = require('../models/CareSession');
  const Patient = require('../models/Patient');
  const today = C.dayOf(now);
  const foundation = await CareSession.find({ kind: 'foundation' }).select('patient phase').lean();
  const keys = [...new Map(foundation.map((s) => [`${s.patient}:${s.phase}`, { patient: s.patient, phase: s.phase }])).values()];
  const patients = new Map((await Patient.find({ _id: { $in: [...new Set(keys.map((k) => String(k.patient)))] } }).select('patientName patientCode isActive stages.number stages.carePlan').lean()).map((p) => [String(p._id), p]));
  const out = { phases: [], added: 0, moved: 0, skippedInactive: 0, skippedGone: 0 };
  for (const { patient, phase } of keys) {
    const p = patients.get(String(patient));
    if (!p) continue;
    // eslint-disable-next-line no-await-in-loop
    const sessions = await CareSession.find({ patient, phase });
    const part = ((p.stages || []).find((s) => s.number === phase)?.carePlan?.parts || []).find((x) => Number(x.offsetDays || 0) === 0);
    const plan = planFcf04({ part, sessions, today });
    if (!plan) continue;
    if (p.isActive === false) { out.skippedInactive += 1; continue; }
    if (aheadOnly && !plan.ahead) { out.skippedGone += 1; continue; }
    const owner = sessions.find((s) => s.kind === 'foundation' && s.owner) || sessions.find((s) => s.owner) || {};
    out.phases.push({ patientName: p.patientName, patientCode: p.patientCode || '', phase, date: plan.item.targetDate, ahead: plan.ahead, owner: owner.ownerName || '', moves: plan.moves.map((m) => `${m.session.code} ${m.session.targetDate} -> ${m.to}`) });
    out.added += 1;
    out.moved += plan.moves.length;
    if (!apply) continue;
    // eslint-disable-next-line no-await-in-loop
    await CareSession.create({
      patient, patientName: p.patientName, patientCode: p.patientCode || '', phase,
      kind: 'foundation', seq: plan.item.seq, code: CODE, title: plan.item.title, day: plan.item.day, supplyKey: part.requestId, targetDate: plan.item.targetDate,
      owner: owner.owner || null, ownerName: owner.ownerName || '', assignee: owner.owner || null, assigneeName: owner.ownerName || '',
      log: [{ at: now, byName, text: plan.ahead
        ? `Added: FCF-04 is now part of every phase (no longer left out without nasya / oil) - ${plan.item.targetDate}, day 4 from the medicine start date ${part.startDate}`
        : `Added: FCF-04 is now part of every phase (no longer left out without nasya / oil) - due ${plan.item.targetDate}; its day 4 (from ${part.startDate}) has passed` }],
    });
    for (const m of plan.moves) {
      m.session.log.push({ at: now, byName, text: `Moved ${m.session.targetDate} -> ${m.to}: FCF-04 was added back to the foundation week` });
      m.session.targetDate = m.to;
      // eslint-disable-next-line no-await-in-loop
      await m.session.save();
    }
  }
  return out;
};

module.exports = { planFcf04, addMissingFcf04 };
