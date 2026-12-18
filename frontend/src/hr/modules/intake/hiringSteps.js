// What to do next with one candidate, as ONE step with a few clear answers (no imports: plain rules, so the same
// answer shows on the candidate's page, after an interview and on the Offers page).
//
// hiringStep({ candidate, interviews, scorecards, offers, nextRound, today }) ->
//   { key, title, hint, options: [{ key, label, look: 'primary' | 'plain' | 'bad', ...what the answer needs }] }
// The page turns each answer into its action (a small form, or one click).

const ORDER = ['New', 'Contacted', 'Interested', 'Pre-form done', 'Round 1 (HR)', 'Round 2 (Role)', 'Final round', 'Offer'];
const NEXT_STAGE = { 'Round 1 (HR)': 'Round 2 (Role)', 'Round 2 (Role)': 'Final round', 'Trial or task': 'Final round', 'Final round': 'Offer' };
const OPEN_INTERVIEW = ['Scheduled', 'Rescheduled'];
const OPEN_OFFER = ['Draft', 'Sent', 'Negotiating'];
const roundAt = (round) => ORDER.indexOf(round === 'Trial or task' ? 'Round 2 (Role)' : round);
const opt = (key, label, look = 'plain', extra = {}) => ({ key, label, look, ...extra });
const dayText = (day) => {
  const [y, m, d] = String(day || '').split('-').map(Number);
  return y && m && d ? `${d} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][m - 1]} ${y}` : '';
};
const whenText = (iv) => [dayText(iv.date), iv.time].filter(Boolean).join(' at ');

export function hiringStep({ candidate: c, interviews = [], scorecards = [], offers = [], nextRound = '', today = '' }) {
  const stage = c.stage;
  const reject = (round = '') => opt('reject', 'We rejected the candidate', 'bad', { round });
  const drop = (label = 'Candidate backed out') => opt('drop', label, 'bad');

  if (stage === 'Joined (TRP)') {
    return { key: 'joined', title: 'Joined: now an employee', hint: 'Hiring is complete. Onboarding and the TRP continue on the employee.', options: c.employeePersonId ? [opt('employee', 'Open the employee profile', 'primary')] : [] };
  }
  if (stage === 'Rejected' || stage === 'Dropped') {
    const why = c.closedReason ? `: ${c.closedReason}${c.closedRound ? ` (${c.closedRound})` : ''}` : '';
    return {
      key: 'closed', title: `${stage === 'Rejected' ? 'Rejected by us' : 'Candidate backed out'}${why}`, hint: 'Nothing more to do. Bring them back only if they are being considered again.',
      options: [opt('reconsider', 'Bring back into hiring'), ...(stage === 'Rejected' ? [opt('regret', 'Regret letter')] : [])],
    };
  }
  if (stage === 'Hold') {
    return {
      key: 'hold', title: `On hold${c.closedReason ? `: ${c.closedReason}` : ''}`, hint: 'Decide when you are ready: take them forward again, or close.',
      options: [opt('resume', `Take forward again${c.holdFrom ? ` (back to ${c.holdFrom})` : ''}`, 'primary'), reject(c.closedRound || ''), drop()],
    };
  }

  // ---- the offer ----
  const offer = offers[0] || null;
  const offerOpen = offer && (OPEN_OFFER.includes(offer.status) || (offer.status === 'Accepted' && !offer.employeeId));
  if (stage === 'Offer' || offerOpen) {
    if (!offerOpen) {
      return {
        key: 'offer-make', title: 'Selected. Make the offer', hint: offer ? `The earlier offer was ${offer.status.toLowerCase()}. Make a new one, or close.` : 'Write the role, the monthly CTC and the joining date. Then mark it sent.',
        options: [opt('offer-make', 'Make the offer', 'primary'), reject('Offer'), drop()],
      };
    }
    const base = { offer };
    if (offer.status === 'Draft') {
      return { ...base, key: 'offer-draft', title: 'The offer is written. Send it to the candidate', hint: 'Send the offer letter, then press "Offer sent".', options: [opt('offer-sent', 'Offer sent to the candidate', 'primary'), opt('offer-edit', 'Change the offer'), opt('offer-withdrawn', 'Cancel this offer', 'bad')] };
    }
    if (offer.status === 'Sent' || offer.status === 'Negotiating') {
      const talking = offer.status === 'Negotiating';
      return {
        ...base, key: 'offer-answer',
        title: talking ? 'The candidate asked for changes. What is the final answer?' : `Offer sent${offer.offerDate ? ` on ${dayText(offer.offerDate)}` : ''}. What did the candidate say?`,
        hint: talking ? 'Change the offer if you agree to something, then record the answer.' : 'Record the answer here when the candidate replies.',
        options: [
          opt('offer-accepted', 'Candidate accepted', 'primary'),
          ...(talking ? [] : [opt('offer-negotiating', 'Asked for changes')]),
          opt('offer-edit', 'Change the offer'),
          opt('offer-declined', 'Candidate declined', 'bad'),
          opt('offer-withdrawn', 'We withdrew the offer', 'bad'),
        ],
      };
    }
    return {
      ...base, key: 'offer-accepted', title: `Offer accepted. Joining${offer.joiningDate ? ` on ${dayText(offer.joiningDate)}` : ' date not set'}`,
      hint: 'On the joining day, create the employee: probation and the TRP start from there.',
      options: [opt('hire', 'Joined: create employee and start TRP', 'primary'), opt('offer-edit', 'Change the joining date'), opt('no-join', 'Did not join', 'bad')],
    };
  }

  // ---- interviews ----
  const planned = interviews.filter((iv) => OPEN_INTERVIEW.includes(iv.status) && !iv.scorecardId).sort((a, b) => `${a.date}${a.time}`.localeCompare(`${b.date}${b.time}`))[0];
  if (planned) {
    const late = Boolean(today && planned.date && planned.date < today);
    return {
      key: 'interview-planned', interview: planned,
      title: late ? `${planned.round} was planned for ${whenText(planned)} and is not marked` : `${planned.round} is planned for ${whenText(planned)}`,
      hint: late ? 'Conduct it now, or say what happened.' : 'When the candidate comes, also before that day, conduct it from here: it is saved in this same interview with the real date.',
      options: [opt('conduct', 'Conduct the interview now', 'primary', { id: planned.id }), opt('reschedule', 'Change the date or time', 'plain', { id: planned.id }), opt('noshow', 'Did not turn up', 'bad', { id: planned.id }), drop()],
    };
  }
  const last = [...scorecards].sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')))[0];
  if (last && ORDER.indexOf(stage) <= roundAt(last.round)) {
    const next = NEXT_STAGE[last.round] || 'Offer';
    const suggests = last.decision?.key || '';
    const look = (key) => (suggests === key ? 'primary' : 'plain');
    return {
      key: 'interview-decide', scorecard: last,
      title: `${last.round} is done${last.pct === null || last.pct === undefined ? '' : `: ${Math.round(last.pct)}%`}. What is the decision?`,
      hint: last.decision?.label ? `The score suggests: ${last.decision.label}${last.decision.reason ? ` (${last.decision.reason})` : ''}. You decide.` : 'Choose what happens with this candidate.',
      options: [
        ...(next === 'Offer'
          ? [opt('select-offer', 'Selected: make the offer', look('advance'))]
          : [opt('select-next', `Selected: go to ${next}`, look('advance'), { to: next }), opt('select-offer', 'Selected: make the offer now')]),
        opt('hold', 'Not decided yet (hold)', look('hold')),
        opt('schedule', `Take ${last.round} again`, 'plain', { round: last.round }),
        opt('reject', 'We rejected the candidate', suggests === 'reject' ? 'bad-primary' : 'bad', { round: last.round, reason: 'Did not clear the interview' }),
        drop(),
      ],
    };
  }
  if (ORDER.indexOf(stage) < ORDER.indexOf('Pre-form done') && !(c.preForm || []).length) {
    return {
      key: 'screen', title: 'Call the candidate and fill the pre-interview form', hint: 'Then schedule Round 1 (HR).',
      options: [opt('call', 'Log a call', 'primary'), opt('preform', 'Fill the pre-interview form'), opt('schedule', 'Schedule Round 1 (HR)'), drop('Not interested or not reachable')],
    };
  }
  const round = nextRound || (ORDER.indexOf(stage) >= ORDER.indexOf('Round 1 (HR)') ? stage : 'Round 1 (HR)');
  return {
    key: 'interview-schedule', title: `Schedule ${round}`, hint: last ? `${last.round} is cleared. Fix the day for ${round}, or start it now if the candidate is here.` : 'Fix the day, or start it now if the candidate is here.',
    options: [opt('schedule', 'Schedule the interview', 'primary', { round }), opt('start', 'Candidate is here: start now', 'plain', { round }), drop()],
  };
}

export const HIRING_ORDER = ORDER;
