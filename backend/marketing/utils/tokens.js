import jwt from "jsonwebtoken";

// Preserve the CRM identity, original issue time and expiry across every switch.
export const signRoleView = ({ sub, aud, iat, exp }, viewAs) =>
  jwt.sign({ sub, aud, iat, exp, viewAs }, process.env.JWT_SECRET);

export const signToken = (user) => {
  return jwt.sign(
    {
      id: user._id,
      role: user.role,
      username: user.username,
      email: user.email,
    },
    process.env.JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRES_IN || "7d" }
  );
};
