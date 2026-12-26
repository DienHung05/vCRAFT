import { type EntityManager, LockMode, MikroORM } from '@mikro-orm/core';
import { Injectable } from '@nestjs/common';
import type {
  AdvanceParcelRequest,
  HouseholdParcelDto,
  HouseholdParcelListQuery,
  HouseholdParcelPageDto,
} from '@vcraft/contracts';
import { Household, RetailParcel } from '@vcraft/database';
import { retailParcelTransition } from '@vcraft/domain';
import type { Actor } from '../../../common/auth/auth.guard';
import { assertVersion, unwrap } from '../../../common/domain/unwrap';
import { notFound } from '../../../common/errors/app-error';
import { MediaService } from '../../media/application/media.service';
import { NotificationPublisher } from '../../notifications/application/notification-publisher';
import { RetailSettlementService } from '../../payments/application/retail-settlement.service';
import { decodeCursor, encodeCursor } from './cursor';
import { RetailOrdersService } from './retail-orders.service';
import { toHouseholdParcelDtos } from './retail-view';

/** The household's side of retail orders (ADR-0030): what to pack, and each step until delivery. */
@Injectable()
export class RetailFulfilmentService {
  constructor(
    private readonly orm: MikroORM,
    private readonly media: MediaService,
    private readonly orders: RetailOrdersService,
    private readonly settlement: RetailSettlementService,
    private readonly publisher: NotificationPublisher,
  ) {}

  async list(actor: Actor, query: HouseholdParcelListQuery): Promise<HouseholdParcelPageDto> {
    const em = this.orm.em.fork();
    const household = await this.household(em, actor);
    const where: Record<string, unknown>[] = [
      {
        household: household.id,
        status:
          query.state === 'open'
            ? { $in: ['NEW', 'PREPARING', 'SHIPPED'] }
            : { $in: ['DELIVERED', 'CANCELLED'] },
        // Unpaid online orders never concern the household.
        order: { placedAt: { $ne: null } },
      },
    ];
    if (query.cursor) {
      const cursor = decodeCursor(query.cursor);
      const at = new Date(cursor.t);
      where.push({ $or: [{ createdAt: { $lt: at } }, { createdAt: at, id: { $lt: cursor.id } }] });
    }
    const rows = await em.find(
      RetailParcel,
      { $and: where },
      {
        populate: ['order'],
        orderBy: { createdAt: 'desc', id: 'desc' },
        limit: query.limit + 1,
      },
    );
    const page = rows.slice(0, query.limit);
    return {
      data: await toHouseholdParcelDtos(em, this.media, page),
      nextCursor: rows.length > query.limit ? encodeCursor(page.at(-1)) : null,
    };
  }

  /** Accept, ship, deliver or cancel. A cancelled parcel gives its pieces back and, if paid, its money. */
  async advance(
    actor: Actor,
    parcelId: string,
    version: number,
    input: AdvanceParcelRequest,
  ): Promise<HouseholdParcelDto> {
    await this.orm.em.fork().transactional(async (em) => {
      const household = await this.household(em, actor);
      const found = await em.findOne(RetailParcel, {
        id: parcelId,
        household: household.id,
        order: { placedAt: { $ne: null } },
      });
      if (!found) throw notFound();
      const order = await this.settlement.lockOrder(em, found.order.id);
      const parcel = await em.findOneOrFail(
        RetailParcel,
        { id: parcelId },
        { lockMode: LockMode.PESSIMISTIC_WRITE, refresh: true },
      );
      assertVersion(parcel, version);
      parcel.status = unwrap(
        retailParcelTransition(parcel.status, input.event, {
          actor: 'HOUSEHOLD',
          reason: input.event === 'CANCEL' ? input.reason : undefined,
        }),
      );
      const now = new Date();
      switch (input.event) {
        case 'ACCEPT':
          parcel.acceptedAt = now;
          break;
        case 'SHIP':
          parcel.shippedAt = now;
          parcel.shippingNote = input.shippingNote || null;
          break;
        case 'DELIVER':
          parcel.deliveredAt = now;
          break;
        case 'CANCEL': {
          parcel.cancelledAt = now;
          parcel.cancelReason = input.reason;
          await this.settlement.release(em, [parcel], true);
          await this.orders.oweBack(em, order, [parcel]);
          const others = await em.find(RetailParcel, { order, id: { $ne: parcel.id } });
          if (others.every((other) => other.status === 'CANCELLED')) {
            order.status = 'CANCELLED';
            order.cancelledAt = now;
            order.cancelReason = input.reason;
          }
          break;
        }
      }
      this.publisher.publish(em, {
        type: input.event === 'CANCEL' ? 'RETAIL_ORDER_CANCELLED' : 'RETAIL_PARCEL_UPDATED',
        subjectId: order.id,
        actorId: actor.id,
        recipientIds: [order.buyerId],
      });
    });
    const em = this.orm.em.fork();
    const parcel = await em.findOneOrFail(RetailParcel, { id: parcelId }, { populate: ['order'] });
    const [dto] = await toHouseholdParcelDtos(em, this.media, [parcel]);
    return dto as HouseholdParcelDto;
  }

  private async household(em: EntityManager, actor: Actor): Promise<Household> {
    const household = await em.findOne(Household, { representative: actor.id });
    if (!household) throw notFound();
    return household;
  }
}
