import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../../core/constants/app_colors.dart';
import '../../../../core/constants/app_spacing.dart';
import '../../../../core/localization/app_localizations.dart';
import '../../../../shared/widgets/custom_button.dart';
import '../../../../shared/widgets/custom_text_field.dart';
import '../../../home/presentation/screens/main_navigation_screen.dart';
import '../controllers/auth_controller.dart';
import 'login_screen.dart';

class EmailVerificationScreen extends ConsumerStatefulWidget {
  final String email;

  const EmailVerificationScreen({super.key, required this.email});

  @override
  ConsumerState<EmailVerificationScreen> createState() => _EmailVerificationScreenState();
}

class _EmailVerificationScreenState extends ConsumerState<EmailVerificationScreen> {
  final _codeController = TextEditingController();
  bool _isVerifying = false;
  bool _isResending = false;
  bool _isChecking = false;
  String? _errorMessage;
  String? _successMessage;
  int _resendCooldown = 0;
  Timer? _cooldownTimer;

  @override
  void dispose() {
    _codeController.dispose();
    _cooldownTimer?.cancel();
    super.dispose();
  }

  void _startCooldown() {
    _cooldownTimer?.cancel();
    setState(() => _resendCooldown = 30);
    _cooldownTimer = Timer.periodic(const Duration(seconds: 1), (timer) {
      if (!mounted) {
        timer.cancel();
        return;
      }
      if (_resendCooldown <= 1) {
        timer.cancel();
        setState(() => _resendCooldown = 0);
      } else {
        setState(() => _resendCooldown -= 1);
      }
    });
  }

  Future<void> _handleVerify() async {
    final code = _codeController.text.trim();
    if (code.length < 6) {
      setState(() {
        _errorMessage = context.tr('auth_verify_code_invalid');
        _successMessage = null;
      });
      return;
    }

    setState(() {
      _isVerifying = true;
      _errorMessage = null;
      _successMessage = null;
    });

    final ok = await ref.read(authStateProvider.notifier).verifyEmail(widget.email, code);

    if (!mounted) return;
    setState(() => _isVerifying = false);

    if (ok) {
      Navigator.of(context).pushAndRemoveUntil(
        MaterialPageRoute(builder: (_) => const MainNavigationScreen()),
        (route) => false,
      );
    } else {
      final err = ref.read(authStateProvider.notifier).lastErrorMessage;
      setState(() {
        _errorMessage = err ?? context.tr('auth_verify_failed');
      });
    }
  }

  Future<void> _handleResend() async {
    if (_resendCooldown > 0) return;

    setState(() {
      _isResending = true;
      _errorMessage = null;
      _successMessage = null;
    });

    final ok = await ref.read(authStateProvider.notifier).resendVerificationEmail(widget.email);
    if (!mounted) return;

    setState(() {
      _isResending = false;
      if (ok) {
        _successMessage = context.tr('auth_verification_resent');
        _startCooldown();
      } else {
        _errorMessage =
            ref.read(authStateProvider.notifier).lastErrorMessage ?? context.tr('auth_resend_failed');
      }
    });
  }

  Future<void> _handleCheckStatus() async {
    setState(() {
      _isChecking = true;
      _errorMessage = null;
      _successMessage = null;
    });

    final verified = await ref.read(authStateProvider.notifier).checkEmailVerificationStatus(widget.email);
    if (!mounted) return;

    setState(() {
      _isChecking = false;
      if (verified) {
        _successMessage = context.tr('auth_email_verified_ready');
      } else {
        _errorMessage = context.tr('auth_email_still_unverified');
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final authCtrl = ref.read(authStateProvider.notifier);
    final sandboxCode = authCtrl.getOfflineSandboxVerificationCode(widget.email);

    return Scaffold(
      backgroundColor: isDark ? AppColors.backgroundDark : AppColors.backgroundLight,
      appBar: AppBar(
        leading: IconButton(
          icon: const Icon(Icons.arrow_back_ios_rounded, size: 20),
          onPressed: () {
            Navigator.of(context).pushReplacement(
              MaterialPageRoute(builder: (_) => const LoginScreen()),
            );
          },
        ),
        title: Text(context.tr('auth_verify_email_title')),
      ),
      body: SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(AppSpacing.lg),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const SizedBox(height: AppSpacing.md),
              Center(
                child: Container(
                  padding: const EdgeInsets.all(AppSpacing.lg),
                  decoration: BoxDecoration(
                    color: AppColors.primary.withOpacity(0.1),
                    shape: BoxShape.circle,
                  ),
                  child: const Icon(Icons.mark_email_unread_rounded, size: 52, color: AppColors.primary),
                ),
              ),
              const SizedBox(height: AppSpacing.lg),
              Text(
                context.tr('auth_verify_email_heading'),
                textAlign: TextAlign.center,
                style: TextStyle(
                  fontSize: 22,
                  fontWeight: FontWeight.bold,
                  color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                ),
              ),
              const SizedBox(height: AppSpacing.sm),
              Text(
                '${context.tr('auth_verify_email_subtitle')} ${widget.email}',
                textAlign: TextAlign.center,
                style: TextStyle(
                  fontSize: 14,
                  height: 1.5,
                  color: isDark ? AppColors.textSecondaryDark : AppColors.textSecondaryLight,
                ),
              ),
              const SizedBox(height: AppSpacing.xl),

              if (_errorMessage != null) ...[
                Container(
                  padding: const EdgeInsets.all(AppSpacing.md),
                  margin: const EdgeInsets.only(bottom: AppSpacing.md),
                  decoration: BoxDecoration(
                    color: AppColors.errorLight,
                    borderRadius: BorderRadius.circular(AppSpacing.radiusMd),
                    border: Border.all(color: AppColors.error.withOpacity(0.4)),
                  ),
                  child: Row(
                    children: [
                      const Icon(Icons.error_outline_rounded, color: AppColors.error),
                      const SizedBox(width: AppSpacing.sm),
                      Expanded(
                        child: Text(_errorMessage!, style: const TextStyle(color: AppColors.error, fontSize: 13)),
                      ),
                    ],
                  ),
                ),
              ],

              if (_successMessage != null) ...[
                Container(
                  padding: const EdgeInsets.all(AppSpacing.md),
                  margin: const EdgeInsets.only(bottom: AppSpacing.md),
                  decoration: BoxDecoration(
                    color: AppColors.successLight,
                    borderRadius: BorderRadius.circular(AppSpacing.radiusMd),
                    border: Border.all(color: AppColors.success.withOpacity(0.4)),
                  ),
                  child: Row(
                    children: [
                      const Icon(Icons.check_circle_outline_rounded, color: AppColors.success),
                      const SizedBox(width: AppSpacing.sm),
                      Expanded(
                        child: Text(_successMessage!, style: const TextStyle(color: AppColors.success, fontSize: 13)),
                      ),
                    ],
                  ),
                ),
              ],

              if (sandboxCode != null) ...[
                Container(
                  padding: const EdgeInsets.all(AppSpacing.md),
                  margin: const EdgeInsets.only(bottom: AppSpacing.md),
                  decoration: BoxDecoration(
                    color: AppColors.warningLight,
                    borderRadius: BorderRadius.circular(AppSpacing.radiusMd),
                    border: Border.all(color: AppColors.warning.withValues(alpha: 0.45)),
                  ),
                  child: Row(
                    children: [
                      const Icon(Icons.developer_mode_rounded, color: AppColors.warning),
                      const SizedBox(width: AppSpacing.sm),
                      Expanded(
                        child: Text(
                          '${context.tr('auth_offline_sandbox_code_notice')}: $sandboxCode',
                          style: const TextStyle(
                            color: AppColors.warning,
                            fontSize: 13,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ],

              CustomTextField(
                label: context.tr('auth_otp_code'),
                hintText: context.tr('auth_otp_hint'),
                controller: _codeController,
                keyboardType: TextInputType.number,
                prefixIcon: const Icon(Icons.verified_user_outlined, size: 20),
              ),
              const SizedBox(height: AppSpacing.lg),

              CustomButton(
                text: context.tr('auth_verify_email_btn'),
                onPressed: _handleVerify,
                isLoading: _isVerifying,
                type: ButtonType.primary,
              ),
              const SizedBox(height: AppSpacing.md),

              CustomButton(
                text: _resendCooldown > 0
                    ? '${context.tr('auth_resend_verification')} (${_resendCooldown}s)'
                    : context.tr('auth_resend_verification'),
                onPressed: _resendCooldown > 0 ? null : _handleResend,
                isLoading: _isResending,
                type: ButtonType.outline,
                icon: Icons.refresh_rounded,
              ),
              const SizedBox(height: AppSpacing.sm),

              CustomButton(
                text: context.tr('auth_check_verification_status'),
                onPressed: _handleCheckStatus,
                isLoading: _isChecking,
                type: ButtonType.text,
                icon: Icons.sync_rounded,
              ),
              const SizedBox(height: AppSpacing.lg),

              Center(
                child: TextButton(
                  onPressed: () {
                    Navigator.of(context).pushReplacement(
                      MaterialPageRoute(builder: (_) => const LoginScreen()),
                    );
                  },
                  child: Text(context.tr('auth_back_to_login')),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
