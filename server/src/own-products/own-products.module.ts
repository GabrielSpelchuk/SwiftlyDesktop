import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { OwnProduct } from './entities/own-product.entity';
import { OwnProductsService } from './own-products.service';
import { OwnProductsController } from './own-products.controller';
import { Store } from '../stores/entities/store.entity';
import { Category } from '../categories/entities/category.entity';
import { StoresModule } from '../stores/stores.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([OwnProduct, Store, Category]),
    forwardRef(() => StoresModule),
  ],
  controllers: [OwnProductsController],
  providers: [OwnProductsService],
  exports: [OwnProductsService],
})
export class OwnProductsModule {}