// What Operation uses of the Sales system. Operation's code takes the Sales side of an appointment from this file only:
//   - Reception's direct appointments and the PCC's bookings carry the Sales fields (cleanSalesValues);
//   - Reception moves a confirmed appointment to another date, or sends it back to Sales (moveSalesAppointment,
//     cancelConfirmation, serializeSalesRow);
//   - the appointment form, which both sheets open, asks who may change a Sales row (canWriteSalesRow, openSalesRowFilter);
//   - the daily work report takes the Sales team's lines, its call lines and its routine suggestions, and the business
//     overview takes the count of bookings (salesReportLines, SALES_CALL_LINES, SALES_ROUTINE, countSalesBookings).
// The plain lists Operation reads of Sales (the role, the query types of Team Chat, the team's pending pages) are in
// ./constants.js, which needs nothing else and so can be read by Operation's own constants.
// Operation reads Sales rows through src/models/SalesAppointment.js and SalesSheetColumn.js, which point to
// src/sales/sheet/models. The other direction (what Sales uses of Operation) is src/sales/connectors/operation.js.
const { cleanValues, serializeRow, moveSalesAppointment, cancelConfirmation, canWriteSalesRow, openSalesRowFilter } = require('./sheet/service');
const { salesReportLines, SALES_CALL_LINES, SALES_ROUTINE, countSalesBookings } = require('./dailyWork');

module.exports = {
  cleanSalesValues: cleanValues, serializeSalesRow: serializeRow, moveSalesAppointment, cancelConfirmation, canWriteSalesRow, openSalesRowFilter,
  salesReportLines, SALES_CALL_LINES, SALES_ROUTINE, countSalesBookings };
