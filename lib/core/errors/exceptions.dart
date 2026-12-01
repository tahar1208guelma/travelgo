class ServerException implements Exception {
  final String message;
  final int? statusCode;
  final String? code;
  ServerException({required this.message, this.statusCode, this.code});

  @override
  String toString() => 'ServerException: $message (code: $statusCode)';
}

class CacheException implements Exception {
  final String message;
  CacheException({required this.message});

  @override
  String toString() => 'CacheException: $message';
}

class NetworkException implements Exception {
  final String message;
  NetworkException({required this.message});

  @override
  String toString() => 'NetworkException: $message';
}

class BookingException implements Exception {
  final String message;
  BookingException({required this.message});

  @override
  String toString() => 'BookingException: $message';
}

class ValidationException implements Exception {
  final String message;
  ValidationException({required this.message});

  @override
  String toString() => 'ValidationException: $message';
}

class AuthException implements Exception {
  final String message;
  final String? code;
  final String? email;
  final int? statusCode;
  AuthException({required this.message, this.code, this.email, this.statusCode});

  @override
  String toString() => 'AuthException($code): $message';
}
