import {
  Body,
  Controller,
  Get,
  Header,
  Headers,
  HttpCode,
  Param,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import {
  type AdminRetailOrderListQuery,
  AdminRetailOrderListQuerySchema,
  type AdvanceParcelRequest,
  AdvanceParcelRequestSchema,
  type CreateRetailOrderInput,
  CreateRetailOrderRequestSchema,
  type HouseholdParcelListQuery,
  HouseholdParcelListQuerySchema,
  normalizePhone,
  type PayRetailOrderRequest,
  PayRetailOrderRequestSchema,
  type RefundRetailOrderRequest,
  RefundRetailOrderRequestSchema,
  type RetailOrderListQuery,
  RetailOrderListQuerySchema,
} from '@vcraft/contracts';
import { isRetailOrderCode } from '@vcraft/domain';
import { type Actor, CurrentActor, Public, Roles } from '../../common/auth/auth.guard';
import { AuthRateLimit } from '../../common/auth/auth-rate-limit';
import { notFound } from '../../common/errors/app-error';
import { IfMatchVersion } from '../../common/http/if-match';
import { UuidPipe } from '../../common/pipes/uuid.pipe';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { RetailFulfilmentService } from './application/retail-fulfilment.service';
import { RetailOrdersService } from './application/retail-orders.service';

/** An order code on the URL; anything else is a 404. */
class OrderCodePipe {
  transform(value: string): string {
    if (!isRetailOrderCode(value)) throw notFound();
    return value;
  }
}

/** The secret of the receipt link, or the phone number of the order. Kept out of URLs, so out of access logs. */
const ORDER_KEY_HEADER = 'x-order-key';
const cleanKey = (value: string | undefined) => value?.trim().slice(0, 100) || null;

/**
 * Buying from the cart (ADR-0030), open to guests. Creating is limited per phone number; reading, paying and
 * cancelling need the account that ordered, the browser's secret or the order's phone number.
 */
@Controller('retail-orders')
@Public()
export class RetailOrdersController {
  constructor(
    private readonly orders: RetailOrdersService,
    private readonly limits: AuthRateLimit,
  ) {}

  @Get('options')
  options() {
    return this.orders.options();
  }

  @Post()
  @Header('Cache-Control', 'private, no-store')
  async create(
    @CurrentActor() actor: Actor | null,
    @Body(new ZodValidationPipe(CreateRetailOrderRequestSchema)) body: CreateRetailOrderInput,
    @Req() request: { ip?: string },
  ) {
    const ip = request.ip ?? '127.0.0.1';
    await this.limits.check(ip, 'checkout', normalizePhone(body.contact.phone));
    return this.orders.create(actor, body, ip);
  }

  @Get(':code')
  @Header('Cache-Control', 'private, no-store')
  async view(
    @CurrentActor() actor: Actor | null,
    @Param('code', new OrderCodePipe()) code: string,
    @Headers(ORDER_KEY_HEADER) key: string | undefined,
    @Req() request: { ip?: string },
  ) {
    await this.limits.check(request.ip ?? '127.0.0.1', 'order-access', code);
    return this.orders.view(actor, code, cleanKey(key));
  }

  @Post(':code/pay')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  async pay(
    @CurrentActor() actor: Actor | null,
    @Param('code', new OrderCodePipe()) code: string,
    @Headers(ORDER_KEY_HEADER) key: string | undefined,
    @Body(new ZodValidationPipe(PayRetailOrderRequestSchema)) body: PayRetailOrderRequest,
    @Req() request: { ip?: string },
  ) {
    const ip = request.ip ?? '127.0.0.1';
    await this.limits.check(ip, 'order-access', code);
    return this.orders.pay(actor, code, cleanKey(key), body.method, ip);
  }

  @Post(':code/cancel')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  async cancel(
    @CurrentActor() actor: Actor | null,
    @Param('code', new OrderCodePipe()) code: string,
    @Headers(ORDER_KEY_HEADER) key: string | undefined,
    @Req() request: { ip?: string },
  ) {
    await this.limits.check(request.ip ?? '127.0.0.1', 'order-access', code);
    return this.orders.cancel(actor, code, cleanKey(key));
  }
}

/** The signed-in account's own retail orders. */
@Controller('me/retail-orders')
@Roles('BUYER', 'HOUSEHOLD', 'ADMIN')
export class MyRetailOrdersController {
  constructor(private readonly orders: RetailOrdersService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  list(
    @CurrentActor() actor: Actor,
    @Query(new ZodValidationPipe(RetailOrderListQuerySchema)) query: RetailOrderListQuery,
  ) {
    return this.orders.mine(actor, query);
  }
}

/** The household packs and ships its parcels. */
@Controller('me/household/retail-parcels')
@Roles('HOUSEHOLD')
export class HouseholdRetailController {
  constructor(private readonly fulfilment: RetailFulfilmentService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  list(
    @CurrentActor() actor: Actor,
    @Query(new ZodValidationPipe(HouseholdParcelListQuerySchema)) query: HouseholdParcelListQuery,
  ) {
    return this.fulfilment.list(actor, query);
  }

  @Post(':id/advance')
  @HttpCode(200)
  advance(
    @CurrentActor() actor: Actor,
    @Param('id', new UuidPipe()) id: string,
    @IfMatchVersion() version: number,
    @Body(new ZodValidationPipe(AdvanceParcelRequestSchema)) body: AdvanceParcelRequest,
  ) {
    return this.fulfilment.advance(actor, id, version, body);
  }
}

/** The village administration sees every retail order and records refunds made by hand. */
@Controller('admin/retail-orders')
@Roles('ADMIN')
export class AdminRetailOrdersController {
  constructor(private readonly orders: RetailOrdersService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  list(
    @Query(new ZodValidationPipe(AdminRetailOrderListQuerySchema)) query: AdminRetailOrderListQuery,
  ) {
    return this.orders.adminList(query);
  }

  @Post(':id/refund')
  @HttpCode(204)
  async refund(
    @CurrentActor() actor: Actor,
    @Param('id', new UuidPipe()) id: string,
    @Body(new ZodValidationPipe(RefundRetailOrderRequestSchema)) body: RefundRetailOrderRequest,
  ): Promise<void> {
    await this.orders.refund(actor, id, body.note);
  }
}
