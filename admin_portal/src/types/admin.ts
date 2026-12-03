export type AdminSection =
  | 'overview'
  | 'users'
  | 'verification'
  | 'customers'
  | 'hotel_owners'
  | 'hotels'
  | 'flights'
  | 'bookings'
  | 'payments'
  | 'commissions'
  | 'providers'
  | 'reports'
  | 'settings'
  | 'roles'
  | 'audit_logs'
  | 'management_center';

export interface AdminUser {
  id: string;
  name: string;
  email: string;
  role: 'user' | 'partner' | 'admin' | 'super_admin';
  accountStatus: 'unverified' | 'active' | 'suspended' | 'deactivated';
  isEmailVerified: boolean;
  authProvider: string;
  linkedProviders?: string[];
  phoneNumber?: string;
  preferredLanguage?: string;
  preferredCurrency?: string;
  partnerVerificationStatus?: string;
  businessName?: string;
  propertiesCount?: number;
  createdAt: string;
  lastLoginAt?: string | null;
}

export interface OverviewResponse {
  success: boolean;
  metrics: {
    users: {
      total: number;
      verified: number;
      unverified: number;
      active: number;
      suspended: number;
      customers: number;
      hotelOwners: number;
      admins: number;
    };
    bookings: {
      total: number;
      confirmed: number;
      pending: number;
      cancelled: number;
      failed: number;
      flights: number;
      hotels: number;
    };
    financials: {
      totalRevenueUSD: number;
      totalCommissionsUSD: number;
      standardDirectFeeUSD: number;
      hotelPartnerCommissionRate: number;
    };
    hotels: {
      total: number;
      directPartnerCount: number;
      externalProviderCount: number;
      pendingApproval: number;
    };
    systemHealth: {
      gatewayStatus: string;
      operationalProviders: number;
      totalProviders: number;
      openFraudAlerts: number;
      openSupportTickets: number;
    };
  };
  recentRegistrations: AdminUser[];
  recentBookings: any[];
  providerHealth: any[];
}
