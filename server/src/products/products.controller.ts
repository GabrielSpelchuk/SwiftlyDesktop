import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ProductsService } from './products.service';
import { PriceImportService } from './price-import.service';
import { CreateProductDto } from './dto/create-product.dto';
import { UpdateProductDto } from './dto/update-product.dto';
import { ImportPricesDto } from './dto/import-prices.dto';
import { GetProductQueryDto } from './dto/get-product-query.dto';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Public } from '../common/decorators/public.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import type { AuthUser } from '../common/decorators/current-user.decorator';
import { Roles as Role } from '../utils/roles';

@Controller('products')
export class ProductsController {
  constructor(
    private readonly productsService: ProductsService,
    private readonly priceImportService: PriceImportService,
  ) {}

  /**
   * Публічний каталог — це вітрина магазину (за замовчуванням або того,
   * у якому обслуговується покупець). Оптові ціни й постачальник
   * показуються лише дропшиперу, постачальнику та адміну.
   */
  @Public()
  @Get()
  async findAll(
    @Query() query: GetProductQueryDto,
    @CurrentUser() user?: AuthUser,
  ) {
    const viewer = await this.productsService.viewerFor(user);
    return this.productsService.findAll(query, viewer);
  }

  @Roles(Role.supplier, Role.admin)
  @Get('my/list')
  async findMine(@CurrentUser() user: AuthUser) {
    const viewer = await this.productsService.viewerFor(user);
    return this.productsService.findBySupplier(user.id, viewer);
  }

  @Roles(Role.supplier)
  @Post('import/preview')
  @HttpCode(HttpStatus.OK)
  previewPrices(
    @Body() dto: ImportPricesDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.priceImportService.preview(user.id, dto.csv);
  }

  @Roles(Role.supplier)
  @Post('import/apply')
  @HttpCode(HttpStatus.OK)
  applyPrices(@Body() dto: ImportPricesDto, @CurrentUser() user: AuthUser) {
    return this.priceImportService.apply(user.id, dto.csv);
  }

  @Public()
  @Get(':id')
  async findOne(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user?: AuthUser,
  ) {
    const viewer = await this.productsService.viewerFor(user);
    return this.productsService.findById(id, viewer);
  }

  @Roles(Role.supplier)
  @Post()
  @HttpCode(HttpStatus.CREATED)
  async create(
    @Body() createProductDto: CreateProductDto,
    @CurrentUser() user: AuthUser,
  ) {
    const viewer = await this.productsService.viewerFor(user);
    return this.productsService.create(createProductDto, user.id, viewer);
  }

  @Roles(Role.supplier)
  @Put(':id')
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() updateProductDto: UpdateProductDto,
    @CurrentUser() user: AuthUser,
  ) {
    const viewer = await this.productsService.viewerFor(user);
    return this.productsService.update(id, user.id, updateProductDto, viewer);
  }

  @Roles(Role.supplier)
  @Patch(':id')
  async updatePartial(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() updateProductDto: UpdateProductDto,
    @CurrentUser() user: AuthUser,
  ) {
    const viewer = await this.productsService.viewerFor(user);
    return this.productsService.update(id, user.id, updateProductDto, viewer);
  }

  @Roles(Role.supplier)
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.productsService.remove(id, user.id);
  }
}
