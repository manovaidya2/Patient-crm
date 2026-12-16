// Routine items the Admin / Manager can add with one click (Setup). They are only suggestions for work that happens
// outside the CRM; nothing is added by itself, and each can be renamed or switched off.
const { ROLES } = require('../constants/roles');

const tick = (label, hint = '') => ({ label, hint, kind: 'tick' });
const count = (label, hint = '') => ({ label, hint, kind: 'count' });

module.exports = {
  [ROLES.SALES_TEAM]: [
    count('Leads called today (outside the CRM)', 'Calls made from your phone that are not on an appointment'),
    count('WhatsApp follow-ups sent'),
    tick('Tomorrow\'s appointments checked'),
  ],
  [ROLES.RECEPTIONIST]: [
    count('Physical OPD files prepared'),
    count('Consent forms signed on paper'),
    count('Patients guided to the next room'),
    tick('Reception desk and waiting area checked'),
  ],
  [ROLES.POST_COUNSELOR]: [
    count('Signed PO papers handed to In Transit'),
    count('Pending patients called back'),
    tick('Counselling room and papers ready'),
  ],
  [ROLES.IN_TRANSIT]: [
    tick('Bank statement checked for today\'s payments'),
    count('PO papers collected from Post Counselling'),
    count('Courier pickups arranged by phone'),
  ],
  [ROLES.MEDICINE_DEPARTMENT]: [
    count('Treatment papers printed'),
    tick('Work area cleaned and labelled'),
    tick('Stock shelves checked'),
  ],
  [ROLES.ASSISTANT_DOCTOR]: [
    count('Parent WhatsApp queries answered'),
    tick('Patient files updated after calls'),
  ],
};
