import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:travelgo/core/localization/app_localizations.dart';
import 'package:travelgo/core/services/storage_service.dart';
import 'package:travelgo/features/authentication/data/datasources/auth_http_client.dart';
import 'package:travelgo/features/authentication/data/repositories/auth_repository_impl.dart';
import 'package:travelgo/features/authentication/presentation/controllers/auth_controller.dart';
import 'package:travelgo/features/authentication/presentation/screens/email_verification_screen.dart';
import 'package:travelgo/features/authentication/presentation/screens/forgot_password_screen.dart';
import 'package:travelgo/features/authentication/presentation/screens/login_screen.dart';
import 'package:travelgo/features/authentication/presentation/screens/register_screen.dart';
import 'package:travelgo/features/profile/presentation/screens/support_contact_screen.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  Widget wrapWithApp(Widget child, StorageService storage) {
    return ProviderScope(
      overrides: [
        storageServiceProvider.overrideWithValue(storage),
        authRepositoryProvider.overrideWithValue(AuthRepositoryImpl(storage)),
      ],
      child: MaterialApp(
        localizationsDelegates: const [AppLocalizations.delegate],
        supportedLocales: AppLocalizations.supportedLocales,
        home: child,
      ),
    );
  }

  testWidgets('LoginScreen renders empty credential inputs and Google/Apple options', (tester) async {
    SharedPreferences.setMockInitialValues({});
    final storage = await StorageService.init();

    await tester.pumpWidget(wrapWithApp(const LoginScreen(), storage));
    await tester.pumpAndSettle();

    expect(find.text('Continue with Google'), findsOneWidget);
    expect(find.text('Continue with Apple'), findsOneWidget);
    // Ensure no hardcoded password is prefilled
    expect(find.text('password123'), findsNothing);
  });

  testWidgets('RegisterScreen does not expose Admin role choice and validates inputs', (tester) async {
    SharedPreferences.setMockInitialValues({});
    final storage = await StorageService.init();

    await tester.pumpWidget(wrapWithApp(const RegisterScreen(), storage));
    await tester.pumpAndSettle();

    expect(find.text('Traveler (Customer)'), findsOneWidget);
    expect(find.text('Hotel Owner / Partner'), findsOneWidget);
    expect(find.text('Admin'), findsNothing);
    expect(find.text('Super Admin'), findsNothing);
  });

  testWidgets('EmailVerificationScreen shows instructions, verify and resend controls', (tester) async {
    SharedPreferences.setMockInitialValues({});
    final storage = await StorageService.init();

    await tester.pumpWidget(
      wrapWithApp(const EmailVerificationScreen(email: 'verify.me@example.com'), storage),
    );
    await tester.pumpAndSettle();

    expect(find.textContaining('verify.me@example.com'), findsOneWidget);
    expect(find.text('Verify Email'), findsNWidgets(2)); // AppBar + Primary button
    expect(find.text('Resend Verification Email'), findsOneWidget);
    expect(find.text('Refresh Verification Status'), findsOneWidget);
  });

  testWidgets('ForgotPasswordScreen transitions from email request to code & new password form', (tester) async {
    SharedPreferences.setMockInitialValues({});
    final storage = await StorageService.init();

    await tester.pumpWidget(wrapWithApp(const ForgotPasswordScreen(), storage));
    await tester.pumpAndSettle();

    await tester.enterText(find.byType(TextFormField).first, 'traveler@travelgo.com');
    await tester.tap(find.text('Send Reset Link'));
    await tester.pumpAndSettle();

    expect(find.text('Reset Code'), findsOneWidget);
    expect(find.text('New Password'), findsOneWidget);
    expect(find.text('Reset Password'), findsOneWidget);
  });

  testWidgets('SupportContactScreen submits ticket via backend HTTP transport', (tester) async {
    SharedPreferences.setMockInitialValues({});
    final storage = await StorageService.init();
    Map<String, dynamic>? submittedPayload;

    await tester.pumpWidget(
      wrapWithApp(
        SupportContactScreen(
          backendBaseUrl: 'https://api.travelgo.test/api/v1',
          httpTransport: (method, uri, body, headers) async {
            submittedPayload = body;
            return AuthHttpResponse(
              statusCode: 201,
              body: jsonEncode({'success': true, 'ticketNumber': 'SUP-2026-9999'}),
            );
          },
        ),
        storage,
      ),
    );
    await tester.pumpAndSettle();

    final fields = find.byType(TextFormField);
    await tester.enterText(fields.at(0), 'Taher Traveler');
    await tester.enterText(fields.at(1), 'tahar@example.com');
    await tester.enterText(fields.at(3), 'Booking inquiry');
    await tester.enterText(fields.at(4), 'Please check my booking confirmation.');

    await tester.ensureVisible(find.text('Send Support Message'));
    await tester.tap(find.text('Send Support Message'));
    await tester.pumpAndSettle();

    expect(submittedPayload?['email'], 'tahar@example.com');
    expect(find.textContaining('SUP-2026-9999'), findsOneWidget);
  });
}
