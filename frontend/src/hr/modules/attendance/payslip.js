// A printable payslip in its own window (the browser's Print / Save as PDF).
import { formatDay } from '../../constants.js';

const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const rs = (value) => `&#8377;${Number(value || 0).toLocaleString('en-IN')}`;

export function openPayslip(line, { label, status }) {
  const win = window.open('', '_blank', 'width=820,height=900');
  if (!win) return false;
  const a = line.attendance || {};
  const earn = [['Basic', line.pay?.basic], ['HRA', line.pay?.hra], ['Other allowances', line.pay?.allowance]].filter(([, v]) => v);
  const rows = (list) => list.map(([k, v]) => `<tr><td>${esc(k)}</td><td class="n">${rs(v)}</td></tr>`).join('');
  win.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Payslip ${esc(line.name)} ${esc(label)}</title>
<style>body{font:13px/1.5 Inter,Arial,sans-serif;color:#273238;margin:32px}h1{font-size:20px;margin:0}h2{font-size:13px;margin:18px 0 6px;text-transform:uppercase;letter-spacing:.06em;color:#657B6C}
.top{display:flex;justify-content:space-between;border-bottom:2px solid #062B29;padding-bottom:12px}.muted{color:#6b7280}table{width:100%;border-collapse:collapse}td{padding:5px 0;border-bottom:1px solid #eee}.n{text-align:right}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:24px}.net{margin-top:18px;padding:12px 14px;background:#062B29;color:#fff;border-radius:8px;display:flex;justify-content:space-between;font-size:16px;font-weight:700}
@media print{body{margin:12mm}button{display:none}}</style></head><body>
<div class="top"><div><h1>Manovaidya</h1><div class="muted">Payslip for ${esc(label)}${status && status !== 'Paid' ? ` (${esc(status)})` : ''}</div></div>
<div class="n"><strong>${esc(line.name)}</strong><div class="muted">${esc([line.code, line.designation, line.department].filter(Boolean).join(' · '))}</div>${line.joiningDate ? `<div class="muted">Joined ${esc(formatDay(line.joiningDate))}</div>` : ''}</div></div>
<h2>Attendance</h2><table><tr><td>Days in month</td><td class="n">${esc(a.dim)}</td></tr><tr><td>Paid days</td><td class="n">${esc(a.paid)}</td></tr><tr><td>Loss of pay days</td><td class="n">${esc(a.lop)}</td></tr>${line.perDay ? `<tr><td>Pay of one day (salary ÷ ${esc(line.monthDays)} days)</td><td class="n">${rs(Math.round(line.perDay))}</td></tr>` : ''}</table>
<div class="grid"><div><h2>Earnings</h2><table>${rows(earn.length ? earn : [['Monthly salary', line.gross]])}<tr><td><strong>Earned (by paid days)</strong></td><td class="n"><strong>${rs(line.earned)}</strong></td></tr>${line.incentive ? `<tr><td>Incentive</td><td class="n">${rs(line.incentive)}</td></tr>` : ''}${line.bonus ? `<tr><td>Bonus</td><td class="n">${rs(line.bonus)}</td></tr>` : ''}</table></div>
<div><h2>Deductions</h2><table>${rows([['PF', line.pf], ['ESI', line.esi], ['Advance recovery', line.advance], ['Penalty', line.penalty], ['TDS', line.tds]].filter(([, v]) => v)) || '<tr><td class="muted">None</td><td></td></tr>'}<tr><td><strong>Total deductions</strong></td><td class="n"><strong>${rs(line.deductions)}</strong></td></tr></table></div></div>
<div class="net"><span>Net pay</span><span>${rs(line.net)}</span></div>
${line.bank?.accountNumber ? `<p class="muted">Paid to ${esc(line.bank.accountName || line.name)}, ${esc(line.bank.bankName || '')} account ending ${esc(String(line.bank.accountNumber).slice(-4))}</p>` : ''}
<p class="muted" style="margin-top:24px">This is a computer-made payslip.</p><button onclick="window.print()">Print</button>
<script>window.onload=function(){window.print()}</script></body></html>`);
  win.document.close();
  return true;
}
