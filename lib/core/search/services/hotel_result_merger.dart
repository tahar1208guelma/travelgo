import '../../../features/hotels/domain/entities/hotel_entity.dart';

/// Combines direct partner inventory with aggregated search results once per hotel ID.
///
/// The aggregator already includes direct partner hotels. This merger keeps the
/// explicit partner fallback while preventing the same listing from appearing twice.
List<HotelEntity> mergeHotelResultsById(
  Iterable<HotelEntity> directPartnerHotels,
  Iterable<HotelEntity> searchResults,
) {
  final seenIds = <String>{};
  return [...directPartnerHotels, ...searchResults]
      .where((hotel) => seenIds.add(hotel.id))
      .toList(growable: false);
}
