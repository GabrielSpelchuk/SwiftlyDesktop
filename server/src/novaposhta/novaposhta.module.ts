import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { NovaPoshtaCache } from './novaposhta-cache.entity';
import { NovaposhtaController } from './novaposhta.controller';
import { NovaposhtaService } from './novaposhta.service';

@Module({
  imports: [TypeOrmModule.forFeature([NovaPoshtaCache])],
  controllers: [NovaposhtaController],
  providers: [NovaposhtaService],
  exports: [NovaposhtaService],
})
export class NovaposhtaModule {}
