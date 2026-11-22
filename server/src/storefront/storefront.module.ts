import { Module } from '@nestjs/common';
import { StorefrontController } from './storefront.controller';
import { StorefrontService } from './storefront.service';
import { StoresModule } from '../stores/stores.module';
import { OrdersModule } from '../orders/orders.module';
import { NovaposhtaModule } from '../novaposhta/novaposhta.module';
import { UsersModule } from '../users/users.module';
import { MailModule } from '../mail/mail.module';
import { StoreProductsModule } from '../store-products/store-products.module';
import { OwnProductsModule } from '../own-products/own-products.module';

@Module({
  imports: [StoresModule, OrdersModule, NovaposhtaModule, UsersModule, MailModule, StoreProductsModule, OwnProductsModule],
  controllers: [StorefrontController],
  providers: [StorefrontService],
})
export class StorefrontModule {}
