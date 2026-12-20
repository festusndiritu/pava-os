import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { PrismaModule } from './prisma/prisma.module.js';
import { AuditModule } from './audit/audit.module.js';
import { AuthModule } from './auth/auth.module.js';
import { UsersModule } from './users/users.module.js';
import { ProductsModule } from './products/products.module.js';
import { InventoryModule } from './inventory/inventory.module.js';
import { DashboardModule } from './dashboard/dashboard.module.js';
import { SettingsModule } from './settings/settings.module.js';
import { BrandsModule } from './brands/brands.module.js';
import { CategoriesModule } from './categories/categories.module.js';
import { UnitsModule } from './units/units.module.js';
import { CustomersModule } from './customers/customers.module.js';
import { ContactsModule } from './contacts/contacts.module.js';
import { LeadsModule } from './leads/leads.module.js';
import { DocumentsModule } from './documents/documents.module.js';
import { HrModule } from './hr/hr.module.js';
import { PayrollModule } from './payroll/payroll.module.js';
import { ExpensesModule } from './expenses/expenses.module.js';
import { AnalyticsModule } from './analytics/analytics.module.js';
import { NotificationsModule } from './notifications/notifications.module.js';
import { LiveModule } from './live/live.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    PrismaModule,
    AuditModule,
    AuthModule,
    UsersModule,
    ProductsModule,
    InventoryModule,
    DashboardModule,
    SettingsModule,
    BrandsModule,
    CategoriesModule,
    UnitsModule,
    CustomersModule,
    ContactsModule,
    LeadsModule,
    DocumentsModule,
    HrModule,
    PayrollModule,
    ExpensesModule,
    AnalyticsModule,
    NotificationsModule,
    LiveModule,
  ],
})
export class AppModule {}