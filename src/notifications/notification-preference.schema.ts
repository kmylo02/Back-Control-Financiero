import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, Types } from 'mongoose';

export type NotificationPreferenceDocument = NotificationPreference & Document;

export const DUE_DAYS_OPTIONS = [1, 3, 5] as const;
export type DueDaysBefore = (typeof DUE_DAYS_OPTIONS)[number];

export interface NotificationPrefs {
  due: boolean;
  overdue: boolean;
  budget: boolean;
  recurring: boolean;
  email: boolean;
  dueDaysBefore: DueDaysBefore;
}

/** Sin registro guardado, el usuario recibe todo en la app y nada por correo. */
export const DEFAULT_NOTIFICATION_PREFS: NotificationPrefs = {
  due: true,
  overdue: true,
  budget: true,
  recurring: true,
  email: false,
  dueDaysBefore: 3,
};

@Schema({ timestamps: true, collection: 'notificationPreferences' })
export class NotificationPreference {
  @Prop({ type: Types.ObjectId, ref: 'User', required: true, unique: true })
  userId: Types.ObjectId;

  @Prop({ default: DEFAULT_NOTIFICATION_PREFS.due })
  due: boolean;

  @Prop({ default: DEFAULT_NOTIFICATION_PREFS.overdue })
  overdue: boolean;

  @Prop({ default: DEFAULT_NOTIFICATION_PREFS.budget })
  budget: boolean;

  @Prop({ default: DEFAULT_NOTIFICATION_PREFS.recurring })
  recurring: boolean;

  @Prop({ default: DEFAULT_NOTIFICATION_PREFS.email })
  email: boolean;

  @Prop({
    type: Number,
    enum: DUE_DAYS_OPTIONS,
    default: DEFAULT_NOTIFICATION_PREFS.dueDaysBefore,
  })
  dueDaysBefore: DueDaysBefore;
}

export const NotificationPreferenceSchema = SchemaFactory.createForClass(
  NotificationPreference,
);
