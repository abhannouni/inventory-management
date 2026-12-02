import { useEffect, useState } from 'react';
import { productStoresApi } from '../api/product-stores.api';
import type { Product } from '../types';

/**
 * Products assigned to a store (via product-store assignments). Audits can only
 * record products assigned to the visited store, so pickers use this list
 * instead of the full catalogue.
 */
export function useStoreProducts(storeId: string | undefined) {
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!storeId) { setProducts([]); return; }
    let cancelled = false;
    setLoading(true);
    productStoresApi.findAll({ store_id: storeId })
      .then((rows) => {
        if (cancelled) return;
        setProducts(rows.map((r) => r.product).filter((p): p is Product => !!p));
      })
      .catch(() => { if (!cancelled) setProducts([]); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [storeId]);

  return { products, loading };
}
