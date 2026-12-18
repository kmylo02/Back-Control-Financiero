import type { Types } from 'mongoose';

/** Filas que devuelven los pipelines de agregación de totales. */

/** `$group: { _id: null, total: { $sum: '$amount' } }` */
export interface TotalRow {
  _id: null;
  total: number;
}

/** `$group: { _id: { month: { $month: '$date' } }, total }` */
export interface MonthTotalRow {
  _id: { month: number };
  total: number;
}

/** `$group: { _id: '$categoryId', total, count }` + `$lookup` de la categoría. */
export interface CategoryTotalRow {
  _id: Types.ObjectId;
  total: number;
  count: number;
  category: {
    _id: Types.ObjectId;
    name: string;
    color: string;
    icon: string;
    type: string;
  };
}
