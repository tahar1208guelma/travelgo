/**
 * @file payment_service.js
 * @description Server-side Payment Gateway Adapter (Stripe / PayPal / CIB).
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
  static getConfiguredGateways() {
    return {
      stripe: isRealSecret(config.providers.stripe.secretKey),
      paypal: isRealSecret(process.env.PAYPAL_CLIENT_ID) && isRealSecret(process.env.PAYPAL_CLIENT_SECRET),
      cib: isRealSecret(config.providers.cib.merchantKey) && isRealSecret(config.providers.cib.terminalId)
    };
  }

  static async createPaymentIntent({ bookingId, amount, currency = 'USD', paymentMethod = 'card' }, { fetchImpl = globalThis.fetch } = {}) {
    const gateways = PaymentService.getConfiguredGateways();
    const isTestEnv = process.env.NODE_ENV === 'test';

    // Real Stripe PaymentIntent creation when STRIPE_SECRET_KEY is configured
    if (gateways.stripe && ['card', 'stripe', 'apple_pay', 'google_pay'].includes(paymentMethod)) {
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
        paymentMethod
      };
    }

    // In production without configured payment credentials, return explicit 503 error (never fake secrets)
    if (config.isProduction && !isTestEnv) {
      const err = new Error(
        'Direct card payments are not configured yet (set STRIPE_SECRET_KEY, PAYPAL_CLIENT_ID, or CIB_MERCHANT_KEY on backend).'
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
      paymentMethod
    };
  }
}
