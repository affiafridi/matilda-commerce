import { Module } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { RequestContextModule } from './common/context/request-context.module';
import { AllExceptionsFilter } from './common/errors/all-exceptions.filter';
import { AppLoggingModule } from './common/logging/logging.module';
import { MailModule } from './common/mail/mail.module';
import { SecurityModule } from './common/security/security.module';
import { AppConfigModule } from './config/config.module';
import { DatabaseModule } from './database/database.module';
import { HealthModule } from './modules/health/health.module';
import { AuditModule } from './modules/audit/audit.module';
import { IamModule } from './modules/iam/iam.module';
import { FeaturesModule } from './modules/features/features.module';
import { ReviewsModule } from './modules/reviews/reviews.module';
import { CustomerAddressesModule } from './modules/customer-addresses/customer-addresses.module';
import { CustomerAuthModule } from './modules/customer-auth/customer-auth.module';
import { AdminModule } from './modules/admin/admin.module';
import { StaffAuthModule } from './modules/staff-auth/staff-auth.module';
import { TenancyModule } from './modules/tenancy/tenancy.module';
import { CatalogModule } from './modules/catalog/catalog.module';
import { AvailabilityModule } from './modules/availability/availability.module';
import { DeliveryModule } from './modules/delivery/delivery.module';
import { InventoryModule } from './modules/inventory/inventory.module';
import { JobsModule } from './modules/jobs/jobs.module';
import { CartsModule } from './modules/carts/carts.module';
import { CheckoutModule } from './modules/checkout/checkout.module';
import { PricingModule } from './modules/pricing/pricing.module';
import { OrdersModule } from './modules/orders/orders.module';
import { PaymentsModule } from './modules/payments/payments.module';
import { PromotionsModule } from './modules/promotions/promotions.module';
import { ProductionModule } from './modules/production/production.module';
import { RefundsModule } from './modules/refunds/refunds.module';
import { DocumentsModule } from './modules/documents/documents.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { ContentModule } from './modules/content/content.module';
import { SeoModule } from './modules/seo/seo.module';
import { TrackingModule } from './modules/tracking/tracking.module';
import { MarketingModule } from './modules/marketing/marketing.module';
import { StaffCustomersModule } from './modules/customers/customers.module';
import { FinanceModule } from './modules/finance/finance.module';
import { CashModule } from './modules/finance/cash.module';
import { ReportsModule } from './modules/reports/reports.module';

@Module({
  imports: [
    AppConfigModule,
    AppLoggingModule,
    RequestContextModule,
    SecurityModule,
    MailModule,
    DatabaseModule,
    HealthModule,
    TenancyModule,
    AuditModule,
    StaffAuthModule,
    AdminModule,
    CustomerAuthModule,
    CustomerAddressesModule,
    ReviewsModule,
    FeaturesModule,
    IamModule,
    CatalogModule,
    JobsModule,
    InventoryModule,
    DeliveryModule,
    AvailabilityModule,
    PricingModule,
    CartsModule,
    CheckoutModule,
    PromotionsModule,
    OrdersModule,
    PaymentsModule,
    ProductionModule,
    RefundsModule,
    DocumentsModule,
    NotificationsModule,
    StaffCustomersModule,
    ContentModule,
    SeoModule,
    TrackingModule,
    MarketingModule,
    FinanceModule,
    CashModule,
    ReportsModule,
  ],
  providers: [{ provide: APP_FILTER, useClass: AllExceptionsFilter }],
})
export class AppModule {}
