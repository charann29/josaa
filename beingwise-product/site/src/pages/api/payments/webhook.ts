import type { APIRoute } from 'astro';
import { verifyWebhookSignature, getWebhookSecret } from '../../../lib/razorpay';

export const prerender = false;

// Source of truth for "a payment really happened." Razorpay POSTs here
// server-to-server. We verify the HMAC over the RAW body, then act on captured
// payments. Subscribe this URL to `order.paid` (primary) and `payment.captured`.
export const POST: APIRoute = async ({ request }) => {
  const secret = getWebhookSecret();
  if (!secret) {
    console.error('[webhook] missing RAZORPAY_WEBHOOK_SECRET');
    return new Response('not configured', { status: 500 });
  }

  const raw = await request.text(); // raw bytes — do NOT .json() before verifying
  const signature = request.headers.get('x-razorpay-signature') || '';
  if (!verifyWebhookSignature(raw, signature, secret)) {
    return new Response('invalid signature', { status: 400 });
  }

  let event: any;
  try { event = JSON.parse(raw); } catch { return new Response('ok', { status: 200 }); }

  if (event?.event === 'payment.captured' || event?.event === 'order.paid') {
    const payment = event?.payload?.payment?.entity || {};
    const order = event?.payload?.order?.entity || {};
    fulfill({
      event: event.event,
      paymentId: payment.id,
      orderId: payment.order_id || order.id,
      amount: payment.amount ?? order.amount,
      contact: payment.contact,
      product: payment.notes?.product || order.notes?.product,
    });
  }

  // Always 200 on a valid signature (even unhandled events) so Razorpay does not retry-storm.
  return new Response('ok', { status: 200 });
};

// Extension point. DB-less today: we just log. Wire email/WhatsApp/CRM here.
// NOTE: with no store we cannot dedupe Razorpay's retries — keep this idempotent.
function fulfill(info: { event: string; paymentId?: string; orderId?: string; amount?: number; contact?: string; product?: string; }) {
  console.log('[payment] CAPTURED', JSON.stringify(info));
}
