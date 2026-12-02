import 'auth_http_client_stub.dart'
    if (dart.library.io) 'auth_http_client_io.dart'
    if (dart.library.js_interop) 'auth_http_client_web.dart';

class AuthHttpResponse {
  final int statusCode;
  final String body;
  const AuthHttpResponse({required this.statusCode, required this.body});
}

typedef AuthHttpTransport = Future<AuthHttpResponse?> Function(
  String method,
  Uri uri,
  Map<String, dynamic>? body,
  Map<String, String>? headers,
);

Future<AuthHttpResponse?> defaultAuthHttpTransport(
  String method,
  Uri uri,
  Map<String, dynamic>? body,
  Map<String, String>? headers,
) {
  return platformAuthHttpRequest(method, uri, body, headers);
}
