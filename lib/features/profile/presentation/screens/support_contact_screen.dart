import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../../core/constants/app_colors.dart';
import '../../../../core/constants/app_spacing.dart';
import '../../../../core/localization/app_localizations.dart';
import '../../../authentication/data/datasources/auth_http_client.dart';
import '../../../authentication/presentation/controllers/auth_controller.dart';

class SupportContactScreen extends ConsumerStatefulWidget {
  final String backendBaseUrl;
  final AuthHttpTransport? httpTransport;

  const SupportContactScreen({
    super.key,
    this.backendBaseUrl = const String.fromEnvironment('API_BASE_URL', defaultValue: ''),
    this.httpTransport,
  });

  @override
  ConsumerState<SupportContactScreen> createState() => _SupportContactScreenState();
}

class _SupportContactScreenState extends ConsumerState<SupportContactScreen> {
  final _formKey = GlobalKey<FormState>();
  final _nameCtrl = TextEditingController();
  final _emailCtrl = TextEditingController();
  final _bookingRefCtrl = TextEditingController();
  final _subjectCtrl = TextEditingController();
  final _messageCtrl = TextEditingController();

  bool _isSending = false;
  String? _statusMessage;
  bool _isSuccess = false;

  @override
  void initState() {
    super.initState();
    final user = ref.read(authStateProvider).value;
    if (user != null && !user.isGuest) {
      _nameCtrl.text = user.name;
      _emailCtrl.text = user.email;
    }
  }

  @override
  void dispose() {
    _nameCtrl.dispose();
    _emailCtrl.dispose();
    _bookingRefCtrl.dispose();
    _subjectCtrl.dispose();
    _messageCtrl.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (!_formKey.currentState!.validate()) return;
    final cleanBase = widget.backendBaseUrl.trim().replaceAll(RegExp(r'/$'), '');
    if (cleanBase.isEmpty) {
      setState(() {
        _isSuccess = false;
        _statusMessage = context.tr('profile_support_no_backend');
      });
      return;
    }

    setState(() {
      _isSending = true;
      _statusMessage = null;
    });

    try {
      final uri = Uri.parse('$cleanBase/public/support');
      final transport = widget.httpTransport ?? defaultAuthHttpTransport;
      final res = await transport(
        'POST',
        uri,
        {
          'name': _nameCtrl.text.trim(),
          'email': _emailCtrl.text.trim(),
          'bookingReference': _bookingRefCtrl.text.trim(),
          'subject': _subjectCtrl.text.trim(),
          'message': _messageCtrl.text.trim(),
          'category': 'app_support',
        },
        null,
      );

      if (res == null) {
        setState(() {
          _isSending = false;
          _isSuccess = false;
          _statusMessage = context.tr('profile_support_send_failed');
        });
        return;
      }

      final decoded = jsonDecode(res.body) as Map<String, dynamic>;
      if (res.statusCode >= 200 && res.statusCode < 300 && decoded['success'] == true) {
        final ticketNum = decoded['ticketNumber']?.toString() ?? '';
        _subjectCtrl.clear();
        _messageCtrl.clear();
        setState(() {
          _isSending = false;
          _isSuccess = true;
          _statusMessage = '${context.tr('profile_support_sent_ok')} ($ticketNum)';
        });
      } else {
        setState(() {
          _isSending = false;
          _isSuccess = false;
          _statusMessage = decoded['message']?.toString() ?? context.tr('profile_support_send_failed');
        });
      }
    } catch (_) {
      setState(() {
        _isSending = false;
        _isSuccess = false;
        _statusMessage = context.tr('profile_support_send_failed');
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    return Scaffold(
      appBar: AppBar(title: Text(context.tr('profile_help_support'))),
      body: SingleChildScrollView(
        padding: const EdgeInsets.all(AppSpacing.lg),
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 620),
            child: Form(
              key: _formKey,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Text(
                    context.tr('profile_support_subtitle'),
                    style: TextStyle(
                      fontSize: 14,
                      color: isDark ? AppColors.textMutedDark : AppColors.textSecondaryLight,
                    ),
                  ),
                  const SizedBox(height: AppSpacing.md),
                  if (_statusMessage != null) ...[
                    Container(
                      padding: const EdgeInsets.all(12),
                      decoration: BoxDecoration(
                        color: (_isSuccess ? AppColors.success : AppColors.error).withValues(alpha: 0.12),
                        borderRadius: BorderRadius.circular(10),
                        border: Border.all(
                          color: (_isSuccess ? AppColors.success : AppColors.error).withValues(alpha: 0.4),
                        ),
                      ),
                      child: Text(
                        _statusMessage!,
                        style: TextStyle(
                          color: _isSuccess ? AppColors.success : AppColors.error,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    ),
                    const SizedBox(height: AppSpacing.md),
                  ],
                  TextFormField(
                    controller: _nameCtrl,
                    decoration: InputDecoration(
                      labelText: context.tr('profile_support_name'),
                      prefixIcon: const Icon(Icons.person_outline_rounded),
                      border: const OutlineInputBorder(),
                    ),
                    validator: (v) => (v == null || v.trim().length < 2) ? context.tr('profile_support_required') : null,
                  ),
                  const SizedBox(height: AppSpacing.md),
                  TextFormField(
                    controller: _emailCtrl,
                    keyboardType: TextInputType.emailAddress,
                    decoration: InputDecoration(
                      labelText: context.tr('auth_email'),
                      prefixIcon: const Icon(Icons.email_outlined),
                      border: const OutlineInputBorder(),
                    ),
                    validator: (v) => (v == null || !v.contains('@')) ? context.tr('profile_support_required') : null,
                  ),
                  const SizedBox(height: AppSpacing.md),
                  TextFormField(
                    controller: _bookingRefCtrl,
                    decoration: InputDecoration(
                      labelText: context.tr('profile_support_booking_ref'),
                      prefixIcon: const Icon(Icons.confirmation_number_outlined),
                      border: const OutlineInputBorder(),
                    ),
                  ),
                  const SizedBox(height: AppSpacing.md),
                  TextFormField(
                    controller: _subjectCtrl,
                    decoration: InputDecoration(
                      labelText: context.tr('profile_support_subject'),
                      prefixIcon: const Icon(Icons.subject_rounded),
                      border: const OutlineInputBorder(),
                    ),
                    validator: (v) => (v == null || v.trim().length < 3) ? context.tr('profile_support_required') : null,
                  ),
                  const SizedBox(height: AppSpacing.md),
                  TextFormField(
                    controller: _messageCtrl,
                    maxLines: 5,
                    decoration: InputDecoration(
                      labelText: context.tr('profile_support_message'),
                      alignLabelWithHint: true,
                      border: const OutlineInputBorder(),
                    ),
                    validator: (v) => (v == null || v.trim().length < 5) ? context.tr('profile_support_required') : null,
                  ),
                  const SizedBox(height: AppSpacing.lg),
                  SizedBox(
                    height: 48,
                    child: ElevatedButton.icon(
                      onPressed: _isSending ? null : _submit,
                      icon: _isSending
                          ? const SizedBox(
                              width: 18,
                              height: 18,
                              child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white),
                            )
                          : const Icon(Icons.send_rounded),
                      label: Text(context.tr('profile_support_send_btn')),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}
