// A Vietnamese phone number in one form, so the coordinators can call it as
// written: "0912 345 678", "0912.345.678" and "+84 912 345 678" all become
// "0912345678". null for anything else. Accepted: 10 digits starting with 0,
// or the same number written with +84 in place of the 0.
export const normalizeVnPhone = (raw: string): string | null => {
  const compact = raw.replace(/[\s.()-]/g, "");
  const local = compact.startsWith("+84") ? `0${compact.slice(3)}` : compact;
  return /^0\d{9}$/.test(local) ? local : null;
};
