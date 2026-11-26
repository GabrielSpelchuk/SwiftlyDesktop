import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles as Role } from '../utils/roles';
import { Roles } from '../common/decorators/roles.decorator';
import { StoreProductsService, AssignProductsDto, UpdateVirtualStockDto } from './store-products.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { UseGuards } from '@nestjs/common';
import type { AuthUser } from '../common/decorators/current-user.decorator';

@ApiTags('store-products')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('store-products')
export class StoreProductsController {
  constructor(private readonly storeProductsService: StoreProductsService) {}

  @Get('assigned/:storeId')
  @Roles(Role.dropshipper, Role.admin)
  @ApiOperation({ summary: 'Товари, призначені магазину (для каталогу/вітрини)' })
  async getAssigned(
    @Param('storeId') storeId: string,
    @CurrentUser() user: AuthUser,
  ) {
    await this.storeProductsService.assertStoreAccess(storeId, user);
    return this.storeProductsService.findAssignedForStore(storeId);
  }

  @Get('available/:storeId')
  @Roles(Role.dropshipper, Role.admin)
  @ApiOperation({ summary: 'Товари, доступні для призначення магазину' })
  async getAvailable(
    @Param('storeId') storeId: string,
    @CurrentUser() user: AuthUser,
  ) {
    await this.storeProductsService.assertStoreAccess(storeId, user);
    return this.storeProductsService.getAvailableForAssignment(storeId);
  }

  @Post('assign/:storeId')
  @Roles(Role.dropshipper, Role.admin)
  @ApiOperation({ summary: 'Призначити товари магазину' })
  async assign(
    @Param('storeId') storeId: string,
    @Body() dto: AssignProductsDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.storeProductsService.assignProducts(storeId, dto, user);
  }

  @Patch('virtual-stock/:storeId/:productId')
  @Roles(Role.dropshipper, Role.admin)
  @ApiOperation({ summary: 'Оновити віртуальний залишок товару у магазині' })
  async updateVirtualStock(
    @Param('storeId') storeId: string,
    @Param('productId') productId: string,
    @Body() dto: UpdateVirtualStockDto,
    @CurrentUser() user: AuthUser,
  ) {
    await this.storeProductsService.assertStoreAccess(storeId, user);
    return this.storeProductsService.updateVirtualStock(storeId, productId, dto, user);
  }

  @Post('unassign/:storeId/:productId')
  @Roles(Role.dropshipper, Role.admin)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Приховати товар у магазині' })
  async unassign(
    @Param('storeId') storeId: string,
    @Param('productId') productId: string,
    @CurrentUser() user: AuthUser,
  ) {
    await this.storeProductsService.assertStoreAccess(storeId, user);
    await this.storeProductsService.unassignProduct(storeId, productId, user);
    return { success: true };
  }

  @Post('confirm-receipt/:storeId')
  @Roles(Role.dropshipper, Role.admin)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Підтвердити отримання товару (incomingStock -> virtualStock)' })
  async confirmReceipt(
    @Param('storeId') storeId: string,
    @Body() items: Array<{ productId: string; quantity: number }>,
    @CurrentUser() user: AuthUser,
  ) {
    await this.storeProductsService.assertStoreAccess(storeId, user);
    await this.storeProductsService.confirmReceipt(storeId, items);
    return { success: true };
  }

  @Get('reorder-alerts/:storeId')
  @Roles(Role.dropshipper, Role.admin)
  @ApiOperation({ summary: 'Отримати товари, що впали нижче reorderPoint' })
  async getReorderAlerts(
    @Param('storeId') storeId: string,
    @CurrentUser() user: AuthUser,
  ) {
    await this.storeProductsService.assertStoreAccess(storeId, user);
    return this.storeProductsService.checkReorderPoint(storeId);
  }
}