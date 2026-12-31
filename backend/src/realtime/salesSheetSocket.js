const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { ROLES, ALL_ROLES } = require('../constants/roles');
const { tokenStillValid } = require('../utils/sessionGuard');
const { actAsOperationAdmin } = require('../constants/platform');
const { HR_ROLE_LIST } = require('../hr/constants');
const { salesClosedFor } = require('../sales/middleware/salesAccess');
const { RECORDS_ROOM } = require('./recordSignal');

const allowedRoles = [ROLES.ADMIN, ROLES.MANAGER, ROLES.SALES_TEAM, ROLES.RECEPTIONIST];
const dateRoom = (date) => `sales-sheet:date:${date}`;
// Post Counseling Patients: a counselor hears about their own patients, the others about everyone's.
const postCounselingUserRoom = (userId) => `post-counseling:user:${userId}`;
const POST_COUNSELING_ALL_ROOM = 'post-counseling:all';
const postCounselingViewers = [ROLES.ADMIN, ROLES.DOCTOR, ROLES.MANAGER];
// Medicine fulfilment: everyone who works on or follows a job hears when one changes (e.g. the doctor's sheet edit).
const MEDICINE_JOBS_ROOM = 'medicine-jobs';
// The PCC too: the treatment-paper PCC works fulfilment step 9.
const medicineJobViewers = [ROLES.ADMIN, ROLES.MANAGER, ROLES.DOCTOR, ROLES.MEDICINE_DEPARTMENT, ROLES.IN_TRANSIT, ROLES.ASSISTANT_DOCTOR];
// In Transit changed a case (call, schedule, dispatch, receipt, PCC): the Self Pickup / Porter / Courier Schedule pages reload.
const emitTransitChanged = (app, patientId, phase) => app?.get?.('io')?.to(MEDICINE_JOBS_ROOM).emit('transit:changed', { patientId: String(patientId), phase });
const emitMedicineJobChanged = (app, jobId) => app?.get?.('io')?.to(MEDICINE_JOBS_ROOM).emit('medicine-job:changed', { id: String(jobId) });

const registerSalesSheetSocket = (io) => {
  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth?.token;
      if (!token) return next(new Error('Authentication required'));
      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      // The Super Admin gets the Admin's live updates (they work as the Operation Admin).
      const user = actAsOperationAdmin(await User.findById(decoded.id).select('role isActive passwordChangedAt'));
      if (!user?.isActive || !(ALL_ROLES.includes(user.role) || HR_ROLE_LIST.includes(user.role))) return next(new Error('Access denied'));
      if (!tokenStillValid(user, decoded)) return next(new Error('Password changed'));
      // The Sales system switched off by the Super Admin: no live updates for the Sales team either.
      if (await salesClosedFor(user, '')) return next(new Error('The Sales system is switched off'));
      socket.user = user;
      // Kept so a password change can close this user's other live connections.
      socket.userId = String(user._id);
      socket.authToken = token;
      next();
    } catch {
      next(new Error('Authentication failed'));
    }
  });

  io.on('connection', (socket) => {
    socket.join(`enquiry:user:${socket.user._id}`);
    if (socket.user.role === ROLES.ADMIN) socket.join('enquiry:admins'); // also gets every Team Chat update
    if (socket.user.role === ROLES.MANAGER) socket.join('enquiry:managers');
    // Patient queries: a new one, an answer, a PCC ringing the doctor's alarm.
    if (socket.user.role === ROLES.DOCTOR) socket.join('advice:doctors');
    if (socket.user.role === ROLES.POST_COUNSELOR) socket.join(postCounselingUserRoom(socket.user._id));
    if (postCounselingViewers.includes(socket.user.role)) socket.join(POST_COUNSELING_ALL_ROOM);
    if (medicineJobViewers.includes(socket.user.role)) socket.join(MEDICINE_JOBS_ROOM);
    // "This record changed" (realtime/recordSignal): the Operation staff, whose pages show those records.
    if (ALL_ROLES.includes(socket.user.role)) socket.join(RECORDS_ROOM);
    if (!allowedRoles.includes(socket.user.role)) return;
    socket.join('sales-sheet');
    socket.on('sales-sheet:watch-date', (date) => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date || ''))) return;
      for (const room of socket.rooms) {
        if (room.startsWith('sales-sheet:date:')) socket.leave(room);
      }
      socket.join(dateRoom(date));
    });
  });
};

module.exports = { registerSalesSheetSocket, dateRoom, postCounselingUserRoom, POST_COUNSELING_ALL_ROOM, MEDICINE_JOBS_ROOM, emitMedicineJobChanged, emitTransitChanged };
