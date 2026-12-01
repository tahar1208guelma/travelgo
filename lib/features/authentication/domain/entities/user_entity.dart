enum UserRole {
  user,
  partner,
  admin,
  superAdmin;

  /// Semantic aliases for clean code
  static const UserRole customer = UserRole.user;
  static const UserRole hotelOwner = UserRole.partner;

  bool get isCustomer => this == UserRole.user;
  bool get isPartner => this == UserRole.partner;
  bool get isHotelOwner => this == UserRole.partner;
  bool get isAdmin => this == UserRole.admin || this == UserRole.superAdmin;
  bool get isSuperAdmin => this == UserRole.superAdmin;
}

enum AccountStatus {
  unverified,
  active,
  suspended,
  deactivated;

  bool get isActive => this == AccountStatus.active;
  bool get isUnverified => this == AccountStatus.unverified;
  bool get isSuspended => this == AccountStatus.suspended;
  bool get isDeactivated => this == AccountStatus.deactivated;
}

enum AuthProviderType {
  email,
  google,
  apple,
  phone,
  guest;

  bool get isEmail => this == AuthProviderType.email;
  bool get isGoogle => this == AuthProviderType.google;
  bool get isApple => this == AuthProviderType.apple;
  bool get isSocial => this == AuthProviderType.google || this == AuthProviderType.apple;
  bool get isPhone => this == AuthProviderType.phone;
  bool get isGuest => this == AuthProviderType.guest;
}

class UserEntity {
  final String id;
  final String name;
  final String email;
  final String? phoneNumber;
  final String? profileImage;
  final String preferredLanguage;
  final String preferredCurrency;
  final UserRole role;
  final bool isGuest;
  final bool isEmailVerified;
  final AccountStatus accountStatus;
  final AuthProviderType authProvider;
  final DateTime? lastLoginAt;
  final String? authToken;
  final DateTime createdAt;
  final DateTime updatedAt;

  const UserEntity({
    required this.id,
    required this.name,
    required this.email,
    this.phoneNumber,
    this.profileImage,
    this.preferredLanguage = 'en',
    this.preferredCurrency = 'USD',
    this.role = UserRole.user,
    this.isGuest = false,
    this.isEmailVerified = false,
    this.accountStatus = AccountStatus.active,
    this.authProvider = AuthProviderType.email,
    this.lastLoginAt,
    this.authToken,
    required this.createdAt,
    required this.updatedAt,
  });

  bool get isAdmin => role.isAdmin;
  bool get isSuperAdmin => role.isSuperAdmin;
  bool get isPartner => role.isPartner;
  bool get isHotelOwner => role.isHotelOwner;
  bool get isCustomer => role.isCustomer;

  /// Role-based access control permission checks
  bool get canManageHotels => isAdmin || isPartner;
  bool get canAccessAdminPanel => isAdmin || isSuperAdmin;
  bool get canManageCommission => isAdmin || isSuperAdmin;
  bool get canManageAdmins => isSuperAdmin;
  bool get canManageUsers => isAdmin || isSuperAdmin;
  bool get canAccessApp => accountStatus == AccountStatus.active;

  UserEntity copyWith({
    String? name,
    String? email,
    String? phoneNumber,
    String? profileImage,
    String? preferredLanguage,
    String? preferredCurrency,
    UserRole? role,
    bool? isGuest,
    bool? isEmailVerified,
    AccountStatus? accountStatus,
    AuthProviderType? authProvider,
    DateTime? lastLoginAt,
    String? authToken,
    DateTime? updatedAt,
  }) {
    return UserEntity(
      id: id,
      name: name ?? this.name,
      email: email ?? this.email,
      phoneNumber: phoneNumber ?? this.phoneNumber,
      profileImage: profileImage ?? this.profileImage,
      preferredLanguage: preferredLanguage ?? this.preferredLanguage,
      preferredCurrency: preferredCurrency ?? this.preferredCurrency,
      role: role ?? this.role,
      isGuest: isGuest ?? this.isGuest,
      isEmailVerified: isEmailVerified ?? this.isEmailVerified,
      accountStatus: accountStatus ?? this.accountStatus,
      authProvider: authProvider ?? this.authProvider,
      lastLoginAt: lastLoginAt ?? this.lastLoginAt,
      authToken: authToken ?? this.authToken,
      createdAt: createdAt,
      updatedAt: updatedAt ?? this.updatedAt,
    );
  }
}
