import type { APIRoute } from 'astro';
import { verifyPaymentSignature, getKeySecret } from '../../../lib/razorpay';

export const prerender = false;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

// Synchronous UX check — "did checkout succeed for THIS browser." Not the source of
// truth (the webhook is); it only drives the success screen.
export const POST: APIRoute = async ({ request }) => {
  const secret = getKeySecret();
  if (!secret) return json({ ok: false, error: 'not_configured' }, 500);

  let body: any;
  try { body = await request.json(); } catch { return json({ ok: false }, 400); }

  const ok = verifyPaymentSignature(
    body?.razorpay_order_id, body?.razorpay_payment_id, body?.razorpay_signature, secret,
  );
  return json({ ok }, ok ? 200 : 400);
};
