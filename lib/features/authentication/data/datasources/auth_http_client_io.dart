import 'dart:convert';
import 'dart:io';
import 'auth_http_client.dart';

Future<AuthHttpResponse?> platformAuthHttpRequest(
  String method,
  Uri uri,
  Map<String, dynamic>? body,
  Map<String, String>? headers,
) async {
  try {
    final client = HttpClient();
    client.connectionTimeout = const Duration(seconds: 6);
    late HttpClientRequest request;
    if (method == 'GET') {
      request = await client.getUrl(uri);
    } else {
      request = await client.postUrl(uri);
    }
    request.headers.set('Content-Type', 'application/json');
    headers?.forEach((k, v) => request.headers.set(k, v));
    if (body != null && method != 'GET') {
      request.add(utf8.encode(jsonEncode(body)));
    }
    final response = await request.close().timeout(const Duration(seconds: 6));
    final responseBody = await response.transform(utf8.decoder).join();
    return AuthHttpResponse(statusCode: response.statusCode, body: responseBody);
  } catch (_) {
    return null;
  }
}
