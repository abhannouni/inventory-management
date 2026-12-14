import { Injectable, Logger } from '@nestjs/common';
import {
  NotificationType,
  Prisma,
  User,
  UserRole,
  VisitStatus,
} from '@prisma/client';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { visibleStoresWhere } from '../stores/store-scope';

/** Consecutive out-of-stock audits after which a product is flagged. */
export const REPEAT_STOCKOUT_THRESHOLD = 2;

/** How many product names a notification spells out before "+N". */
const MAX_NAMED_PRODUCTS = 3;

export interface RepeatStockout {
  store_id: string;
  store_name: string;
  store_city: string | null;
  product_id: string;
  product_name: string;
  product_sku: string;
  /** Number of consecutive out-of-stock audits, counted back from the latest. */
  streak: number;
  /** First audit of the current streak. */
  since: Date;
  last_audit_at: Date;
  last_visit_id: string;
}

/**
 * A product found out of stock on several audits in a row at the same store.
 *
 * "In a row" follows the product, not the visit: visits that didn't audit the
 * product (a supervisor spot-check has no product audit) are skipped, and it
 * does not matter whether the same person did both audits. Only completed
 * visits count, since quantities can still be corrected while one is open.
 */
@Injectable()
export class RepeatStockoutsService {
  private readonly logger = new Logger(RepeatStockoutsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  /** Every ongoing repeat stockout at the stores this user may see. */
  async findAll(user: User): Promise<RepeatStockout[]> {
    const stores = await this.prisma.store.findMany({
      where: {
        AND: [
          { is_active: true },
          await visibleStoresWhere(this.prisma as never, user),
        ],
      },
      select: { id: true },
    });
    return this.findForStores(stores.map((s) => s.id));
  }

  /**
   * Alerts the store's people about the repeat stockouts this visit confirmed.
   * Safe to call again after an audit correction: a product is announced once
   * per visit. Never throws — a failed alert must not fail the checkout.
   */
  async notifyForVisit(visitId: string): Promise<void> {
    try {
      await this.notify(visitId);
    } catch (err) {
      this.logger.error(
        `Repeat stockout alert failed for visit ${visitId}`,
        (err as Error).stack,
      );
    }
  }

  private async notify(visitId: string) {
    const visit = await this.prisma.visit.findUnique({
      where: { id: visitId },
      select: {
        status: true,
        store: { select: { id: true, name: true, region_id: true } },
      },
    });
    if (!visit || visit.status !== VisitStatus.completed) return;

    // Correcting an older visit is not news: only streaks ending on this one.
    const confirmed = (await this.findForStores([visit.store.id])).filter(
      (r) => r.last_visit_id === visitId,
    );
    if (!confirmed.length) return;

    const sent = await this.prisma.notification.findMany({
      where: {
        type: NotificationType.repeat_stockout,
        metadata: { path: ['visitId'], equals: visitId },
      },
      select: { metadata: true },
    });
    const announced = new Set(
      sent.flatMap(
        (n) =>
          (n.metadata as { productIds?: string[] } | null)?.productIds ?? [],
      ),
    );
    const fresh = confirmed.filter((r) => !announced.has(r.product_id));
    if (!fresh.length) return;

    const named = fresh.slice(0, MAX_NAMED_PRODUCTS).map((r) => r.product_name);
    const extra = fresh.length - named.length;
    const products = named.join(', ') + (extra > 0 ? ` +${extra}` : '');

    const notification = {
      type: NotificationType.repeat_stockout,
      title: `Repeated stockout at ${visit.store.name}`,
      body: `${products} — out of stock on at least ${REPEAT_STOCKOUT_THRESHOLD} audits in a row.`,
      metadata: {
        visitId,
        storeId: visit.store.id,
        storeName: visit.store.name,
        products,
        productIds: fresh.map((r) => r.product_id),
      } as Prisma.InputJsonValue,
    };

    const { withAccess, withoutAccess } = await this.recipients(visit.store);
    await this.notifications.createForUsers(withAccess, {
      ...notification,
      link: `/stores/${visit.store.id}`,
    });
    // A supervisor who isn't assigned to the store can't open its page.
    await this.notifications.createForUsers(withoutAccess, notification);
  }

  /**
   * Who answers for a store: everyone assigned to it, the supervisors of the
   * assigned merchandisers, and the admins who cover it through their region
   * (an admin with explicit assignments is limited to those — see store-scope).
   */
  private async recipients(store: { id: string; region_id: string | null }) {
    const assigned = await this.prisma.user.findMany({
      where: { is_active: true, userStores: { some: { store_id: store.id } } },
      select: {
        id: true,
        supervisor: { select: { id: true, is_active: true } },
      },
    });
    const regionAdmins = store.region_id
      ? await this.prisma.user.findMany({
          where: {
            is_active: true,
            role: UserRole.admin,
            region_id: store.region_id,
            userStores: { none: {} },
          },
          select: { id: true },
        })
      : [];

    const withAccess = new Set([...assigned, ...regionAdmins].map((u) => u.id));
    const withoutAccess = new Set(
      assigned
        .filter(
          (u) => u.supervisor?.is_active && !withAccess.has(u.supervisor.id),
        )
        .map((u) => u.supervisor!.id),
    );
    return { withAccess: [...withAccess], withoutAccess: [...withoutAccess] };
  }

  /**
   * `breaks` counts the audits that were *not* out of stock from the latest
   * one back, so the rows still at zero are exactly the current streak.
   * Products no longer sold at the store are left out, or their alert would
   * never clear.
   */
  private async findForStores(storeIds: string[]): Promise<RepeatStockout[]> {
    if (!storeIds.length) return [];
    return this.prisma.$queryRaw<RepeatStockout[]>`
      SELECT
        s.id AS store_id, s.name AS store_name, s.city AS store_city,
        p.id AS product_id, p.name AS product_name, p.sku AS product_sku,
        COUNT(*)::int AS streak,
        MIN(a.checkin_time) AS since,
        MAX(a.checkin_time) AS last_audit_at,
        (ARRAY_AGG(a.visit_id ORDER BY a.checkin_time DESC, a.visit_id DESC))[1] AS last_visit_id
      FROM (
        SELECT
          v.store_id, v.id AS visit_id, v.checkin_time, ai.product_id,
          SUM(CASE WHEN ai.status = 'out_of_stock' THEN 0 ELSE 1 END) OVER (
            PARTITION BY v.store_id, ai.product_id
            ORDER BY v.checkin_time DESC, v.id DESC
            ROWS UNBOUNDED PRECEDING
          ) AS breaks
        FROM audit_items ai
        JOIN visits v ON v.id = ai.visit_id
        WHERE v.status = 'completed'
          AND v.checkin_time IS NOT NULL
          AND v.store_id = ANY(${storeIds})
      ) a
      JOIN stores s ON s.id = a.store_id
      JOIN products p ON p.id = a.product_id AND p.is_active
      JOIN product_stores ps ON ps.store_id = a.store_id AND ps.product_id = a.product_id
      WHERE a.breaks = 0
      GROUP BY s.id, p.id
      HAVING COUNT(*) >= ${REPEAT_STOCKOUT_THRESHOLD}
      ORDER BY streak DESC, last_audit_at DESC, p.name
    `;
  }
}
