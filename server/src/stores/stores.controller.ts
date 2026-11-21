import {
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  Patch,
  Put,
} from '@nestjs/common';
import { StoresService } from './stores.service';
import { UpdateStoreDto } from './dto/update-store.dto';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import type { AuthUser } from '../common/decorators/current-user.decorator';
import { Public } from '../common/decorators/public.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { Roles as Role } from '../utils/roles';

@Controller('stores')
export class StoresController {
  constructor(private readonly storesService: StoresService) {}

  /** Налаштування власного магазину дропшипера + статистика. */
  @Roles(Role.dropshipper)
  @Get('mine')
  mine(@CurrentUser() user: AuthUser) {
    return this.storesService.findMine(user.id);
  }

  @Roles(Role.dropshipper)
  @Patch('mine')
  updateMine(@Body() dto: UpdateStoreDto, @CurrentUser() user: AuthUser) {
    return this.storesService.updateForOwner(user.id, dto);
  }

  @Roles(Role.dropshipper)
  @Put('mine')
  replaceMine(@Body() dto: UpdateStoreDto, @CurrentUser() user: AuthUser) {
    return this.storesService.updateForOwner(user.id, dto);
  }

  /** Магазин, у якому обслуговується поточний покупець. */
  @Roles(Role.customer)
  @Get('current')
  async current(@CurrentUser() user: AuthUser) {
    const store = await this.storesService.resolveForUser(user);

    if (!store) {
      throw new NotFoundException('Магазин не знайдено');
    }

    return {
      id: store.id,
      name: store.name,
      slug: store.slug,
      description: store.description,
      ownerName: store.owner?.name ?? null,
    };
  }

  @Roles(Role.admin)
  @Get()
  list() {
    return this.storesService.list();
  }

  /** Публічні дані вітрини — без націнки й власника. */
  @Public()
  @Get(':slug/public')
  async publicProfile(@Param('slug') slug: string) {
    const store = await this.storesService.findActiveBySlug(slug);

    if (!store) {
      throw new NotFoundException('Магазин не знайдено');
    }

    return {
      name: store.name,
      slug: store.slug,
      description: store.description,
      ownerName: store.owner?.name ?? null,
    };
  }
}
