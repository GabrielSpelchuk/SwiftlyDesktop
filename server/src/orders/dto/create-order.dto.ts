import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';

export class CreateOrderItemDto {
  @IsUUID('4')
  productId!: string;

  @Type(() => Number)
  @Min(1)
  quantity!: number;
}

export class CreateOrderDto {
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  customerName!: string;

  @IsString()
  @MinLength(5)
  @MaxLength(30)
  customerPhone!: string;

  @IsString()
  @MinLength(5)
  @MaxLength(500)
  customerAddress!: string;

  @IsOptional()
  @IsIn(['novaposhta', 'manual'])
  deliveryProvider?: 'novaposhta' | 'manual';

  @IsOptional()
  @IsIn(['branch', 'postomat'])
  deliveryType?: 'branch' | 'postomat';

  @IsOptional()
  @IsUUID('all', { message: 'Некоректний ідентифікатор міста Нової Пошти' })
  deliveryCityRef?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  deliveryCity?: string;

  @IsOptional()
  @IsUUID('all', {
    message: 'Некоректний ідентифікатор відділення Нової Пошти',
  })
  deliveryWarehouseRef?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  deliveryWarehouse?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  trackingNumber?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;

  @IsArray()
  @ArrayMinSize(1, { message: 'Order must contain at least one item' })
  @ArrayMaxSize(100, { message: 'Too many items in one order' })
  @ValidateNested({ each: true })
  @Type(() => CreateOrderItemDto)
  items!: CreateOrderItemDto[];
}
