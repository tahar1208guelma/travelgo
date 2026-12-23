import test from 'node:test';
import assert from 'node:assert/strict';
import { LiveFlightProviderService } from '../src/services/live_flight_provider.js';

function jsonResponse(payload, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => payload };
}

test('Amadeus search requests a token and maps live USD flight offers', async () => {
  const calls = [];
  const service = new LiveFlightProviderService({
    providers: { amadeus: { clientId: 'client', clientSecret: 'secret', environment: 'test' }, duffel: {} },
    fetchImpl: async (url, options) => {
      calls.push({ url: String(url), options });
      if (String(url).includes('/oauth2/token')) return jsonResponse({ access_token: 'token', expires_in: 1800 });
      return jsonResponse({
        dictionaries: { carriers: { AH: 'Air Algerie' } },
        data: [{
          id: 'offer-1',
          price: { currency: 'USD', total: '275.50', base: '230.00' },
          itineraries: [{ duration: 'PT3H15M', segments: [{
            carrierCode: 'AH', number: '101',
            departure: { iataCode: 'ALG', at: '2027-01-02T08:00:00Z' },
            arrival: { iataCode: 'CDG', at: '2027-01-02T11:15:00Z' }
          }] }]
        }]
      });
    }
  });

  const result = await service.searchFlights({ origin: 'ALG', destination: 'CDG', departureDate: '2027-01-02', adults: 1 });
  assert.equal(result.providerStatus, 'ready');
  assert.equal(result.providerResults[0].provider, 'Amadeus');
  assert.equal(result.offers.length, 1);
  assert.equal(result.offers[0].totalUSD, 275.5);
  assert.equal(result.offers[0].airlineName, 'Air Algerie');
  assert.equal(calls.length, 2);
  assert.match(calls[0].url, /oauth2\/token/);
  assert.equal(calls[1].options.headers.Authorization, 'Bearer token');
});

test('Duffel search maps USD offers and reports provider identity', async () => {
  let request;
  const service = new LiveFlightProviderService({
    providers: { amadeus: {}, duffel: { accessToken: 'duffel-token' } },
    fetchImpl: async (url, options) => {
      request = { url: String(url), options };
      return jsonResponse({ data: { offers: [{
        id: 'off_123', total_amount: '420.00', base_amount: '380.00', total_currency: 'USD',
        slices: [{ segments: [{
          departing_at: '2027-02-03T07:00:00Z', arriving_at: '2027-02-03T12:00:00Z',
          origin: { iata_code: 'ALG' }, destination: { iata_code: 'IST' },
          operating_carrier: { iata_code: 'TK', name: 'Turkish Airlines' },
          operating_carrier_flight_number: '601'
        }] }]
      }] } });
    }
  });

  const result = await service.searchFlights({ origin: 'ALG', destination: 'IST', departureDate: '2027-02-03', adults: 1 });
  assert.equal(result.providerStatus, 'ready');
  assert.equal(result.providerResults[0].provider, 'Duffel');
  assert.equal(result.offers[0].id, 'duffel_off_123');
  assert.equal(result.offers[0].totalUSD, 420);
  assert.equal(request.options.headers.Authorization, 'Bearer duffel-token');
  assert.equal(request.options.headers['Duffel-Version'], 'v2');
});

test('provider errors do not get replaced with synthetic offers', async () => {
  const service = new LiveFlightProviderService({
    providers: { amadeus: {}, duffel: { accessToken: 'duffel-token' } },
    fetchImpl: async () => jsonResponse({ errors: [] }, 503)
  });
  const result = await service.searchFlights({ origin: 'ALG', destination: 'IST', departureDate: '2027-02-03', adults: 1 });
  assert.equal(result.providerStatus, 'unavailable');
  assert.equal(result.offers.length, 0);
  assert.deepEqual(result.providerResults, [{ provider: 'Duffel', status: 'failed', resultCount: 0 }]);
});
