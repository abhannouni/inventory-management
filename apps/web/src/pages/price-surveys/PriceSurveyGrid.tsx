import { useTranslation } from 'react-i18next';
import DataTable from '../../components/ui/DataTable';
import { handleNumberInputKeyDown } from '../../utils/numberInput';
import type { PriceSurveyItem } from '../../types';
import type { ItemFormValues } from './itemFormValues';

interface PriceSurveyGridProps {
  items: PriceSurveyItem[];
  values: Record<string, ItemFormValues>;
  onFieldChange: (itemId: string, field: keyof ItemFormValues, value: string) => void;
  editable: boolean;
}

function Cell({
  value,
  editable,
  onChange,
}: {
  value: string;
  editable: boolean;
  onChange?: (v: string) => void;
}) {
  if (!editable) return <span>{value || '—'}</span>;
  return (
    <input
      type="number"
      inputMode="decimal"
      className="form-input"
      style={{ minWidth: 90 }}
      value={value}
      onKeyDown={handleNumberInputKeyDown}
      onChange={(e) => onChange?.(e.target.value)}
    />
  );
}

export default function PriceSurveyGrid({ items, values, onFieldChange, editable }: PriceSurveyGridProps) {
  const { t } = useTranslation('priceSurveys');

  const columns = [
    {
      key: 'product',
      header: t('grid.columns.product'),
      render: (item: PriceSurveyItem) => (
        <div>
          <div style={{ fontWeight: 500 }}>{item.product?.name || '—'}</div>
          {item.product?.sku && <div style={{ fontSize: 12, color: 'var(--gray-400)' }}>{item.product.sku}</div>}
        </div>
      ),
    },
    {
      key: 'cl',
      header: t('grid.columns.cl'),
      render: (item: PriceSurveyItem) => item.product?.format || '—',
    },
    {
      key: 'price_normal',
      header: t('grid.columns.priceNormal'),
      render: (item: PriceSurveyItem) => (
        <Cell
          value={values[item.id]?.price_normal ?? ''}
          editable={editable}
          onChange={(v) => onFieldChange(item.id, 'price_normal', v)}
        />
      ),
    },
    {
      key: 'price_promo',
      header: t('grid.columns.pricePromo'),
      render: (item: PriceSurveyItem) => (
        <Cell
          value={values[item.id]?.price_promo ?? ''}
          editable={editable}
          onChange={(v) => onFieldChange(item.id, 'price_promo', v)}
        />
      ),
    },
  ];

  return (
    <DataTable columns={columns} data={items} keyExtractor={(item) => item.id} emptyMessage={t('grid.empty')} />
  );
}
