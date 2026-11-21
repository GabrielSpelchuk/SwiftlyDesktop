import { Controller, Get, Query } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Public } from '../common/decorators/public.decorator';
import {
  NovaposhtaService,
  type NovaPoshtaWarehouseType,
} from './novaposhta.service';

/**
 * Довідники Нової Пошти для оформлення замовлення.
 *
 * Публічні, бо ними користується і мобільна вітрина без JWT. Запити
 * проксуються через локальний сервер: ключ API не потрібен, а результат
 * кешується, щоб не вичерпати спільний ліміт Нової Пошти.
 */
@Public()
@Controller('novaposhta')
export class NovaposhtaController {
  constructor(private readonly novaposhtaService: NovaposhtaService) {}

  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @Get('cities')
  cities(@Query('q') query = '') {
    return this.novaposhtaService.searchCities(query);
  }

  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @Get('warehouses')
  warehouses(
    @Query('cityRef') cityRef = '',
    @Query('type') type = 'all',
    @Query('q') query = '',
  ) {
    const allowed: NovaPoshtaWarehouseType[] = ['branch', 'postomat', 'all'];
    const normalized = allowed.includes(type as NovaPoshtaWarehouseType)
      ? (type as NovaPoshtaWarehouseType)
      : 'all';

    return this.novaposhtaService.getWarehouses(cityRef, normalized, query);
  }
}
