import '../../domain/entities/user_entity.dart';

class UserModel extends UserEntity {
  const UserModel({
    required super.id,
    required super.name,
    required super.email,
    super.phoneNumber,
    super.profileImage,
    super.preferredLanguage,
    super.preferredCurrency,
    super.role,
    super.isGuest,
    super.isEmailVerified,
    super.accountStatus,
    super.authProvider,
    super.lastLoginAt,
    super.authToken,
    required super.createdAt,
    required super.updatedAt,
  });

  static UserRole parseRole(dynamic role) {
    if (role == null) return UserRole.user;
    if (role is UserRole) return role;
    final normalized = role.toString().toLowerCase().replaceAll('_', '').replaceAll(' ', '');
    if (normalized == 'superadmin') return UserRole.superAdmin;
    if (normalized == 'admin') return UserRole.admin;
    if (normalized == 'partner' || normalized == 'hotelowner') return UserRole.partner;
    return UserRole.user;
  }

  static AccountStatus parseAccountStatus(dynamic status) {
    if (status == null) return AccountStatus.active;
    if (status is AccountStatus) return status;
    final normalized = status.toString().toLowerCase().trim();
    if (normalized == 'unverified') return AccountStatus.unverified;
    if (normalized == 'suspended') return AccountStatus.suspended;
    if (normalized == 'deactivated') return AccountStatus.deactivated;
    return AccountStatus.active;
  }

  static AuthProviderType parseAuthProvider(dynamic provider) {
    if (provider == null) return AuthProviderType.email;
    if (provider is AuthProviderType) return provider;
    final normalized = provider.toString().toLowerCase().trim();
    if (normalized == 'google') return AuthProviderType.google;
    if (normalized == 'apple') return AuthProviderType.apple;
    if (normalized == 'phone') return AuthProviderType.phone;
    if (normalized == 'guest') return AuthProviderType.guest;
    return AuthProviderType.email;
  }

  factory UserModel.fromJson(Map<String, dynamic> json) {
    final isGuest = json['isGuest'] as bool? ?? false;
    final isVerified = json['isEmailVerified'] as bool? ?? isGuest;
    return UserModel(
      id: json['id'] as String,
      name: json['name'] as String? ?? 'User',
      email: json['email'] as String? ?? '',
      phoneNumber: json['phoneNumber'] as String?,
      profileImage: json['profileImage'] as String?,
      preferredLanguage: json['preferredLanguage'] as String? ?? 'en',
      preferredCurrency: json['preferredCurrency'] as String? ?? 'USD',
      role: parseRole(json['role']),
      isGuest: isGuest,
      isEmailVerified: isVerified,
      accountStatus: parseAccountStatus(json['accountStatus']),
      authProvider: parseAuthProvider(json['authProvider']),
      lastLoginAt: json['lastLoginAt'] != null ? DateTime.tryParse(json['lastLoginAt'] as String) : null,
      authToken: json['authToken'] as String?,
      createdAt: json['createdAt'] != null
          ? DateTime.parse(json['createdAt'] as String)
          : DateTime.now(),
      updatedAt: json['updatedAt'] != null
          ? DateTime.parse(json['updatedAt'] as String)
          : DateTime.now(),
    );
  }

  Map<String, dynamic> toJson() {
    return {
      'id': id,
      'name': name,
      'email': email,
      'phoneNumber': phoneNumber,
      'profileImage': profileImage,
      'preferredLanguage': preferredLanguage,
      'preferredCurrency': preferredCurrency,
      'role': role.name,
      'isGuest': isGuest,
      'isEmailVerified': isEmailVerified,
      'accountStatus': accountStatus.name,
      'authProvider': authProvider.name,
      'lastLoginAt': lastLoginAt?.toIso8601String(),
      'authToken': authToken,
      'createdAt': createdAt.toIso8601String(),
      'updatedAt': updatedAt.toIso8601String(),
    };
  }

  factory UserModel.fromEntity(UserEntity entity) {
    return UserModel(
      id: entity.id,
      name: entity.name,
      email: entity.email,
      phoneNumber: entity.phoneNumber,
      profileImage: entity.profileImage,
      preferredLanguage: entity.preferredLanguage,
      preferredCurrency: entity.preferredCurrency,
      role: entity.role,
      isGuest: entity.isGuest,
      isEmailVerified: entity.isEmailVerified,
      accountStatus: entity.accountStatus,
      authProvider: entity.authProvider,
      lastLoginAt: entity.lastLoginAt,
      authToken: entity.authToken,
      createdAt: entity.createdAt,
      updatedAt: entity.updatedAt,
    );
  }
}
