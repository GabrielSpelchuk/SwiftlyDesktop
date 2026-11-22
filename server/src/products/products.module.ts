import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ProductsController } from './products.controller';
import { ProductsService } from './products.service';
import { PriceImportService } from './price-import.service';
import { Product } from './entities/product.entity';
import { CartItem } from '../carts/entities/cart-item.entity';
import { StoresModule } from '../stores/stores.module';
import { StoreProductsModule } from '../store-products/store-products.module';
import { OwnProductsModule } from '../own-products/own-products.module';

@Module({
  imports: [TypeOrmModule.forFeature([Product, CartItem]), StoresModule, StoreProductsModule, OwnProductsModule],
  controllers: [ProductsController],
  providers: [ProductsService, PriceImportService],
  exports: [ProductsService],
})
export class ProductsModule {}