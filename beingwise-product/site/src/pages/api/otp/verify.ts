import type { APIRoute } from 'astro';
import { verifyOtp } from '../../../lib/otp';

export const prerender = false;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

export const POST: APIRoute = async ({ request }) => {
  let body: any;
  try { body = await request.json(); } catch { return json({ ok: false }, 400); }

  const ok = verifyOtp(body?.phone, body?.code);
  return json({ ok }, ok ? 200 : 400);
};
