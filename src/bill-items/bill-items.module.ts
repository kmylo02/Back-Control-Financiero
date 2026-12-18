import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { BillItem, BillItemSchema } from './bill-item.schema';
import { BillItemsService } from './bill-items.service';
import { CategoriesModule } from '../categories/categories.module';
import { RecurringModule } from '../recurring/recurring.module';
import { BillItemsController } from './bill-items.controller';

@Module({
  imports: [
    CategoriesModule,
    RecurringModule,
    MongooseModule.forFeature([
      { name: BillItem.name, schema: BillItemSchema },
    ]),
  ],
  providers: [BillItemsService],
  controllers: [BillItemsController],
  exports: [BillItemsService],
})
export class BillItemsModule {}
