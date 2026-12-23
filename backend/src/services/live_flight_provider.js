/**
 * Server-side adapters for live flight inventory.
 *
 * Provider credentials are only read from backend environment configuration. Provider
 * failures are reported as partial failures; no synthetic fare is substituted for live data.
 */

import { config } from '../config/environment.js';

function configured(value) {
  return typeof value === 'string' && value.trim() !== '' &&
    !/your_|mock|replace_me|changeme/i.test(value);
}

function dateOnly(value) {
  return String(value || '').slice(0, 10);
}

function parseIsoDuration(value) {
  const match = /^PT(?:(\d+)H)?(?:(\d+)M)?$/.exec(String(value || ''));
  return match ? Number(match[1] || 0) * 60 + Number(match[2] || 0) : 0;
}

function durationBetween(start, end) {
  const minutes = Math.round((Date.parse(end) - Date.parse(start)) / 60000);
  return Number.isFinite(minutes) && minutes >= 0 ? minutes : 0;
}

function numberAmount(value) {
  const amount = Number(value);
  return Number.isFinite(amount) ? amount : 0;
}

async function readJson(response) {
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(`Provider request failed with HTTP ${response.status}`);
    error.status = response.status;
    throw error;
  }
  return payload;
}

export class LiveFlightProviderService {
  constructor({
    fetchImpl = globalThis.fetch,
    providers = config.providers,
    timeoutMs = 12000,
    now = () => Date.now()
  } = {}) {
    if (typeof fetchImpl !== 'function') throw new TypeError('A fetch implementation is required.');
    this.fetchImpl = fetchImpl;
    this.providers = providers;
    this.timeoutMs = timeoutMs;
    this.now = now;
    this.amadeusToken = null;
    this.amadeusTokenExpiresAt = 0;
  }

  async searchFlights(params) {
    const tasks = [];
    if (configured(this.providers.amadeus?.clientId) && configured(this.providers.amadeus?.clientSecret)) {
      tasks.push({ providerName: 'Amadeus', promise: this._searchAmadeus(params) });
    }
    if (configured(this.providers.duffel?.accessToken)) {
      tasks.push({ providerName: 'Duffel', promise: this._searchDuffel(params) });
    }

    const settled = await Promise.allSettled(tasks.map(task => task.promise));
    const offers = [];
    const providerResults = settled.map((result, index) => {
      const provider = tasks[index].providerName;
      if (result.status === 'fulfilled') {
        offers.push(...result.value);
        return { provider, status: 'success', resultCount: result.value.length };
      }
      return { provider, status: 'failed', resultCount: 0 };
    });

    return {
      offers,
      providerResults,
      providerStatus: providerResults.length === 0
        ? 'not_configured'
        : providerResults.some(result => result.status === 'success')
          ? (providerResults.some(result => result.status === 'failed') ? 'partial' : 'ready')
          : 'unavailable'
    };
  }

  async _fetchJson(url, options = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      return await readJson(await this.fetchImpl(url, { ...options, signal: controller.signal }));
    } finally {
      clearTimeout(timer);
    }
  }

  async _getAmadeusToken() {
    if (this.amadeusToken && this.amadeusTokenExpiresAt > this.now() + 30000) {
      return this.amadeusToken;
    }

    const environment = this.providers.amadeus?.environment === 'production' ? 'production' : 'test';
    const baseUrl = environment === 'production' ? 'https://api.amadeus.com' : 'https://test.api.amadeus.com';
    const body = new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: this.providers.amadeus.clientId,
      client_secret: this.providers.amadeus.clientSecret
    });
    const result = await this._fetchJson(`${baseUrl}/v1/security/oauth2/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body
    });

    if (!result.access_token) throw new Error('Amadeus did not return an access token.');
    this.amadeusToken = result.access_token;
    this.amadeusTokenExpiresAt = this.now() + numberAmount(result.expires_in) * 1000;
    return this.amadeusToken;
  }

  async _searchAmadeus(params) {
    const token = await this._getAmadeusToken();
    const environment = this.providers.amadeus?.environment === 'production' ? 'production' : 'test';
    const baseUrl = environment === 'production' ? 'https://api.amadeus.com' : 'https://test.api.amadeus.com';
    const query = new URLSearchParams({
      originLocationCode: params.origin,
      destinationLocationCode: params.destination,
      departureDate: dateOnly(params.departureDate),
      adults: String(params.adults || 1),
      currencyCode: 'USD',
      max: '50'
    });
    if (params.returnDate) query.set('returnDate', dateOnly(params.returnDate));
    if (params.children > 0) query.set('children', String(params.children));
    if (params.infants > 0) query.set('infants', String(params.infants));
    if (params.cabinClass) query.set('travelClass', String(params.cabinClass).toUpperCase().replace('PREMIUMECONOMY', 'PREMIUM_ECONOMY').replace('FIRSTCLASS', 'FIRST'));
    if (params.directOnly) query.set('nonStop', 'true');

    const payload = await this._fetchJson(`${baseUrl}/v2/shopping/flight-offers?${query}`, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' }
    });
    const carriers = payload.dictionaries?.carriers || {};
    return (payload.data || []).map(offer => this._mapAmadeusOffer(offer, carriers));
  }

  _mapAmadeusOffer(offer, carriers) {
    const itinerary = offer.itineraries?.[0];
    const segments = itinerary?.segments || [];
    const first = segments[0] || {};
    const last = segments[segments.length - 1] || first;
    const total = numberAmount(offer.price?.grandTotal || offer.price?.total);
    const base = numberAmount(offer.price?.base);
    const airlineCode = first.carrierCode || offer.validatingAirlineCodes?.[0] || 'XX';
    const departureTime = first.departure?.at;
    const arrivalTime = last.arrival?.at;
    return {
      id: `amadeus_${offer.id}`,
      provider: 'Amadeus',
      providerSource: 'Amadeus Flight Offers Search',
      flightNumber: first.number ? `${airlineCode} ${first.number}` : airlineCode,
      airlineName: carriers[airlineCode] || airlineCode,
      airlineCode,
      originAirport: first.departure?.iataCode,
      destinationAirport: last.arrival?.iataCode,
      departureTime,
      arrivalTime,
      durationMinutes: parseIsoDuration(itinerary?.duration) || durationBetween(departureTime, arrivalTime),
      stops: Math.max(0, segments.length - 1),
      cabinClass: offer.travelerPricings?.[0]?.fareDetailsBySegment?.[0]?.cabin || null,
      basePriceUSD: base,
      taxesUSD: Math.max(0, total - base),
      totalUSD: total,
      totalAmountUSD: total + config.commission.standardDirectFeeUSD,
      serviceFeeUSD: config.commission.standardDirectFeeUSD,
      currency: offer.price?.currency || 'USD',
      segments: segments.map(segment => ({
        flightNumber: `${segment.carrierCode || airlineCode} ${segment.number || ''}`.trim(),
        airlineCode: segment.carrierCode || airlineCode,
        airlineName: carriers[segment.carrierCode] || segment.carrierCode || airlineCode,
        originAirport: segment.departure?.iataCode,
        destinationAirport: segment.arrival?.iataCode,
        departureTime: segment.departure?.at,
        arrivalTime: segment.arrival?.at
      }))
    };
  }

  async _searchDuffel(params) {
    const slices = [{
      origin: params.origin,
      destination: params.destination,
      departure_date: dateOnly(params.departureDate)
    }];
    if (params.returnDate) {
      slices.push({
        origin: params.destination,
        destination: params.origin,
        departure_date: dateOnly(params.returnDate)
      });
    }
    const passengers = [
      ...Array.from({ length: Math.max(1, Number(params.adults) || 1) }, () => ({ type: 'adult' })),
      ...Array.from({ length: Math.max(0, Number(params.children) || 0) }, () => ({ type: 'child' })),
      ...Array.from({ length: Math.max(0, Number(params.infants) || 0) }, () => ({ type: 'infant_without_seat' }))
    ];
    const response = await this._fetchJson(
      'https://api.duffel.com/air/offer_requests?return_offers=true&supplier_timeout=10000&view=offers',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.providers.duffel.accessToken}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'Duffel-Version': 'v2'
        },
        body: JSON.stringify({
          data: {
            slices,
            passengers,
            cabin_class: String(params.cabinClass || 'economy').toLowerCase().replace('premiumeconomy', 'premium_economy').replace('firstclass', 'first'),
            max_connections: params.directOnly ? 0 : 2
          }
        })
      }
    );
    const offers = response.data?.offers || response.offers || [];
    return offers
      .filter(offer => String(offer.total_currency || '').toUpperCase() === 'USD')
      .map(offer => this._mapDuffelOffer(offer));
  }

  _mapDuffelOffer(offer) {
    const slice = offer.slices?.[0];
    const segments = slice?.segments || [];
    const first = segments[0] || {};
    const last = segments[segments.length - 1] || first;
    const total = numberAmount(offer.total_amount);
    const base = numberAmount(offer.base_amount);
    const carrier = first.operating_carrier || first.marketing_carrier || {};
    const departureTime = first.departing_at;
    const arrivalTime = last.arriving_at;
    return {
      id: `duffel_${offer.id}`,
      provider: 'Duffel',
      providerSource: 'Duffel Offer Requests',
      flightNumber: first.operating_carrier_flight_number || first.marketing_carrier_flight_number || carrier.iata_code || 'XX',
      airlineName: carrier.name || carrier.iata_code || 'Airline',
      airlineCode: carrier.iata_code || 'XX',
      originAirport: first.origin?.iata_code,
      destinationAirport: last.destination?.iata_code,
      departureTime,
      arrivalTime,
      durationMinutes: durationBetween(departureTime, arrivalTime),
      stops: Math.max(0, segments.length - 1),
      cabinClass: offer.slices?.[0]?.segments?.[0]?.passengers?.[0]?.cabin_class || null,
      basePriceUSD: base,
      taxesUSD: Math.max(0, total - base),
      totalUSD: total,
      totalAmountUSD: total + config.commission.standardDirectFeeUSD,
      serviceFeeUSD: config.commission.standardDirectFeeUSD,
      currency: offer.total_currency,
      segments: segments.map(segment => ({
        flightNumber: segment.operating_carrier_flight_number || segment.marketing_carrier_flight_number || '',
        airlineCode: segment.operating_carrier?.iata_code || segment.marketing_carrier?.iata_code || 'XX',
        airlineName: segment.operating_carrier?.name || segment.marketing_carrier?.name || 'Airline',
        originAirport: segment.origin?.iata_code,
        destinationAirport: segment.destination?.iata_code,
        departureTime: segment.departing_at,
        arrivalTime: segment.arriving_at
      }))
    };
  }
}

export const liveFlightProviderService = new LiveFlightProviderService();
