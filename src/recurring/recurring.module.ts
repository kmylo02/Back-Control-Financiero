import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { Recurring, RecurringSchema } from './recurring.schema';
import { Expense, ExpenseSchema } from '../expenses/expense.schema';
import { Income, IncomeSchema } from '../incomes/income.schema';
import { BillItem, BillItemSchema } from '../bill-items/bill-item.schema';
import {
  Notification,
  NotificationSchema,
} from '../notifications/notification.schema';
import {
  NotificationPreference,
  NotificationPreferenceSchema,
} from '../notifications/notification-preference.schema';
import { CategoriesModule } from '../categories/categories.module';
import { RecurringService } from './recurring.service';
import { RecurringController } from './recurring.controller';

@Module({
  imports: [
    CategoriesModule,
    MongooseModule.forFeature([
      { name: Recurring.name, schema: RecurringSchema },
      { name: Expense.name, schema: ExpenseSchema },
      { name: Income.name, schema: IncomeSchema },
      { name: BillItem.name, schema: BillItemSchema },
      { name: Notification.name, schema: NotificationSchema },
      {
        name: NotificationPreference.name,
        schema: NotificationPreferenceSchema,
      },
    ]),
  ],
  providers: [RecurringService],
  controllers: [RecurringController],
  exports: [RecurringService],
})
export class RecurringModule {}
