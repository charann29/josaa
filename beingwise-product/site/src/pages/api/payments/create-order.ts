import type { APIRoute } from 'astro';
import { isProductId, createOrder, getKeyId } from '../../../lib/razorpay';

export const prerender = false;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

export const POST: APIRoute = async ({ request }) => {
  if (!getKeyId()) return json({ error: 'Payments not configured (missing RAZORPAY_KEY_ID).' }, 500);

  let body: any;
  try { body = await request.json(); } catch { return json({ error: 'Bad request.' }, 400); }

  const product = body?.product;
  if (!isProductId(product)) return json({ error: 'Unknown product.' }, 400);

  try {
    const order = await createOrder({ product, receipt: `bw_${product}_${Date.now()}` });
    return json({ orderId: order.id, amount: order.amount, currency: order.currency, keyId: getKeyId(), product });
  } catch (e: any) {
    if (e?.message === 'missing_keys') return json({ error: 'Payments not configured (missing Razorpay keys).' }, 500);
    console.error('[create-order]', e?.message);
    return json({ error: 'Could not create order. Try again.' }, 502);
  }
};
