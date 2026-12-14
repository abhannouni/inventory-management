import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { AuditItemsController } from './audit-items.controller';
import { AuditItemsService } from './audit-items.service';
import { RepeatStockoutsService } from './repeat-stockouts.service';

@Module({
  imports: [AuthModule, NotificationsModule],
  controllers: [AuditItemsController],
  providers: [AuditItemsService, RepeatStockoutsService],
  exports: [AuditItemsService, RepeatStockoutsService],
})
export class AuditItemsModule {}
