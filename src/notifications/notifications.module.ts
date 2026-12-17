import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { Notification, NotificationSchema } from './notification.schema';
import {
  NotificationPreference,
  NotificationPreferenceSchema,
} from './notification-preference.schema';
import { BillItem, BillItemSchema } from '../bill-items/bill-item.schema';
import { Recurring, RecurringSchema } from '../recurring/recurring.schema';
import { NotificationsService } from './notifications.service';
import { NotificationsController } from './notifications.controller';
import { ReportsModule } from '../reports/reports.module';
import { UsersModule } from '../users/users.module';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Notification.name, schema: NotificationSchema },
      {
        name: NotificationPreference.name,
        schema: NotificationPreferenceSchema,
      },
      { name: BillItem.name, schema: BillItemSchema },
      { name: Recurring.name, schema: RecurringSchema },
    ]),
    ReportsModule,
    UsersModule,
  ],
  providers: [NotificationsService],
  controllers: [NotificationsController],
  exports: [NotificationsService],
})
export class NotificationsModule {}
