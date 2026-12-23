import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../../core/search/adapters/partner_direct_hotel_provider.dart';
import '../../../../core/search/adapters/sandbox_travel_provider.dart';
import '../../../../core/search/adapters/travelpayouts_hotel_provider.dart';
import '../../../../core/search/services/hotel_result_merger.dart';
import '../../../../core/search/services/hotel_search_aggregator.dart';
import '../../../flights/presentation/controllers/flight_search_controller.dart';
import '../../../hotel_partner/data/repositories/hotel_partner_repository.dart';
import '../../data/repositories/hotel_repository_impl.dart';
import '../../domain/entities/hotel_entity.dart';
import '../../domain/entities/hotel_search_params.dart';

enum HotelSortOption { priceLowToHigh, ratingHighToLow, popular }

class HotelFilterState {
  final HotelSortOption sortOption;
  final int? minStarRating;
  final bool freeCancellationOnly;
  final bool breakfastIncludedOnly;
  final double? minPriceUSD;
  final double? maxPriceUSD;

  const HotelFilterState({
    this.sortOption = HotelSortOption.popular,
    this.minStarRating,
    this.freeCancellationOnly = false,
    this.breakfastIncludedOnly = false,
    this.minPriceUSD,
    this.maxPriceUSD,
  });

  HotelFilterState copyWith({
    HotelSortOption? sortOption,
    int? minStarRating,
    bool clearStarRating = false,
    bool? freeCancellationOnly,
    bool? breakfastIncludedOnly,
    double? minPriceUSD,
    double? maxPriceUSD,
  }) {
    return HotelFilterState(
      sortOption: sortOption ?? this.sortOption,
      minStarRating: clearStarRating ? null : (minStarRating ?? this.minStarRating),
      freeCancellationOnly: freeCancellationOnly ?? this.freeCancellationOnly,
      breakfastIncludedOnly: breakfastIncludedOnly ?? this.breakfastIncludedOnly,
      minPriceUSD: minPriceUSD ?? this.minPriceUSD,
      maxPriceUSD: maxPriceUSD ?? this.maxPriceUSD,
    );
  }
}

class HotelSearchResultState {
  final HotelSearchParams params;
  final List<HotelEntity> rawHotels;
  final HotelFilterState filterState;
  final bool isLoading;
  final String? errorMessage;

  const HotelSearchResultState({
    required this.params,
    this.rawHotels = const [],
    this.filterState = const HotelFilterState(),
    this.isLoading = false,
    this.errorMessage,
  });

  List<HotelEntity> get filteredHotels {
    var list = List<HotelEntity>.from(rawHotels);

    if (filterState.minStarRating != null) {
      list = list.where((h) => h.starRating >= filterState.minStarRating!).toList();
    }

    if (filterState.freeCancellationOnly) {
      list = list.where((h) => h.freeCancellation).toList();
    }

    if (filterState.breakfastIncludedOnly) {
      list = list.where((h) => h.breakfastIncluded).toList();
    }

    if (filterState.minPriceUSD != null) {
      list = list.where((h) => h.pricePerNightUSD >= filterState.minPriceUSD!).toList();
    }

    if (filterState.maxPriceUSD != null) {
      list = list.where((h) => h.pricePerNightUSD <= filterState.maxPriceUSD!).toList();
    }

    switch (filterState.sortOption) {
      case HotelSortOption.priceLowToHigh:
        list.sort((a, b) => a.pricePerNightUSD.compareTo(b.pricePerNightUSD));
        break;
      case HotelSortOption.ratingHighToLow:
        list.sort((a, b) => b.userRating.compareTo(a.userRating));
        break;
      case HotelSortOption.popular:
        list.sort((a, b) => b.reviewCount.compareTo(a.reviewCount));
        break;
    }

    return list;
  }

  HotelSearchResultState copyWith({
    HotelSearchParams? params,
    List<HotelEntity>? rawHotels,
    HotelFilterState? filterState,
    bool? isLoading,
    String? errorMessage,
  }) {
    return HotelSearchResultState(
      params: params ?? this.params,
      rawHotels: rawHotels ?? this.rawHotels,
      filterState: filterState ?? this.filterState,
      isLoading: isLoading ?? this.isLoading,
      errorMessage: errorMessage,
    );
  }
}

final hotelSearchAggregatorProvider = Provider<HotelSearchAggregator>((ref) {
  final partnerRepo = ref.watch(hotelPartnerRepositoryProvider);
  return HotelSearchAggregator(
    providers: [
      PartnerDirectHotelProvider(partnerRepo),
      TravelpayoutsHotelProvider(),
      SandboxTravelProvider(),
    ],
  );
});

final hotelRepositoryProvider = Provider<HotelRepositoryImpl>((ref) {
  final provider = ref.watch(travelProviderRef);
  final aggregator = ref.watch(hotelSearchAggregatorProvider);
  return HotelRepositoryImpl(provider, aggregator);
});

final hotelSearchControllerProvider = StateNotifierProvider<HotelSearchController, HotelSearchResultState>((ref) {
  final repository = ref.watch(hotelRepositoryProvider);
  final partnerRepository = ref.watch(hotelPartnerRepositoryProvider);
  return HotelSearchController(repository, partnerRepository);
});

class HotelSearchController extends StateNotifier<HotelSearchResultState> {
  final HotelRepositoryImpl _repository;
  final HotelPartnerRepository _partnerRepository;

  HotelSearchController(this._repository, this._partnerRepository)
      : super(HotelSearchResultState(
          params: HotelSearchParams(
            destination: 'Dubai',
            checkInDate: DateTime.now().add(const Duration(days: 5)),
            checkOutDate: DateTime.now().add(const Duration(days: 9)),
          ),
        ));

  void updateSearchParams(HotelSearchParams newParams) {
    state = state.copyWith(params: newParams);
  }

  void updateFilter(HotelFilterState filter) {
    state = state.copyWith(filterState: filter);
  }

  Future<void> searchHotels() async {
    state = state.copyWith(isLoading: true, errorMessage: null);
    try {
      final results = await _repository.searchHotels(state.params);
      final partnerHotels = await _partnerRepository.getPublishedHotelEntities();

      final query = state.params.destination.trim().toLowerCase();
      final matchingPartners = partnerHotels.where((p) {
        if (query.isEmpty) return true;
        return p.cityEn.toLowerCase().contains(query) ||
            p.cityAr.toLowerCase().contains(query) ||
            p.countryEn.toLowerCase().contains(query) ||
            p.countryAr.toLowerCase().contains(query) ||
            p.nameEn.toLowerCase().contains(query) ||
            p.nameAr.toLowerCase().contains(query);
      }).toList();

      final combined = mergeHotelResultsById(matchingPartners, results);
      state = state.copyWith(rawHotels: combined, isLoading: false);
    } catch (e) {
      state = state.copyWith(isLoading: false, errorMessage: e.toString());
    }
  }
}
