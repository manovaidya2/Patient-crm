// The starting libraries of the policy module, copied from the HR sample (Manovaidya-HR-System.html, lines 1913-1961).
// They are written into the database the first time a page needs them (see utils/library.js), then HR edits them there.
module.exports = {
 "policies": [
  {
   "key": "attendance-and-punctuality",
   "title": "Attendance and punctuality",
   "category": "Conduct",
   "version": "1.0",
   "text": "Shift is 10:00 AM to 7:00 PM, six days a week, with a weekly off decided by roster. Check in on time; a 10-minute grace applies. Three late marks in a month count as a half-day. Absence must be informed to the manager before shift start. Unexplained absence for 3 days is treated as absconding."
  },
  {
   "key": "leave",
   "title": "Leave",
   "category": "Conduct",
   "version": "1.0",
   "text": "Paid leave accrues monthly as per the policy settings. Apply at least 3 days ahead except for emergencies and sickness. Leave is approved by the manager and HR. Unapproved absence is loss of pay. Weekly offs and holidays between leaves are not counted unless stated."
  },
  {
   "key": "notice-period-and-exit",
   "title": "Notice period and exit",
   "category": "Exit",
   "version": "1.0",
   "text": "Probation: 15 days. Confirmed: 30 days (edit to your policy). Resign in writing by email or HR portal; verbal or chat messages are not formal. The employee completes handover, returns assets and attends the exit interview. Notice not served may result in recovery as per policy and withholding of the experience letter."
  },
  {
   "key": "code-of-conduct",
   "title": "Code of conduct",
   "category": "Conduct",
   "version": "1.0",
   "text": "Respect for patients, parents and colleagues. No shouting, abuse or harassment. No false reporting. Honest communication with families: never promise a cure or guaranteed results. Conflicts are raised with the manager or HR."
  },
  {
   "key": "patient-confidentiality-and-data-privacy",
   "title": "Patient confidentiality and data privacy",
   "category": "Compliance",
   "version": "1.0",
   "text": "Patient and parent information is confidential. No photos, videos or messages about patients on personal social media or groups. Share information only on a need-to-know basis. Report any data leak the same day."
  },
  {
   "key": "call-recording-and-monitoring",
   "title": "Call recording and monitoring",
   "category": "Compliance",
   "version": "1.0",
   "text": "Calls with leads and patients are recorded for quality and training. Employees give consent in writing. Callers are informed at the start of the call. Recordings are accessible only to authorised roles."
  },
  {
   "key": "prevention-of-sexual-harassment-posh",
   "title": "Prevention of sexual harassment (POSH)",
   "category": "Compliance",
   "version": "1.0",
   "text": "The clinic has zero tolerance for sexual harassment. An Internal Committee handles complaints as the law requires for the number of employees. Complaints are confidential. Confirm the requirements and committee setup with a qualified adviser."
  },
  {
   "key": "social-media-and-public-communication",
   "title": "Social media and public communication",
   "category": "Conduct",
   "version": "1.0",
   "text": "Do not speak for the clinic on social media or media without approval. Do not post patient information. Do not make medical claims."
  },
  {
   "key": "probation-trp-and-confirmation",
   "title": "Probation, TRP and confirmation",
   "category": "Performance",
   "version": "1.0",
   "text": "New joiners go through a 2-day Training and Review Period. Selection depends on the TRP scorecard. After selection there is a probation of 90 days with reviews at 30, 60 and 90 days. Confirmation depends on score, attendance and feedback."
  },
  {
   "key": "performance-incentives-and-increments",
   "title": "Performance, incentives and increments",
   "category": "Performance",
   "version": "1.0",
   "text": "Performance is measured by checklists, KPIs and feedback. Incentives follow the published slabs. Increments are reviewed once a year, and not before 6 months of service, based on scores and conduct."
  },
  {
   "key": "grievance-redressal",
   "title": "Grievance redressal",
   "category": "Conduct",
   "version": "1.0",
   "text": "Raise concerns with the manager first, or with HR in confidence. HR acknowledges within 24 hours, investigates fairly and closes within the SLA. Retaliation is not tolerated."
  },
  {
   "key": "use-of-company-assets-and-systems",
   "title": "Use of company assets and systems",
   "category": "Conduct",
   "version": "1.0",
   "text": "Phones, logins and equipment are for work. Do not share passwords. Return all assets on exit. Access is removed on the last working day."
  }
 ],
 "templates": [
  {
   "key": "offer-letter",
   "category": "Hiring",
   "name": "Offer letter",
   "subject": "Offer of employment: {{designation}}",
   "body": "Dear {{name}},\n\nWe are pleased to offer you the position of {{designation}} at Manovaidya, subject to successful completion of the 2-day Training and Review Period and document verification.\n\nCTC: {{ctc}}\nJoining date: {{joining}}\nReporting to: {{manager}}\nWorking hours: 10:00 AM to 7:00 PM, six days a week\n\nPlease confirm acceptance by replying to this email by {{date}} and bring the documents listed in the attached checklist.\n\nWarm regards,\nHR, Manovaidya"
  },
  {
   "key": "trp-selected",
   "category": "Hiring",
   "name": "TRP: selected",
   "subject": "Training and Review Period outcome",
   "body": "Dear {{name}},\n\nCongratulations. Based on your performance in the Training and Review Period, you are selected as {{designation}}. Your probation of {{probationDays}} days starts on {{date}}. Your appointment letter and KPI sheet will be shared today.\n\nWelcome to the team.\n\nHR, Manovaidya"
  },
  {
   "key": "trp-not-selected",
   "category": "Hiring",
   "name": "TRP: not selected",
   "subject": "Training and Review Period outcome",
   "body": "Dear {{name}},\n\nThank you for the time and effort you gave during the Training and Review Period. After reviewing your performance against the selection criteria, we will not be moving ahead at this time. We wish you the very best.\n\nHR, Manovaidya"
  },
  {
   "key": "trp-extend",
   "category": "Hiring",
   "name": "TRP: extend",
   "subject": "Training and Review Period extension",
   "body": "Dear {{name}},\n\nWe would like to extend your Training and Review Period by {{days}} day(s) so you have time to improve in: {{areas}}. We will review again on {{date}}.\n\nHR, Manovaidya"
  },
  {
   "key": "appointment-letter",
   "category": "Hiring",
   "name": "Appointment letter",
   "subject": "Appointment letter: {{designation}}",
   "body": "Dear {{name}},\n\nWe confirm your appointment as {{designation}} from {{date}} on probation for {{probationDays}} days. CTC: {{ctc}}. Notice period during probation: {{noticeProbation}} days; after confirmation: {{noticeConfirmed}} days. The attached policies and KPI sheet form part of this appointment.\n\nHR, Manovaidya"
  },
  {
   "key": "regret-after-interview",
   "category": "Hiring",
   "name": "Regret after interview",
   "subject": "Your application at Manovaidya",
   "body": "Dear {{name}},\n\nThank you for your time and interest in the {{designation}} role at Manovaidya. After careful thought we will not be moving ahead with your application at this time.\n\nWe will keep your details and may contact you if a suitable opening comes up. We wish you the very best.\n\nHR, Manovaidya"
  },
  {
   "key": "interview-invitation",
   "category": "Hiring",
   "name": "Interview invitation",
   "subject": "Interview at Manovaidya: {{interviewDate}}",
   "body": "Dear {{name}},\n\nYou are invited for the {{round}} for {{designation}} on {{interviewDate}} at {{time}} ({{mode}}). Please carry an updated resume and ID. Address: VS Plaza, near Vinayak Hospital, Atta Market, Pocket E, Sector 27, Noida. Confirm by replying to this message.\n\nHR, Manovaidya"
  },
  {
   "key": "probation-extension",
   "category": "Performance",
   "name": "Probation extension",
   "subject": "Probation extension",
   "body": "Dear {{name}},\n\nYour probation review shows progress is needed in: {{areas}}. Your probation is extended by {{days}} days to {{date}}. We will support you with a plan and review again then.\n\nHR, Manovaidya"
  },
  {
   "key": "confirmation-letter",
   "category": "Performance",
   "name": "Confirmation letter",
   "subject": "Confirmation of employment",
   "body": "Dear {{name}},\n\nWe are pleased to confirm your employment as {{designation}} with effect from {{date}}. Your notice period is now {{noticeConfirmed}} days.\n\nHR, Manovaidya"
  },
  {
   "key": "increment-letter",
   "category": "Performance",
   "name": "Increment letter",
   "subject": "Revision of compensation",
   "body": "Dear {{name}},\n\nIn recognition of your performance, your compensation is revised to {{ctc}} with effect from {{date}}.\n\nHR, Manovaidya"
  },
  {
   "key": "pip-letter",
   "category": "Performance",
   "name": "PIP letter",
   "subject": "Performance improvement plan",
   "body": "Dear {{name}},\n\nYour performance has been below expectations in: {{areas}}. A {{days}}-day improvement plan starts on {{date}}. Targets and weekly check-ins are attached. We want you to succeed; the outcome will be reviewed on the end date.\n\nHR, Manovaidya"
  },
  {
   "key": "attendance-warning",
   "category": "Discipline",
   "name": "Attendance warning",
   "subject": "Warning: attendance",
   "body": "Dear {{name}},\n\nYou have been absent or late without information on the following dates: {{areas}}. This is a formal warning. Repeated instances may lead to further action under the attendance policy.\n\nHR, Manovaidya"
  },
  {
   "key": "show-cause-notice",
   "category": "Discipline",
   "name": "Show-cause notice",
   "subject": "Show-cause notice",
   "body": "Dear {{name}},\n\nIt has been reported that {{areas}}. Please explain in writing by {{date}} why action should not be taken under the code of conduct.\n\nHR, Manovaidya"
  },
  {
   "key": "resignation-acknowledgement",
   "category": "Exit",
   "name": "Resignation acknowledgement",
   "subject": "Resignation received",
   "body": "Dear {{name}},\n\nWe acknowledge your resignation dated {{resDate}}. As per policy, your notice period is {{notice}} days and your last working day will be {{lwd}}. Please coordinate handover with {{manager}} and complete the exit checklist. HR will schedule your exit interview.\n\nHR, Manovaidya"
  },
  {
   "key": "sudden-resignation-immediate-effect",
   "category": "Exit",
   "name": "Sudden resignation: immediate effect",
   "subject": "Regarding your resignation",
   "body": "Dear {{name}},\n\nWe have received your email dated {{resDate}} stating that you are resigning with immediate effect. Under your appointment terms and our policy, you are required to serve a notice period of {{notice}} days (last working day {{lwd}}). We request you to attend work and complete handover during this period. If you are unable to serve the full notice, a notice shortfall recovery of {{shortfall}} days as per policy will apply in the full and final settlement, and the experience letter will be issued after clearance. Please reply to confirm your intention by {{date}} and speak with HR if you wish to discuss.\n\nHR, Manovaidya"
  },
  {
   "key": "notice-shortfall-recovery",
   "category": "Exit",
   "name": "Notice shortfall recovery",
   "subject": "Notice period shortfall",
   "body": "Dear {{name}},\n\nYou have served {{served}} of the required {{notice}} days. The shortfall of {{shortfall}} days will be adjusted in your full and final settlement as per policy.\n\nHR, Manovaidya"
  },
  {
   "key": "absconding-notice-1",
   "category": "Exit",
   "name": "Absconding: notice 1",
   "subject": "Notice: unauthorised absence",
   "body": "Dear {{name}},\n\nYou have been absent since {{date}} without approval. Please report to work or contact HR within 24 hours with a reason. This is the first notice.\n\nHR, Manovaidya"
  },
  {
   "key": "absconding-notice-2",
   "category": "Exit",
   "name": "Absconding: notice 2",
   "subject": "Second notice: unauthorised absence",
   "body": "Dear {{name}},\n\nWe have not received a response to our earlier notice. Please report within 24 hours. Continued absence will be treated as abandonment of service.\n\nHR, Manovaidya"
  },
  {
   "key": "absconding-final-notice",
   "category": "Exit",
   "name": "Absconding: final notice",
   "subject": "Final notice: abandonment of service",
   "body": "Dear {{name}},\n\nSince you remain absent and have not responded to two notices, your absence is treated as abandonment of service with effect from {{date}}. Pending dues will be settled after recovery of notice shortfall and return of company assets.\n\nHR, Manovaidya"
  },
  {
   "key": "exit-interview-invitation",
   "category": "Exit",
   "name": "Exit interview invitation",
   "subject": "Exit interview",
   "body": "Dear {{name}},\n\nWe would value your honest feedback about your time with us. Please join a 20-minute exit interview with HR on {{date}} at {{time}}.\n\nHR, Manovaidya"
  },
  {
   "key": "full-and-final-settlement",
   "category": "Exit",
   "name": "Full and final settlement",
   "subject": "Full and final settlement statement",
   "body": "Dear {{name}},\n\nYour full and final settlement is: pending salary {{pay}}, incentive {{incentive}}, deductions {{deductions}}, net payable {{net}}. It will be paid by {{date}} after clearance of assets and handover.\n\nHR, Manovaidya"
  },
  {
   "key": "relieving-letter",
   "category": "Exit",
   "name": "Relieving letter",
   "subject": "Relieving letter",
   "body": "To whom it may concern,\n\n{{name}} worked with Manovaidya as {{designation}} from {{joining}} to {{lwd}} and has been relieved from service.\n\nHR, Manovaidya"
  },
  {
   "key": "experience-letter",
   "category": "Exit",
   "name": "Experience letter",
   "subject": "Experience letter",
   "body": "To whom it may concern,\n\nThis is to certify that {{name}} worked with Manovaidya as {{designation}} from {{joining}} to {{lwd}}. We wish them success.\n\nHR, Manovaidya"
  }
 ],
 "scenarios": [
  {
   "key": "contract-or-internship-ends",
   "title": "Contract or internship ends",
   "when": "A fixed-term contract, internship or consultancy reaches its end date and is not renewed.",
   "steps": [
    "Confirm the end date with the manager two weeks before",
    "Tell the person in writing; offer a renewal if the manager wants one",
    "Plan the handover of open work",
    "Run the exit checklist; calculate full and final",
    "Issue the experience letter after clearance"
   ],
   "template": ""
  },
  {
   "key": "death-of-an-employee",
   "title": "Death of an employee",
   "when": "An employee passes away while in service.",
   "steps": [
    "Owner and HR contact the family with condolences; no paperwork on the first visit",
    "Switch off the login and take back clinic property gently, through the family",
    "Work out full and final with every amount in the family's favour; pay to the nominee or legal heir",
    "Hand over the documents the family needs (salary certificate, service certificate)",
    "Reassign the person's patients and open work the same day"
   ],
   "template": ""
  },
  {
   "key": "proper-resignation-with-notice",
   "title": "Proper resignation with notice",
   "when": "Employee submits a resignation by email and agrees to serve notice.",
   "steps": [
    "Acknowledge within 24 hours with the Resignation acknowledgement template",
    "Confirm last working day from the notice policy",
    "Manager plans handover and knowledge transfer",
    "Schedule exit interview in the last week",
    "Run the exit checklist; calculate full and final",
    "Issue relieving and experience letters after clearance"
   ],
   "template": "resignation-acknowledgement"
  },
  {
   "key": "sudden-resignation-leaves-with-immediate-effect",
   "title": "Sudden resignation: leaves with immediate effect",
   "when": "Employee emails \"I resign with immediate effect\" after a disagreement, or stops coming.",
   "steps": [
    "Do not accept informally; reply within 24 hours with the Sudden resignation template stating notice terms",
    "Call the employee once and note the conversation",
    "If they return: continue notice and handover; if not: record days served",
    "Compute notice shortfall recovery in the full and final",
    "Withhold experience letter until clearance of assets, as per policy",
    "Remove system access and inform the team the same day"
   ],
   "template": "sudden-resignation-immediate-effect"
  },
  {
   "key": "resignation-during-probation",
   "title": "Resignation during probation",
   "when": "Notice is shorter during probation.",
   "steps": [
    "Check the probation notice period in the appointment letter",
    "Acknowledge and set last working day",
    "Complete handover; exit interview",
    "Full and final; relieving letter"
   ],
   "template": "resignation-acknowledgement"
  },
  {
   "key": "absconding-no-response-for-3-days",
   "title": "Absconding: no response for 3 days",
   "when": "Employee absent without informing and not reachable.",
   "steps": [
    "Day 1: call and message; record attempts",
    "Day 3: send Absconding notice 1",
    "Day 4: send notice 2 (24 hours)",
    "Day 6: send the final notice; mark abandonment",
    "Recover shortfall and assets; remove access; update records"
   ],
   "template": "absconding-notice-1"
  },
  {
   "key": "termination-for-misconduct",
   "title": "Termination for misconduct",
   "when": "Serious violation such as false reporting, harassment or breach of confidentiality.",
   "steps": [
    "Collect facts and evidence in writing",
    "Show-cause notice with a deadline",
    "Hear the employee; document",
    "Owner and HR decide; issue termination letter",
    "Full and final as per policy; remove access immediately"
   ],
   "template": "show-cause-notice"
  },
  {
   "key": "resignation-withdrawn",
   "title": "Resignation withdrawn",
   "when": "Employee wants to withdraw the resignation.",
   "steps": [
    "Check with the manager if it is acceptable",
    "Owner approves in writing",
    "Record the withdrawal; cancel the exit checklist",
    "Hold a retention conversation and set clear expectations"
   ],
   "template": "resignation-acknowledgement"
  },
  {
   "key": "notice-buyout-requested",
   "title": "Notice buyout requested",
   "when": "Employee wants to leave earlier and pay for the unserved notice.",
   "steps": [
    "Owner decides if it is acceptable",
    "Calculate the shortfall amount from the policy",
    "Confirm in writing; handover must still be completed",
    "Recover from the full and final"
   ],
   "template": "notice-shortfall-recovery"
  },
  {
   "key": "termination-during-or-after-trp",
   "title": "Termination during or after TRP",
   "when": "Not selected in TRP or poor performance in probation.",
   "steps": [
    "Share the TRP or probation scorecard",
    "Send the outcome message",
    "Pay for days worked; no notice recovery for TRP",
    "Close records"
   ],
   "template": "trp-not-selected"
  }
 ],
 "checklist": [
  "Resignation received in writing and acknowledged within 24 hours",
  "Last working day confirmed",
  "Manager handover plan made and signed off",
  "Pending tasks and patient or lead follow-ups reassigned",
  "CRM, OS, email and WhatsApp group access removed on the last day",
  "Assets returned (phone, SIM, ID card, keys, documents)",
  "Exit interview completed and recorded",
  "Full and final calculated and approved",
  "Relieving and experience letters issued after clearance",
  "Employee master updated; status Exited"
 ]
};

// Culture (sample hrSeed, line 2009).
module.exports.culture = {
  values: ['Care first: every family and colleague is treated with kindness', 'Honesty: we never overpromise and never hide mistakes', 'Ownership: do what you said, on time', 'Learning: ask, practise, improve every week', 'Teamwork: help the next person; no blame', 'Discipline: checklists, reports and respect for time'],
  rituals: ['Daily 10-minute huddle at 10:00 (priorities, blockers)', 'Monday all-hands, 30 minutes (numbers, wins, focus)', 'Friday learning hour (one skill, one story)', 'Monthly recognition and town hall', 'Monthly 1:1 between each person and manager', 'Quarterly team outing or fun day', 'Birthday and work-anniversary wishes'],
  rules: ['Be on time and respect other people\'s time', 'No gossip; raise issues with the person or with HR', 'Patient information stays in the clinic', 'Keep the workplace clean', 'Say thank you and give credit'],
};

// The lists the forms offer (sample GT tables).
module.exports.lists = {
  policyCategories: ['Conduct', 'Compliance', 'Performance', 'Exit', 'Pay'],
  templateCategories: ['Hiring', 'Performance', 'Discipline', 'Exit', 'Other'],
  exitStatuses: ['Received', 'Acknowledged', 'In notice', 'Handover', 'Exit interview', 'Full and final', 'Closed'],
  receivedBy: ['Email', 'WhatsApp', 'Verbal', 'Letter', 'None (absconding)'],
  exitQuestions: ['Why did you decide to leave?', 'What did you like most about working here?', 'What should we change?', "How was your manager's support and feedback?", 'Did you have clarity about your role and targets?', 'Was your pay and growth fair?', 'Would you recommend us to a friend? (0 to 10)', 'Is there anything you want to tell the owner?'],
  grievanceTypes: ['Staff grievance', 'Staff conflict', 'Manager concern', 'Patient complaint about staff', 'Safety incident', 'Harassment', 'Suggestion'],
  severities: ['Low', 'Medium', 'High', 'Critical'],
  grievanceStatuses: ['Open', 'Investigating', 'Resolved', 'Escalated', 'Closed'],
  // Days to resolve by severity (sample GT.grv.after).
  slaDays: { Low: 7, Medium: 3, High: 1, Critical: 0 },
  kudosValues: ['Care', 'Honesty', 'Ownership', 'Learning', 'Teamwork', 'Discipline'],
  eventTypes: ['Team lunch', 'Fun day', 'Learning', 'Festival', 'Recognition', 'Outing', 'Other'],
};
