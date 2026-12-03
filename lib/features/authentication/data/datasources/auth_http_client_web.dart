import 'dart:convert';
import 'dart:js_interop';
import 'dart:js_interop_unsafe';
import 'auth_http_client.dart';

Future<AuthHttpResponse?> platformAuthHttpRequest(
  String method,
  Uri uri,
  Map<String, dynamic>? body,
  Map<String, String>? headers,
) async {
  try {
    final headerObj = JSObject();
    headerObj.setProperty('Content-Type'.toJS, 'application/json'.toJS);
    headers?.forEach((k, v) {
      headerObj.setProperty(k.toJS, v.toJS);
    });

    final init = JSObject();
    init.setProperty('method'.toJS, method.toUpperCase().toJS);
    init.setProperty('headers'.toJS, headerObj);
    if (body != null && method.toUpperCase() != 'GET') {
      init.setProperty('body'.toJS, jsonEncode(body).toJS);
    }

    final responsePromise = globalContext.callMethod<JSPromise<JSObject>>(
      'fetch'.toJS,
      uri.toString().toJS,
      init,
    );
    final response = await responsePromise.toDart.timeout(const Duration(seconds: 8));
    final status = (response.getProperty<JSNumber>('status'.toJS)).toDartInt;
    final textPromise = response.callMethod<JSPromise<JSString>>('text'.toJS);
    final responseBody = (await textPromise.toDart).toDart;
    return AuthHttpResponse(statusCode: status, body: responseBody);
  } catch (_) {
    return null;
  }
}
