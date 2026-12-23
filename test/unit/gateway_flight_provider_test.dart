import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:travelgo/core/search/adapters/gateway_flight_provider.dart';
import 'package:travelgo/features/flights/domain/entities/flight_search_params.dart';

void main() {
  test('gateway adapter maps backend flight offer envelope', () async {
    Uri? requestedUri;
    final provider = GatewayFlightProvider(
      backendBaseUrl: 'https://gateway.example/api/v1',
      getHandler: (uri) async {
        requestedUri = uri;
        return jsonEncode({
          'success': true,
          'providerStatus': 'ready',
          'offers': [{
            'id': 'amadeus_offer-7',
            'provider': 'Amadeus',
            'airlineName': 'Air Algerie',
            'airlineCode': 'AH',
            'originAirport': 'ALG',
            'destinationAirport': 'CDG',
            'departureTime': '2027-01-02T08:00:00Z',
            'arrivalTime': '2027-01-02T11:15:00Z',
            'durationMinutes': 195,
            'stops': 0,
            'basePriceUSD': 230.0,
            'taxesUSD': 45.5,
            'totalAmountUSD': 276.5,
            'currency': 'USD',
          }]
        });
      },
    );
    final params = FlightSearchParams(
      originCode: 'ALG',
      originCity: 'Algiers',
      destinationCode: 'CDG',
      destinationCity: 'Paris',
      departureDate: DateTime(2027, 1, 2),
      returnDate: DateTime(2027, 1, 9),
    );

    final offers = await provider.searchFlights(params);

    expect(requestedUri!.path, '/api/v1/search/flights');
    expect(requestedUri!.queryParameters['origin'], 'ALG');
    expect(requestedUri!.queryParameters['returnDate'], '2027-01-09');
    expect(offers, hasLength(1));
    expect(offers.single.providerName, 'Amadeus');
    expect(offers.single.totalUSD, 276.5);
    expect(offers.single.departureAirportCode, 'ALG');
  });

  test('gateway adapter filters offers outside its USD pricing model', () async {
    final provider = GatewayFlightProvider(
      getHandler: (_) async => jsonEncode({
        'success': true,
        'offers': [
          {'id': 'usd', 'currency': 'USD', 'basePriceUSD': 10, 'taxesUSD': 1},
          {'id': 'eur', 'currency': 'EUR', 'basePriceUSD': 10, 'taxesUSD': 1},
        ],
      }),
    );
    final params = FlightSearchParams(
      originCode: 'ALG',
      originCity: 'Algiers',
      destinationCode: 'CDG',
      destinationCity: 'Paris',
      departureDate: DateTime(2027, 1, 2),
    );

    final offers = await provider.searchFlights(params);
    expect(offers.map((offer) => offer.id), ['usd']);
  });
}
