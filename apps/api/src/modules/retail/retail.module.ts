import { Module } from '@nestjs/common';
import { MediaModule } from '../media/media.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { PaymentsModule } from '../payments/payments.module';
import { RetailExpiryService } from './application/retail-expiry.service';
import { RetailFulfilmentService } from './application/retail-fulfilment.service';
import { RetailOrdersService } from './application/retail-orders.service';
import {
  AdminRetailOrdersController,
  HouseholdRetailController,
  MyRetailOrdersController,
  RetailOrdersController,
} from './retail.controller';

/** Retail orders from the cart (ADR-0030). */
@Module({
  imports: [MediaModule, NotificationsModule, PaymentsModule],
  controllers: [
    RetailOrdersController,
    MyRetailOrdersController,
    HouseholdRetailController,
    AdminRetailOrdersController,
  ],
  providers: [RetailOrdersService, RetailFulfilmentService, RetailExpiryService],
})
export class RetailModule {}
