import test from 'node:test';
import assert from 'node:assert/strict';
import { AuthService } from '../src/services/auth_service.js';
import { TravelGoDataStore } from '../src/services/data_store.js';

function unavailableEmailService() {
  return {
    activeProvider: 'unconfigured',
    sendVerificationEmail: async () => ({ sent: false, provider: 'unconfigured' })
  };
}

test('production registration does not create an account when verification email delivery fails', async () => {
  const previousEnvironment = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  try {
    const store = new TravelGoDataStore({ persistPath: null });
    const service = new AuthService(store, { emailService: unavailableEmailService() });

    await assert.rejects(
      service.registerWithEmail({
        name: 'New Traveler',
        email: 'traveler@longdomain.technology',
        password: 'StrongPass123'
      }),
      error => error.statusCode === 503 && error.code === 'VERIFICATION_EMAIL_UNAVAILABLE'
    );
    assert.equal(store.findUserByEmail('traveler@longdomain.technology'), null);
  } finally {
    if (previousEnvironment === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousEnvironment;
  }
});

test('production verification resend preserves the prior code when email delivery fails', async () => {
  const previousEnvironment = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  try {
    const store = new TravelGoDataStore({ persistPath: null });
    store.users.set('usr_unverified_delivery', {
      id: 'usr_unverified_delivery',
      name: 'Unverified Traveler',
      email: 'traveler@longdomain.technology',
      role: 'user',
      accountStatus: 'unverified',
      isEmailVerified: false,
      verificationCode: '123456',
      verificationToken: 'ver_existing',
      verificationExpiresAt: new Date(Date.now() + 60000).toISOString()
    });
    const service = new AuthService(store, { emailService: unavailableEmailService() });

    await assert.rejects(
      service.resendVerificationEmail('traveler@longdomain.technology'),
      error => error.statusCode === 503 && error.code === 'VERIFICATION_EMAIL_UNAVAILABLE'
    );
    assert.equal(store.findUserByEmail('traveler@longdomain.technology').verificationCode, '123456');
  } finally {
    if (previousEnvironment === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousEnvironment;
  }
});
