import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles as Role } from '../utils/roles';
import { Roles } from '../common/decorators/roles.decorator';
import { OwnProductsService, CreateOwnProductDto, UpdateOwnProductDto } from './own-products.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { UseGuards } from '@nestjs/common';
import type { AuthUser } from '../common/decorators/current-user.decorator';

@ApiTags('own-products')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('own-products')
export class OwnProductsController {
  constructor(private readonly ownProductsService: OwnProductsService) {}

  @Get('store/:storeId')
  @Roles(Role.dropshipper, Role.admin)
  @ApiOperation({ summary: 'Власні товари магазину (для панелі дропшипера)' })
  async getAll(
    @Param('storeId') storeId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.ownProductsService.findAllForStore(storeId);
  }

  @Get('store/:storeId/active')
  @Roles(Role.dropshipper, Role.admin)
  @ApiOperation({ summary: 'Активні власні товари (для каталогу/вітрини)' })
  async getActive(
    @Param('storeId') storeId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.ownProductsService.findActiveForStore(storeId);
  }

  @Post('store/:storeId')
  @Roles(Role.dropshipper, Role.admin)
  @ApiOperation({ summary: 'Створити власний товар' })
  async create(
    @Param('storeId') storeId: string,
    @Body() dto: CreateOwnProductDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.ownProductsService.create(storeId, dto, user);
  }

  @Patch('store/:storeId/:productId')
  @Roles(Role.dropshipper, Role.admin)
  @ApiOperation({ summary: 'Оновити власний товар' })
  async update(
    @Param('storeId') storeId: string,
    @Param('productId') productId: string,
    @Body() dto: UpdateOwnProductDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.ownProductsService.update(storeId, productId, dto, user);
  }

  @Delete('store/:storeId/:productId')
  @Roles(Role.dropshipper, Role.admin)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Видалити власний товар (м\'яке)' })
  async remove(
    @Param('storeId') storeId: string,
    @Param('productId') productId: string,
    @CurrentUser() user: AuthUser,
  ) {
    await this.ownProductsService.remove(storeId, productId, user);
    return { success: true };
  }
}