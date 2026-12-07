/**
 * Shared user columns and serializer (never exposes password_hash).
 */
const USER_PUBLIC_COLUMNS = `
  id,
  name,
  email,
  mobile,
  TO_CHAR(date_of_birth, 'YYYY-MM-DD') AS date_of_birth,
  photo,
  role,
  admin_type,
  total_fines,
  is_verified,
  is_active,
  is_deleted,
  created_at,
  updated_at
`;

/**
 * Convert a PostgreSQL user row into a safe API user object.
 *
 * @param {object | null | undefined} row
 * @returns {object | null}
 */
function serializeUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    mobile: row.mobile,
    dateOfBirth: row.date_of_birth || null,
    photo: row.photo || null,
    role: row.role,
    adminType: row.admin_type || null,
    totalFines: Number(row.total_fines || 0),
    isVerified: Boolean(row.is_verified),
    isActive: Boolean(row.is_active),
    createdAt: row.created_at
  };
}

module.exports = { USER_PUBLIC_COLUMNS, serializeUser };
