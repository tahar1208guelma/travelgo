import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../../core/constants/app_colors.dart';
import '../../../../core/constants/app_spacing.dart';
import '../../../../core/localization/app_localizations.dart';
import '../../../../core/utils/validators.dart';
import '../../../../shared/widgets/custom_button.dart';
import '../../../../shared/widgets/custom_text_field.dart';
import '../controllers/auth_controller.dart';

class ForgotPasswordScreen extends ConsumerStatefulWidget {
  const ForgotPasswordScreen({super.key});

  @override
  ConsumerState<ForgotPasswordScreen> createState() => _ForgotPasswordScreenState();
}

class _ForgotPasswordScreenState extends ConsumerState<ForgotPasswordScreen> {
  final _formKey = GlobalKey<FormState>();
  final _emailController = TextEditingController();
  final _codeController = TextEditingController();
  final _newPasswordController = TextEditingController();
  final _confirmPasswordController = TextEditingController();
  bool _isLoading = false;
  bool _isSent = false;
  bool _isCompleted = false;
  bool _obscurePassword = true;
  String? _errorMessage;

  @override
  void dispose() {
    _emailController.dispose();
    _codeController.dispose();
    _newPasswordController.dispose();
    _confirmPasswordController.dispose();
    super.dispose();
  }

  Future<void> _handleSendCode() async {
    if (!_formKey.currentState!.validate()) return;
    setState(() {
      _isLoading = true;
      _errorMessage = null;
    });

    final ok = await ref.read(authStateProvider.notifier).sendPasswordReset(
      _emailController.text.trim(),
    );

    if (!mounted) return;
    setState(() {
      _isLoading = false;
      if (ok) {
        _isSent = true;
      } else {
        _errorMessage = ref.read(authStateProvider.notifier).lastErrorMessage ??
            context.tr('error_occurred');
      }
    });
  }

  Future<void> _handleConfirmReset() async {
    if (!_formKey.currentState!.validate()) return;
    setState(() {
      _isLoading = true;
      _errorMessage = null;
    });

    final ok = await ref.read(authStateProvider.notifier).confirmPasswordReset(
      _emailController.text.trim(),
      _codeController.text.trim(),
      _newPasswordController.text,
    );

    if (!mounted) return;
    setState(() {
      _isLoading = false;
      if (ok) {
        _isCompleted = true;
      } else {
        _errorMessage = ref.read(authStateProvider.notifier).lastErrorMessage ??
            context.tr('error_occurred');
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;

    return Scaffold(
      backgroundColor: isDark ? AppColors.backgroundDark : AppColors.backgroundLight,
      appBar: AppBar(
        leading: IconButton(
          icon: const Icon(Icons.arrow_back_ios_rounded, size: 20),
          onPressed: () => Navigator.of(context).pop(),
        ),
      ),
      body: SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.symmetric(horizontal: AppSpacing.lg, vertical: AppSpacing.md),
          child: Form(
            key: _formKey,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  context.tr('auth_forgot_password'),
                  style: TextStyle(
                    fontSize: 26,
                    fontWeight: FontWeight.bold,
                    color: isDark ? AppColors.textPrimaryDark : AppColors.textPrimaryLight,
                  ),
                ),
                const SizedBox(height: AppSpacing.xs),
                Text(
                  context.tr('auth_forgot_password_desc'),
                  style: TextStyle(
                    fontSize: 14,
                    color: isDark ? AppColors.textSecondaryDark : AppColors.textSecondaryLight,
                    height: 1.4,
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
                    ),
                    child: Row(
                      children: [
                        const Icon(Icons.error_outline_rounded, color: AppColors.error, size: 20),
                        const SizedBox(width: AppSpacing.sm),
                        Expanded(
                          child: Text(
                            _errorMessage!,
                            style: const TextStyle(color: AppColors.error, fontSize: 13),
                          ),
                        ),
                      ],
                    ),
                  ),
                ],

                if (_isCompleted) ...[
                  Container(
                    padding: const EdgeInsets.all(AppSpacing.md),
                    decoration: BoxDecoration(
                      color: AppColors.successLight,
                      borderRadius: BorderRadius.circular(AppSpacing.radiusMd),
                    ),
                    child: Row(
                      children: [
                        const Icon(Icons.check_circle_rounded, color: AppColors.success),
                        const SizedBox(width: AppSpacing.sm),
                        Expanded(
                          child: Text(
                            context.tr('auth_password_reset_success'),
                            style: const TextStyle(
                              color: AppColors.success,
                              fontSize: 14,
                              fontWeight: FontWeight.w500,
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: AppSpacing.xl),
                  CustomButton(
                    text: context.tr('auth_back_to_login'),
                    onPressed: () => Navigator.of(context).pop(),
                    type: ButtonType.primary,
                  ),
                ] else if (_isSent) ...[
                  Container(
                    padding: const EdgeInsets.all(AppSpacing.md),
                    margin: const EdgeInsets.only(bottom: AppSpacing.lg),
                    decoration: BoxDecoration(
                      color: AppColors.successLight,
                      borderRadius: BorderRadius.circular(AppSpacing.radiusMd),
                    ),
                    child: Row(
                      children: [
                        const Icon(Icons.mark_email_read_outlined, color: AppColors.success),
                        const SizedBox(width: AppSpacing.sm),
                        Expanded(
                          child: Text(
                            '${context.tr('auth_reset_code_sent_to')} ${_emailController.text.trim()}',
                            style: const TextStyle(
                              color: AppColors.success,
                              fontSize: 13,
                              fontWeight: FontWeight.w500,
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                  CustomTextField(
                    label: context.tr('auth_reset_code'),
                    hintText: context.tr('auth_otp_hint'),
                    controller: _codeController,
                    keyboardType: TextInputType.number,
                    prefixIcon: const Icon(Icons.verified_user_outlined, size: 20),
                    validator: (val) => AppValidators.validateRequired(
                      val,
                      context.tr('auth_verify_code_invalid'),
                    ),
                  ),
                  const SizedBox(height: AppSpacing.md),
                  CustomTextField(
                    label: context.tr('auth_new_password'),
                    hintText: '••••••••',
                    controller: _newPasswordController,
                    obscureText: _obscurePassword,
                    prefixIcon: const Icon(Icons.lock_outline_rounded, size: 20),
                    suffixIcon: IconButton(
                      icon: Icon(
                        _obscurePassword ? Icons.visibility_outlined : Icons.visibility_off_outlined,
                        size: 20,
                      ),
                      onPressed: () => setState(() => _obscurePassword = !_obscurePassword),
                    ),
                    validator: (value) => AppValidators.validatePassword(
                      value,
                      requiredMsg: context.tr('validation_required'),
                      minLengthMsg: context.tr('validation_password_too_short'),
                    ),
                  ),
                  const SizedBox(height: AppSpacing.md),
                  CustomTextField(
                    label: context.tr('auth_confirm_password'),
                    hintText: '••••••••',
                    controller: _confirmPasswordController,
                    obscureText: _obscurePassword,
                    prefixIcon: const Icon(Icons.lock_outline_rounded, size: 20),
                    validator: (value) => AppValidators.validateConfirmPassword(
                      value,
                      _newPasswordController.text,
                      matchMsg: context.tr('validation_passwords_not_match'),
                    ),
                  ),
                  const SizedBox(height: AppSpacing.xl),
                  CustomButton(
                    text: context.tr('auth_confirm_reset_btn'),
                    onPressed: _handleConfirmReset,
                    isLoading: _isLoading,
                    type: ButtonType.primary,
                  ),
                  const SizedBox(height: AppSpacing.sm),
                  Center(
                    child: TextButton(
                      onPressed: _isLoading ? null : _handleSendCode,
                      child: Text(context.tr('auth_resend_verification')),
                    ),
                  ),
                ] else ...[
                  CustomTextField(
                    label: context.tr('auth_email'),
                    hintText: 'name@example.com',
                    controller: _emailController,
                    keyboardType: TextInputType.emailAddress,
                    prefixIcon: const Icon(Icons.email_outlined, size: 20),
                    validator: (value) => AppValidators.validateEmail(
                      value,
                      requiredMsg: context.tr('validation_required'),
                      invalidMsg: context.tr('validation_invalid_email'),
                    ),
                  ),
                  const SizedBox(height: AppSpacing.xl),
                  CustomButton(
                    text: context.tr('auth_send_reset_link'),
                    onPressed: _handleSendCode,
                    isLoading: _isLoading,
                    type: ButtonType.primary,
                  ),
                ],
              ],
            ),
          ),
        ),
      ),
    );
  }
}
