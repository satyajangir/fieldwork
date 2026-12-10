import Razorpay from 'razorpay';

let cachedClient = null;
let cachedKeyId = null;

export function getRazorpayKeyId() {
  return process.env.RAZORPAY_KEY_ID?.trim() || '';
}

export function getRazorpayKeySecret() {
  return process.env.RAZORPAY_KEY_SECRET?.trim() || '';
}

/**
 * Returns a configured Razorpay SDK client, or throws a 503 error if keys are missing.
 */
export function getRazorpayClient() {
  const keyId = getRazorpayKeyId();
  const keySecret = getRazorpayKeySecret();
  if (!keyId || !keySecret) {
    const err = new Error('Razorpay payment gateway is not configured.');
    err.status = 503;
    throw err;
  }
  if (!cachedClient || cachedKeyId !== keyId) {
    cachedClient = new Razorpay({ key_id: keyId, key_secret: keySecret });
    cachedKeyId = keyId;
  }
  return cachedClient;
}
