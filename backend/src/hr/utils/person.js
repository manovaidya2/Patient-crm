// One person as HR shows them: the login (from the system they work in) joined with HR's own record.
const { describeRole, connectorOf } = require('../connectors');
const { FAMILY_OF_ROLE, DOCUMENTS, roleFamilyOf } = require('../constants');
const { addDays, daysBetween } = require('./dates');

const id = (value) => (value ? String(value._id || value) : '');

// What a full profile has. `value` reads the joined person.
const PROFILE_CHECKS = [
  { key: 'department', label: 'Department', value: (p) => p.department },
  { key: 'designation', label: 'Designation', value: (p) => p.designation },
  { key: 'phone', label: 'Phone', value: (p) => p.phone },
  { key: 'joiningDate', label: 'Joining date', value: (p) => p.joiningDate },
  { key: 'dob', label: 'Date of birth', value: (p) => p.dob },
  { key: 'address', label: 'Address', value: (p) => p.address },
  { key: 'emergency', label: 'Emergency contact', value: (p) => p.emergency.name && p.emergency.phone },
];
const completeness = (person) => {
  const missing = PROFILE_CHECKS.filter((check) => !check.value(person)).map((check) => check.label);
  return { percent: Math.round(((PROFILE_CHECKS.length - missing.length) / PROFILE_CHECKS.length) * 100), missing };
};

// `user`: the login (or null for staff without one). `profile`: HR's record (or null when HR has saved nothing yet).
const buildPerson = ({ user = null, profile = null, settings }) => {
  const fromRole = user ? describeRole(user.role) : null;
  const system = fromRole?.system || profile?.system || 'operation';
  const connector = connectorOf(system);
  const loginActive = user ? user.isActive !== false : null;
  const person = {
    // A login is addressed by its own id (so the link works before HR has a record); others by the HR record's id.
    id: user ? id(user) : id(profile),
    userId: id(user),
    profileId: id(profile),
    hasLogin: Boolean(user),
    hasProfile: Boolean(profile),
    code: profile?.code || '',
    name: user ? user.name : profile?.name || '',
    email: user ? user.email : profile?.email || '',
    phone: profile?.phone || user?.phone || '',
    system,
    systemName: fromRole?.systemName || connector?.name || system,
    managedAt: fromRole?.managedAt || '',
    role: user?.role || '',
    roleLabel: fromRole?.designation || '',
    roleDepartment: fromRole?.department || '',
    // What HR itself has typed (empty = the role's / the login's value is used).
    own: { department: profile?.department || '', designation: profile?.designation || '', phone: profile?.phone || '' },
    loginPhone: user?.phone || '',
    // The login this record was made for is gone (removed from its system); the HR record stays.
    loginRemoved: Boolean(!user && profile?.user),
    department: profile?.department || fromRole?.department || '',
    designation: profile?.designation || fromRole?.designation || '',
    employmentType: profile?.employmentType || 'full_time',
    // Until HR sets a status, a working login is Active and a login turned off is Exited.
    status: profile?.status || (loginActive === false ? 'exited' : 'active'),
    statusFromLogin: !profile,
    loginActive,
    loginOffAt: user?.deactivatedAt || null,
    joiningDate: profile?.joiningDate || '',
    confirmationDate: profile?.confirmationDate || '',
    exitDate: profile?.exitDate || '',
    weeklyOff: Number.isInteger(profile?.weeklyOff) ? profile.weeklyOff : settings.weeklyOff,
    ownWeeklyOff: Number.isInteger(profile?.weeklyOff),
    shiftStart: profile?.shiftStart || settings.shiftStart,
    shiftEnd: profile?.shiftEnd || settings.shiftEnd,
    ownShift: Boolean(profile?.shiftStart || profile?.shiftEnd),
    dob: profile?.dob || '',
    gender: profile?.gender || '',
    bloodGroup: profile?.bloodGroup || '',
    address: profile?.address || '',
    emergency: { name: profile?.emergency?.name || '', relation: profile?.emergency?.relation || '', phone: profile?.emergency?.phone || '' },
    notes: profile?.notes || '',
    roleFamily: profile?.roleFamily || FAMILY_OF_ROLE[user?.role] || 'other',
    reportsTo: profile?.reportsTo ? String(profile.reportsTo) : '',
    pay: { ctc: profile?.pay?.ctc || 0, basic: profile?.pay?.basic || 0, hra: profile?.pay?.hra || 0, allowance: profile?.pay?.allowance || 0, monthDays: profile?.pay?.monthDays || 0 },
    bank: { accountName: profile?.bank?.accountName || '', accountNumber: profile?.bank?.accountNumber || '', ifsc: profile?.bank?.ifsc || '', bankName: profile?.bank?.bankName || '', pan: profile?.bank?.pan || '' },
    // Every joining document, in the standard order, with what HR has recorded for it.
    documents: [...DOCUMENTS, ...(profile?.documents || []).map((d) => d.name).filter((name) => !DOCUMENTS.includes(name))].map((name) => {
      const saved = (profile?.documents || []).find((d) => d.name === name);
      return { name, status: saved?.status || 'pending', hasFile: Boolean(saved?.file), fileName: saved?.fileName || '', at: saved?.at || null, byName: saved?.byName || '' };
    }),
    candidateId: profile?.candidate ? String(profile.candidate) : '',
    exitReason: profile?.exitReason || '',
    doNotRehire: Boolean(profile?.doNotRehire),
    doNotRehireReason: profile?.doNotRehireReason || '',
    pastSpells: (profile?.pastSpells || []).map(({ joiningDate, exitDate, exitReason, code }) => ({ joiningDate, exitDate, exitReason, code })),
    excluded: Boolean(profile?.excluded),
    excludedReason: profile?.excludedReason || '',
    loginSince: user?.createdAt || null,
    updatedAt: profile?.updatedAt || null,
    updatedByName: profile?.updatedByName || '',
  };
  // Still marked as working in HR while the login is off: HR should look at it.
  person.loginOffButWorking = loginActive === false && person.status !== 'exited';
  // When the probation ends (joining date + the office's probation days).
  person.probationEnds = person.status === 'probation' && person.joiningDate && !person.confirmationDate ? addDays(person.joiningDate, settings.probationDays) : '';
  person.roleFamilyName = roleFamilyOf(person.roleFamily).name;
  person.documentsPending = person.documents.filter((d) => d.status === 'pending').length;
  person.completeness = completeness(person);
  return person;
};

// People counted as staff today: not set aside, not exited.
const isWorking = (person) => !person.excluded && person.status !== 'exited';

// The numbers on the HR Dashboard, from the joined people.
const overviewOf = (people, { settings, today, systems }) => {
  const working = people.filter(isWorking);
  const countBy = (list, key) => {
    const counts = new Map();
    list.forEach((person) => counts.set(person[key] || 'Not set', (counts.get(person[key] || 'Not set') || 0) + 1));
    return [...counts.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  };
  const brief = (person) => ({ id: person.id, name: person.name, code: person.code, department: person.department, designation: person.designation });
  const within = (dayString, days) => { const gap = daysBetween(today, dayString); return gap >= 0 && gap <= days; };
  return {
    today,
    headcount: working.length,
    onProbation: working.filter((p) => p.status === 'probation').length,
    onNotice: working.filter((p) => p.status === 'notice').length,
    onLeave: working.filter((p) => p.status === 'on_leave').length,
    exited: people.filter((p) => !p.excluded && p.status === 'exited').length,
    withoutLogin: working.filter((p) => !p.hasLogin).length,
    joinedLast30: working.filter((p) => p.joiningDate && daysBetween(p.joiningDate, today) >= 0 && daysBetween(p.joiningDate, today) <= 30).map(brief),
    bySystem: systems.map((system) => ({ ...system, count: working.filter((p) => p.system === system.key).length })),
    byDepartment: countBy(working, 'department'),
    // Profiles HR still has to fill, the emptiest first.
    incomplete: working.filter((p) => p.completeness.percent < 100)
      .sort((a, b) => a.completeness.percent - b.completeness.percent || a.name.localeCompare(b.name))
      .map((p) => ({ ...brief(p), percent: p.completeness.percent, missing: p.completeness.missing, started: p.hasProfile })),
    loginOffButWorking: people.filter((p) => !p.excluded && p.loginOffButWorking).map(brief),
    probationEnding: working.filter((p) => p.probationEnds && daysBetween(today, p.probationEnds) <= 30)
      .sort((a, b) => a.probationEnds.localeCompare(b.probationEnds))
      .map((p) => ({ ...brief(p), date: p.probationEnds, daysLeft: daysBetween(today, p.probationEnds) })),
    upcomingHolidays: settings.holidays.filter((holiday) => within(holiday.date, 60)).slice(0, 6),
  };
};

module.exports = { PROFILE_CHECKS, completeness, buildPerson, isWorking, overviewOf };
