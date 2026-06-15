// OTP stub. There is NO SMS provider wired yet, so this is a deliberate placeholder
// that lets the funnel run end-to-end in TEST without sending real messages.
//
// TODO(otp): wire a real provider (MSG91 / Twilio / Gupshup) and a server-side,
// per-phone code with a short TTL + attempt limit. Until then:
//   - sendOtp()  logs the code server-side (never returns it to the browser)
//   - verifyOtp() accepts the fixed TEST code below (default 123456)
// Replace both before launch. Do not ship the test-code path to production.

const TEST_CODE = () =>
  import.meta.env.OTP_TEST_CODE || process.env.OTP_TEST_CODE || '123456';

export function isValidPhone(phone: string): boolean {
  return /^[6-9]\d{9}$/.test((phone || '').replace(/\D/g, ''));
}

export function sendOtp(phone: string): { ok: boolean; test: boolean } {
  const p = (phone || '').replace(/\D/g, '');
  if (!isValidPhone(p)) return { ok: false, test: true };
  // TODO(otp): call the SMS provider here. For now we log the test code only.
  console.log(`[otp] STUB send to ${p} — use test code ${TEST_CODE()}`);
  return { ok: true, test: true };
}

export function verifyOtp(phone: string, code: string): boolean {
  const c = (code || '').replace(/\D/g, '');
  if (!isValidPhone(phone) || c.length !== 6) return false;
  // TODO(otp): compare against the per-phone code issued by sendOtp, not a constant.
  return c === TEST_CODE();
}
