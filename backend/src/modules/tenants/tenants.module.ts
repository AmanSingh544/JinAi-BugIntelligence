import { Module } from '@nestjs/common';
import { TenantsService } from './tenants.service';
import { TenantsController } from './tenants.controller';
import { InvitationsController } from './invitations.controller';
import { AuditModule } from '../audit/audit.module';
import { EventsModule } from '../events/events.module';
import { MailService } from '../../shared/mail/mail.service';

@Module({
  imports: [AuditModule, EventsModule],
  providers: [TenantsService, MailService],
  controllers: [TenantsController, InvitationsController],
  exports: [TenantsService],
})
export class TenantsModule {}
