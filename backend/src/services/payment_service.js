/**
 * @file payment_service.js
 * @description Server-side Payment Gateway Adapter (PayPal REST v2 / Stripe / CIB).
 * Zero payment secret keys are ever exposed to clients.
 * In production, refuses to fabricate payment intents if gateway credentials are not configured.
 */

import { config } from '../config/environment.js';

function isRealSecret(value) {
  return Boolean(
    value &&
      typeof value === 'string' &&
      value.trim().length > 8 &&
      !value.includes('your_') &&
      !value.includes('mock')
  );
}

export class PaymentService {
  static getPayPalMode() {
    const mode = String(process.env.PAYPAL_MODE || process.env.PAYPAL_ENVIRONMENT || '').trim().toLowerCase();
    if (mode === 'sandbox' || mode === 'live') return mode;
    return config.isProduction ? 'live' : 'sandbox';
  }

  static getPayPalBaseUrl() {
    return PaymentService.getPayPalMode() === 'live'
      ? 'https://api-m.paypal.com'
      : 'https://api-m.sandbox.paypal.com';
  }

  static getConfiguredGateways() {
    return {
      stripe: isRealSecret(config.providers.stripe.secretKey),
      paypal: isRealSecret(process.env.PAYPAL_CLIENT_ID) && isRealSecret(process.env.PAYPAL_CLIENT_SECRET),
      cib: isRealSecret(config.providers.cib.merchantKey) && isRealSecret(config.providers.cib.terminalId)
    };
  }

  static async getPayPalAccessToken({ fetchImpl = globalThis.fetch } = {}) {
    const clientId = process.env.PAYPAL_CLIENT_ID;
    const clientSecret = process.env.PAYPAL_CLIENT_SECRET;
    if (!isRealSecret(clientId) || !isRealSecret(clientSecret)) {
      const err = new Error('PayPal API credentials (PAYPAL_CLIENT_ID / PAYPAL_CLIENT_SECRET) are not configured.');
      err.statusCode = 503;
      err.code = 'PAYPAL_NOT_CONFIGURED';
      throw err;
    }

    const base = PaymentService.getPayPalBaseUrl();
    const basicAuth = Buffer.from(`${clientId.trim()}:${clientSecret.trim()}`).toString('base64');
    const res = await fetchImpl(`${base}/v1/oauth2/token`, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${basicAuth}`,
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body: 'grant_type=client_credentials'
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.access_token) {
      const err = new Error(data.error_description || data.message || `PayPal OAuth failed (${res.status})`);
      err.statusCode = 502;
      err.code = 'PAYPAL_AUTH_FAILED';
      throw err;
    }
    return data.access_token;
  }

  static async createPayPalOrder(
    { bookingId, amount, currency = 'USD', returnUrl, cancelUrl },
    { fetchImpl = globalThis.fetch } = {}
  ) {
    const accessToken = await PaymentService.getPayPalAccessToken({ fetchImpl });
    const base = PaymentService.getPayPalBaseUrl();
    const mode = PaymentService.getPayPalMode();

    const orderPayload = {
      intent: 'CAPTURE',
      purchase_units: [
        {
          reference_id: String(bookingId),
          description: `TRAVEL GO Booking ${bookingId}`,
          amount: {
            currency_code: String(currency || 'USD').toUpperCase(),
            value: Number(amount).toFixed(2)
          }
        }
      ],
      application_context: {
        brand_name: 'TRAVEL GO',
        user_action: 'PAY_NOW',
        return_url: returnUrl,
        cancel_url: cancelUrl
      }
    };

    const res = await fetchImpl(`${base}/v2/checkout/orders`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(orderPayload)
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.id) {
      const err = new Error(data.message || data.details?.[0]?.description || `PayPal order failed (${res.status})`);
      err.statusCode = 502;
      err.code = 'PAYPAL_ORDER_FAILED';
      throw err;
    }

    const approveLink = Array.isArray(data.links)
      ? data.links.find(l => l.rel === 'approve' || l.rel === 'payer-action')?.href || null
      : null;

    return {
      success: true,
      provider: 'paypal',
      mode,
      orderId: data.id,
      paymentIntentId: data.id,
      approvalUrl: approveLink,
      status: data.status || 'CREATED',
      amount: Number(amount),
      currency: String(currency || 'USD').toUpperCase(),
      paymentMethod: 'paypal'
    };
  }

  static async capturePayPalOrder(orderId, { fetchImpl = globalThis.fetch } = {}) {
    if (!orderId || typeof orderId !== 'string') {
      const err = new Error('PayPal orderId is required.');
      err.statusCode = 400;
      err.code = 'INVALID_ORDER_ID';
      throw err;
    }

    const accessToken = await PaymentService.getPayPalAccessToken({ fetchImpl });
    const base = PaymentService.getPayPalBaseUrl();

    const res = await fetchImpl(`${base}/v2/checkout/orders/${encodeURIComponent(orderId)}/capture`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json'
      },
      body: '{}'
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.message || data.details?.[0]?.description || `PayPal capture failed (${res.status})`);
      err.statusCode = 502;
      err.code = 'PAYPAL_CAPTURE_FAILED';
      throw err;
    }

    const capture = data.purchase_units?.[0]?.payments?.captures?.[0] || {};
    return {
      success: data.status === 'COMPLETED',
      provider: 'paypal',
      mode: PaymentService.getPayPalMode(),
      orderId: data.id || orderId,
      status: data.status || capture.status || 'UNKNOWN',
      captureId: capture.id || null,
      amount: capture.amount?.value ? Number(capture.amount.value) : null,
      currency: capture.amount?.currency_code || 'USD',
      payerEmail: data.payer?.email_address || null
    };
  }

  static async refundPayPalCapture(captureId, { amount, currency = 'USD' } = {}, { fetchImpl = globalThis.fetch } = {}) {
    if (!captureId) return { refunded: false, reason: 'missing_capture_id' };
    const accessToken = await PaymentService.getPayPalAccessToken({ fetchImpl });
    const base = PaymentService.getPayPalBaseUrl();

    const body = amount
      ? { amount: { value: Number(amount).toFixed(2), currency_code: String(currency).toUpperCase() } }
      : {};

    const res = await fetchImpl(`${base}/v2/payments/captures/${encodeURIComponent(captureId)}/refund`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(body)
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { refunded: false, error: data.message || `PayPal refund HTTP ${res.status}` };
    }
    return { refunded: true, refundId: data.id, status: data.status };
  }

  static async createPaymentIntent(
    { bookingId, amount, currency = 'USD', paymentMethod = 'paypal' },
    { fetchImpl = globalThis.fetch, gatewayPublicUrl = config.gatewayPublicUrl } = {}
  ) {
    const gateways = PaymentService.getConfiguredGateways();
    const isTestEnv = process.env.NODE_ENV === 'test';
    const normalizedMethod = String(paymentMethod || 'paypal').trim().toLowerCase();

    // Real PayPal REST v2 Order Creation
    if (normalizedMethod === 'paypal' && gateways.paypal) {
      const publicBase = String(gatewayPublicUrl || 'http://localhost:4000').replace(/\/$/, '');
      const returnUrl = `${publicBase}/api/v1/payments/paypal/return?bookingId=${encodeURIComponent(bookingId)}`;
      const cancelUrl = `${publicBase}/api/v1/payments/paypal/cancel?bookingId=${encodeURIComponent(bookingId)}`;
      return await PaymentService.createPayPalOrder(
        { bookingId, amount, currency, returnUrl, cancelUrl },
        { fetchImpl }
      );
    }

    // Real Stripe PaymentIntent creation when STRIPE_SECRET_KEY is configured
    if (gateways.stripe && ['card', 'stripe', 'apple_pay', 'google_pay'].includes(normalizedMethod)) {
      const amountCents = Math.round(Number(amount) * 100);
      const bodyParams = new URLSearchParams({
        amount: String(amountCents),
        currency: String(currency || 'usd').toLowerCase(),
        'metadata[bookingId]': String(bookingId || ''),
        'automatic_payment_methods[enabled]': 'true'
      });

      const res = await fetchImpl('https://api.stripe.com/v1/payment_intents', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${config.providers.stripe.secretKey}`,
          'Content-Type': 'application/x-www-form-urlencoded'
        },
        body: bodyParams.toString()
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const err = new Error(data.error?.message || `Stripe error (${res.status})`);
        err.statusCode = 502;
        err.code = 'STRIPE_GATEWAY_ERROR';
        throw err;
      }

      return {
        success: true,
        provider: 'stripe',
        mode: config.providers.stripe.secretKey.startsWith('sk_live_') ? 'live' : 'stripe_test',
        paymentIntentId: data.id,
        clientSecret: data.client_secret,
        amount: Number(amount),
        currency,
        paymentMethod: normalizedMethod
      };
    }

    // In production without configured payment credentials, return explicit 503 error (never fake secrets)
    if (config.isProduction && !isTestEnv) {
      const err = new Error(
        `Payment gateway '${normalizedMethod}' is not configured yet on backend (set PAYPAL_CLIENT_ID / PAYPAL_CLIENT_SECRET or STRIPE_SECRET_KEY).`
      );
      err.statusCode = 503;
      err.code = 'PAYMENT_GATEWAY_NOT_CONFIGURED';
      throw err;
    }

    // Deterministic test/dev fallback (never returned when NODE_ENV=production)
    const paymentIntentId = `pi_dev_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
    const clientSecret = `pi_dev_secret_${Math.random().toString(36).substring(2, 16)}`;
    return {
      success: true,
      provider: 'sandbox',
      mode: 'sandbox',
      paymentIntentId,
      clientSecret,
      amount: Number(amount),
      currency,
      paymentMethod: normalizedMethod
    };
  }
}
