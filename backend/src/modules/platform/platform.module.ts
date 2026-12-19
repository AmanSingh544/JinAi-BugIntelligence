import { Global, Module } from '@nestjs/common';
import { PlatformAdminService } from './platform-admin.service';
import { PlatformAdminGuard } from './platform-admin.guard';
import { PlatformAdminsController } from './platform-admins.controller';

@Global()
@Module({
  providers: [PlatformAdminService, PlatformAdminGuard],
  controllers: [PlatformAdminsController],
  exports: [PlatformAdminService, PlatformAdminGuard],
})
export class PlatformModule {}
