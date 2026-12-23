import 'dart:convert';
import 'dart:io';

import '../../../features/flights/domain/entities/flight_entity.dart';
import '../../../features/flights/domain/entities/flight_search_params.dart';
import '../domain/flight_search_provider.dart';
import '../domain/revalidation_result.dart';

typedef GatewayGetHandler = Future<String?> Function(Uri uri);

/// Fetches flight offers through TravelGo's server-side provider gateway.
class GatewayFlightProvider implements FlightSearchProvider {
  final String backendBaseUrl;
  final GatewayGetHandler? _getHandler;

  GatewayFlightProvider({
    this.backendBaseUrl = 'https://api.travelgo.app/api/v1',
    GatewayGetHandler? getHandler,
  }) : _getHandler = getHandler;

  @override
  String get providerId => 'travelgo_flight_gateway';
  @override
  String get providerName => 'TravelGo Live Flight Providers';
  @override
  Duration get timeout => const Duration(seconds: 20);

  @override
  Future<List<FlightEntity>> searchFlights(FlightSearchParams params) async {
    final query = <String, String>{
      'origin': params.originCode,
      'destination': params.destinationCode,
      'departureDate': params.departureDate.toIso8601String().substring(0, 10),
      'adults': '${params.adults}',
      'children': '${params.children}',
      'infants': '${params.infants}',
      'cabinClass': params.cabinClass.name,
      'directOnly': '${params.directOnly}',
    };
    if (params.returnDate != null) {
      query['returnDate'] = params.returnDate!.toIso8601String().substring(0, 10);
    }
    final uri = Uri.parse('$backendBaseUrl/search/flights').replace(queryParameters: query);

    try {
      final body = _getHandler == null
          ? await _defaultGet(uri)
          : await _getHandler!(uri).timeout(timeout);
      if (body == null) return const [];
      final payload = jsonDecode(body);
      if (payload is! Map<String, dynamic> || payload['offers'] is! List) return const [];
      final offers = payload['offers'] as List;
      return offers.whereType<Map<String, dynamic>>()
          .where((offer) => (offer['currency'] ?? 'USD').toString().toUpperCase() == 'USD')
          .map((offer) => _parseOffer(offer, params))
          .toList(growable: false);
    } catch (_) {
      return const [];
    }
  }

  Future<String?> _defaultGet(Uri uri) async {
    final client = HttpClient();
    try {
      final request = await client.getUrl(uri).timeout(timeout);
      request.headers.set(HttpHeaders.acceptHeader, 'application/json');
      final response = await request.close().timeout(timeout);
      if (response.statusCode != HttpStatus.ok) return null;
      return await response.transform(utf8.decoder).join();
    } finally {
      client.close(force: true);
    }
  }

  FlightEntity _parseOffer(Map<String, dynamic> offer, FlightSearchParams params) {
    final departure = DateTime.tryParse('${offer['departureTime'] ?? ''}') ?? params.departureDate;
    final arrival = DateTime.tryParse('${offer['arrivalTime'] ?? ''}') ?? departure;
    final base = (offer['basePriceUSD'] as num?)?.toDouble() ?? 0;
    final taxes = (offer['taxesUSD'] as num?)?.toDouble() ?? 0;
    final total = (offer['totalAmountUSD'] as num?)?.toDouble()
        ?? (offer['totalUSD'] as num?)?.toDouble()
        ?? base + taxes;
    final airlineCode = offer['airlineCode']?.toString() ?? 'XX';
    return FlightEntity(
      id: offer['id']?.toString() ?? 'gateway_${offer.hashCode}',
      providerName: offer['provider']?.toString() ?? providerName,
      bookingChannel: BookingChannel.direct,
      airlineName: offer['airlineName']?.toString() ?? airlineCode,
      airlineCode: airlineCode,
      airlineLogo: offer['airlineLogo']?.toString() ?? '',
      departureAirportCode: offer['originAirport']?.toString() ?? params.originCode,
      departureCity: params.originCity,
      departureTime: departure,
      arrivalAirportCode: offer['destinationAirport']?.toString() ?? params.destinationCode,
      arrivalCity: params.destinationCity,
      arrivalTime: arrival,
      totalDuration: Duration(minutes: (offer['durationMinutes'] as num?)?.toInt() ?? arrival.difference(departure).inMinutes),
      stops: (offer['stops'] as num?)?.toInt() ?? 0,
      basePriceUSD: base,
      taxesUSD: taxes,
      totalUSD: total,
      baggageIncluded: offer['baggageIncluded'] as bool? ?? false,
      remainingSeats: (offer['remainingSeats'] as num?)?.toInt() ?? 0,
    );
  }

  @override
  Future<FlightEntity?> getFlightDetails(String flightId) async => null;

  @override
  Future<RevalidationResult> revalidateFlight(String flightId, double expectedPriceUSD) async {
    return RevalidationResult(
      status: RevalidationStatus.providerUnavailable,
      itemId: flightId,
      currentPriceUSD: expectedPriceUSD,
      previousPriceUSD: expectedPriceUSD,
      remainingInventory: 0,
      statusMessage: 'The selected fare must be rechecked with the provider before booking.',
      verifiedAt: DateTime.now(),
    );
  }
}
