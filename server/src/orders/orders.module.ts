import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { OrdersController } from './orders.controller';
import { OrdersService } from './orders.service';
import { Order } from './entities/order.entity';
import { OrderItem } from '../order-items/entities/order-item.entity';
import { User } from '../users/entities/user.entity';
import { MailModule } from '../mail/mail.module';
import { StoresModule } from '../stores/stores.module';
import { StoreProductsModule } from '../store-products/store-products.module';
import { OwnProductsModule } from '../own-products/own-products.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([Order, OrderItem, User]),
    MailModule,
    StoresModule,
    StoreProductsModule,
    OwnProductsModule,
  ],
  controllers: [OrdersController],
  providers: [OrdersService],
  exports: [OrdersService],
})
export class OrdersModule {}
