import 'package:flutter_test/flutter_test.dart';
import 'package:travelgo/core/search/services/hotel_result_merger.dart';
import 'package:travelgo/features/flights/domain/entities/flight_entity.dart';
import 'package:travelgo/features/hotels/domain/entities/hotel_entity.dart';

HotelEntity _hotel(String id, String name) => HotelEntity(
      id: id,
      providerName: 'Direct Partner',
      bookingChannel: BookingChannel.direct,
      nameEn: name,
      nameAr: name,
      cityEn: 'Algiers',
      cityAr: 'الجزائر',
      countryEn: 'Algeria',
      countryAr: 'الجزائر',
      address: 'Algiers',
      starRating: 4,
      userRating: 8.0,
      reviewCount: 10,
      distanceToCenter: '1 km',
      pricePerNightUSD: 100,
      mainImageUrl: '',
      descriptionEn: '',
      descriptionAr: '',
    );

void main() {
  test('keeps each hotel ID once and preserves the explicit partner result', () {
    final partner = _hotel('hotel-1', 'Partner listing');
    final aggregatedDuplicate = _hotel('hotel-1', 'Aggregated listing');
    final additionalHotel = _hotel('hotel-2', 'Another listing');

    final results = mergeHotelResultsById(
      [partner],
      [aggregatedDuplicate, additionalHotel],
    );

    expect(results.map((hotel) => hotel.id), ['hotel-1', 'hotel-2']);
    expect(results.first.nameEn, 'Partner listing');
  });
}
