import type { APIRoute } from 'astro';
import { sendOtp, isValidPhone } from '../../../lib/otp';

export const prerender = false;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

export const POST: APIRoute = async ({ request }) => {
  let body: any;
  try { body = await request.json(); } catch { return json({ ok: false, error: 'bad_request' }, 400); }

  const phone = (body?.phone || '').replace(/\D/g, '');
  if (!isValidPhone(phone)) return json({ ok: false, error: 'invalid_phone' }, 400);

  const r = sendOtp(phone);
  // `test:true` tells the client this is the stub path so it can show the test-code hint.
  return json({ ok: r.ok, test: r.test });
};
