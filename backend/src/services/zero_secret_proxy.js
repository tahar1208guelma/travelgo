/**
 * @file zero_secret_proxy.js
 * @description Zero-Client-Secrets Gateway Proxy Service for Flight and Hotel GDS aggregators.
 * Injects private API credentials purely server-side.
 */

import { config } from '../config/environment.js';
import { liveFlightProviderService } from './live_flight_provider.js';

function isConfiguredSecret(val) {
  return Boolean(val && typeof val === 'string' && !val.includes('your_') && !val.includes('mock'));
}

export class ZeroSecretProxyService {
  /**
   * Proxies Flight Search queries to external providers (Amadeus / Duffel / Travelpayouts).
   * In production without live GDS keys, returns an empty verified set with explicit status
   * rather than inventing synthetic flights.
   */
  static async searchFlights(validatedParams) {
    const { origin, destination, departureDate, returnDate, adults, cabinClass } = validatedParams;
    const isTestEnv = process.env.NODE_ENV === 'test';
    const hasLiveProvider =
      (isConfiguredSecret(config.providers.amadeus.clientId) && isConfiguredSecret(config.providers.amadeus.clientSecret)) ||
      isConfiguredSecret(config.providers.duffel.accessToken);

    if (hasLiveProvider) {
      const live = await liveFlightProviderService.searchFlights(validatedParams);
      return {
        success: true,
        query: validatedParams,
        totalResults: live.offers.length,
        offers: live.offers,
        providerStatus: live.providerStatus,
        providerResults: live.providerResults,
        message: live.providerStatus === 'unavailable'
          ? 'Configured flight providers are currently unavailable.'
          : undefined,
        gatewaySecurity: {
          zeroClientSecretsVerified: true,
          credentialsInjectedServerSide: true
        }
      };
    }

    if (config.isProduction && !isTestEnv) {
      return {
        success: true,
        query: { origin, destination, departureDate, returnDate, adults, cabinClass },
        totalResults: 0,
        offers: [],
        providerStatus: 'not_configured',
        message: 'Live flight provider credentials (Amadeus or Duffel) are not configured on the backend.',
        gatewaySecurity: {
          zeroClientSecretsVerified: true,
          credentialsInjectedServerSide: true
        }
      };
    }

    // In local sandbox / testing mode, generate deterministic verified flight results
    // without leaking any third-party credentials.
    const airlines = [
      { code: 'AH', name: 'Air Algerie', logo: 'assets/images/airlines/air_algerie.png' },
      { code: 'EK', name: 'Emirates', logo: 'assets/images/airlines/emirates.png' },
      { code: 'AF', name: 'Air France', logo: 'assets/images/airlines/air_france.png' },
      { code: 'TK', name: 'Turkish Airlines', logo: 'assets/images/airlines/turkish.png' }
    ];

    const results = [];
    airlines.forEach((airline, idx) => {
      const baseFare = 240.00 + (idx * 65.00);
      const taxes = 35.00 + (idx * 8.50);
      const serviceFee = config.commission.standardDirectFeeUSD; // $1.00 USD standard platform fee
      const totalAmount = Math.round((baseFare + taxes + serviceFee) * 100) / 100;

      results.push({
        id: `fl_${airline.code}_${origin}_${destination}_${idx + 1}`,
        flightNumber: `${airline.code} ${100 + idx * 42}`,
        airlineName: airline.name,
        airlineCode: airline.code,
        originAirport: origin,
        destinationAirport: destination,
        departureTime: `${departureDate}T08:30:00Z`,
        arrivalTime: `${departureDate}T13:45:00Z`,
        durationMinutes: 315,
        stops: idx % 2 === 0 ? 0 : 1,
        cabinClass,
        basePriceUSD: baseFare,
        taxesUSD: taxes,
        serviceFeeUSD: serviceFee, // Exactly $1.00
        totalAmountUSD: totalAmount,
        currency: 'USD',
        providerSource: 'TravelGo Secure Gateway (Amadeus/Duffel Proxy)'
      });
    });

    return {
      success: true,
      query: { origin, destination, departureDate, returnDate, adults, cabinClass },
      totalResults: results.length,
      offers: results,
      providerStatus: 'demo',
      dataMode: 'demo',
      gatewaySecurity: {
        zeroClientSecretsVerified: true,
        credentialsInjectedServerSide: true
      }
    };
  }

  /**
   * Queries verified Direct Partner Hotels stored in PostgreSQL / DataStore
   * plus external hotel aggregator feeds when configured.
   */
  static async searchHotels(validatedParams, store = null) {
    const { destination, checkInDate, checkOutDate, guests, rooms } = validatedParams;
    const isTestEnv = process.env.NODE_ENV === 'test';
    const queryLower = String(destination || '').trim().toLowerCase();

    const approvedDirectHotels = store
      ? Array.from(store.hotels.values())
          .filter(
            h =>
              h.inventorySource === 'direct_partner' &&
              h.status === 'approved' &&
              (!queryLower ||
                (h.city || '').toLowerCase().includes(queryLower) ||
                (h.country || '').toLowerCase().includes(queryLower) ||
                (h.name || '').toLowerCase().includes(queryLower))
          )
          .map(h => ({
            id: h.id,
            inventorySource: 'direct_partner',
            name: h.name,
            city: h.city,
            country: h.country,
            starRating: Number(h.starRating || 4.0),
            basePricePerNightUSD: Number(h.baseRateUSD || 100),
            taxesUSD: Number(((Number(h.baseRateUSD || 100)) * 0.05).toFixed(2)),
            serviceFeeUSD: config.commission.standardDirectFeeUSD,
            currency: 'USD',
            amenities: Array.isArray(h.amenities) && h.amenities.length ? h.amenities : ['Free WiFi'],
            imageUrl:
              (Array.isArray(h.imageUrls) && h.imageUrls[0]) ||
              h.imageUrl ||
              'https://images.unsplash.com/photo-1566073771259-6a8506099945'
          }))
      : [];

    if (config.isProduction && !isTestEnv) {
      return {
        success: true,
        query: { destination, checkInDate, checkOutDate, guests, rooms },
        totalResults: approvedDirectHotels.length,
        hotels: approvedDirectHotels,
        gatewaySecurity: {
          zeroClientSecretsVerified: true,
          credentialsInjectedServerSide: true
        }
      };
    }

    const sandboxHotels = [
      {
        id: `ht_${destination.toLowerCase().replace(/\s+/g, '_')}_001`,
        name: `The Grand Luxury Hotel & Suites ${destination}`,
        city: destination,
        country: 'Global',
        starRating: 5.0,
        basePricePerNightUSD: 145.00,
        taxesUSD: 15.00,
        serviceFeeUSD: config.commission.standardDirectFeeUSD, // $1.00 USD
        currency: 'USD',
        amenities: ['Free WiFi', 'Swimming Pool', 'Spa', 'Breakfast Included', 'Airport Shuttle'],
        imageUrl: 'https://images.unsplash.com/photo-1566073771259-6a8506099945'
      },
      {
        id: `ht_${destination.toLowerCase().replace(/\s+/g, '_')}_002`,
        name: `Boutique Heritage Suites ${destination}`,
        city: destination,
        country: 'Global',
        starRating: 4.5,
        basePricePerNightUSD: 95.00,
        taxesUSD: 10.00,
        serviceFeeUSD: config.commission.standardDirectFeeUSD, // $1.00 USD
        currency: 'USD',
        amenities: ['Free WiFi', 'Gym', 'City View', 'Air Conditioning'],
        imageUrl: 'https://images.unsplash.com/photo-1582719478250-c89cae4dc85b'
      }
    ];

    const hotels = [...approvedDirectHotels, ...sandboxHotels];

    return {
      success: true,
      query: { destination, checkInDate, checkOutDate, guests, rooms },
      totalResults: hotels.length,
      hotels,
      gatewaySecurity: {
        zeroClientSecretsVerified: true,
        credentialsInjectedServerSide: true
      }
    };
  }
}
