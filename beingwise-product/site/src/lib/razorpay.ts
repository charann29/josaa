// Typed I/O + signature core over Razorpay (TEST mode). No SDK — one fetch to the
// Orders API with HTTP Basic auth. Razorpay signs with HMAC-SHA256 (hex).
import crypto from 'node:crypto';

export function hmacSha256Hex(message: string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(message).digest('hex');
}

// Constant-time compare so a wrong signature can't be timed out byte-by-byte.
function safeEqualHex(a: string, b: string): boolean {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
  } catch {
    return false;
  }
}

// checkout : HMAC(order_id + "|" + payment_id, key_secret) == razorpay_signature
export function verifyPaymentSignature(orderId: string, paymentId: string, signature: string, secret: string): boolean {
  if (!orderId || !paymentId || !signature || !secret) return false;
  return safeEqualHex(hmacSha256Hex(orderId + '|' + paymentId, secret), signature);
}

// webhook : HMAC(rawBody, webhook_secret) == x-razorpay-signature
export function verifyWebhookSignature(rawBody: string, signature: string, secret: string): boolean {
  if (!rawBody || !signature || !secret) return false;
  return safeEqualHex(hmacSha256Hex(rawBody, secret), signature);
}

// Server-side price map, in PAISE. The browser only ever sends a product id; the
// amount is ALWAYS read from here, never from the client. Keep the rupee strings
// in sync with PRICES in src/consts.ts (those are display-only; these are charged).
export const PRODUCTS = {
  plan: { amount: 79900, currency: 'INR', label: 'Your plan + Copilot' },          // ₹799
  doneForYou: { amount: 349900, currency: 'INR', label: 'Done for you — we enter your options' }, // ₹3,499
} as const;

export type ProductId = keyof typeof PRODUCTS;

export function isProductId(v: unknown): v is ProductId {
  return typeof v === 'string' && Object.prototype.hasOwnProperty.call(PRODUCTS, v);
}

// Same env pattern as src/pages/api/copilot.ts (import.meta.env || process.env).
// TEST keys only — never commit live keys, never charge a real card.
export const getKeyId = () => import.meta.env.RAZORPAY_KEY_ID || process.env.RAZORPAY_KEY_ID;
export const getKeySecret = () => import.meta.env.RAZORPAY_KEY_SECRET || process.env.RAZORPAY_KEY_SECRET;
export const getWebhookSecret = () =>
  import.meta.env.RAZORPAY_WEBHOOK_SECRET || process.env.RAZORPAY_WEBHOOK_SECRET;

// Create a Razorpay order via the Orders API. Throws 'missing_keys' when unconfigured,
// or 'razorpay_<status>' on a non-2xx so the caller can map it to a 502.
export async function createOrder(opts: {
  product: ProductId;
  receipt?: string;
  notes?: Record<string, string>;
}): Promise<{ id: string; amount: number; currency: string }> {
  const keyId = getKeyId();
  const keySecret = getKeySecret();
  if (!keyId || !keySecret) throw new Error('missing_keys');

  const { amount, currency, label } = PRODUCTS[opts.product];
  const auth = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
  const res = await fetch('https://api.razorpay.com/v1/orders', {
    method: 'POST',
    headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      amount, currency,
      receipt: opts.receipt,
      notes: { product: opts.product, label, ...(opts.notes || {}) },
    }),
  });
  if (!res.ok) throw new Error(`razorpay_${res.status}`);
  const order = await res.json();
  return { id: order.id, amount: order.amount, currency: order.currency };
}
