import { Controller, Get, Post } from '@nestjs/common';
import { StorefrontService } from './storefront.service';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import type { AuthUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { Roles as Role } from '../utils/roles';

@Roles(Role.dropshipper)
@Controller('storefront')
export class StorefrontController {
  constructor(private readonly storefrontService: StorefrontService) {}

  @Get('status')
  status(@CurrentUser() user: AuthUser) {
    return this.storefrontService.status(user.id);
  }

  @Post('start')
  start(@CurrentUser() user: AuthUser) {
    return this.storefrontService.start(user.id);
  }

  @Post('stop')
  stop(@CurrentUser() user: AuthUser) {
    return this.storefrontService.stop(user.id);
  }
}
