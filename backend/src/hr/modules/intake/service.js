// For other HR modules (Interviews, Offers, Letters ...): a candidate in a few fields, read only.
const mongoose = require('mongoose');
const HrCandidate = require('../../models/HrCandidate');
const HrRequest = require('../../models/HrRequest');
const { roleFamilyOf } = require('../../constants');

// candidateBrief(id) -> { id, name, phone, email, role, roleFamily, roleFamilyName, source, stage, experienceYears,
//   currentSalary, expectedSalary, noticeDays, location, request: { id, role, status, department } | null, preForm } | null
const candidateBrief = async (id) => {
  if (!mongoose.isValidObjectId(id)) return null;
  const c = await HrCandidate.findById(id).select('-calls -resume').lean();
  if (!c) return null;
  const request = c.request ? await HrRequest.findById(c.request).select('role status department roleFamily').lean() : null;
  return {
    id: String(c._id), name: c.name, phone: c.phone, email: c.email, role: c.role, roleFamily: c.roleFamily, roleFamilyName: roleFamilyOf(c.roleFamily).name,
    source: c.source, stage: c.stage, experienceYears: c.experienceYears || 0, currentSalary: c.currentSalary || 0, expectedSalary: c.expectedSalary || 0,
    noticeDays: c.noticeDays || 0, location: c.location,
    request: request ? { id: String(request._id), role: request.role, status: request.status, department: request.department } : null,
    preForm: c.preForm || [],
  };
};

module.exports = { candidateBrief };
