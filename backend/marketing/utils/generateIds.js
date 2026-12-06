import IdCounter from "../models/IdCounter.js";

const nextValue = async (key) => (await IdCounter.findOneAndUpdate(
  { key },
  { $inc: { value: 1 } },
  { new: true, upsert: true, setDefaultsOnInsert: true }
)).value;

export const generateStudentCredentials = async ({ schoolClass, academicYear } = {}) => {
  const year = String(academicYear || new Date().getFullYear()).match(/\d{2,4}/)?.[0]?.slice(-2) || "00";
  const sequence = String(await nextValue(`student:${year}`)).padStart(4, "0");
  const rollNumber = schoolClass ? String(await nextValue(`roll:${schoolClass}:${academicYear || year}`)).padStart(3, "0") : undefined;
  return {
    username: `S${year}${sequence}`,
    studentId: `SPA${year}${sequence}`,
    admissionNumber: `ADM${year}${sequence}`,
    rollNumber,
  };
};
