import type { PriceSurveyItem } from '../../types';

export interface ItemFormValues {
  price_normal: string;
  price_promo: string;
}

export const ITEM_FIELDS: (keyof ItemFormValues)[] = [
  'price_normal',
  'price_promo',
];

export function itemToFormValues(item: PriceSurveyItem): ItemFormValues {
  return {
    price_normal: item.price_normal ?? '',
    price_promo: item.price_promo ?? '',
  };
}

export function formValuesToItemPayload(id: string, values: ItemFormValues) {
  const payload: Record<string, unknown> = { id };
  for (const field of ITEM_FIELDS) {
    const raw = values[field].trim();
    payload[field] = raw === '' ? null : Number(raw);
  }
  return payload as {
    id: string;
    price_normal: number | null;
    price_promo: number | null;
  };
}
