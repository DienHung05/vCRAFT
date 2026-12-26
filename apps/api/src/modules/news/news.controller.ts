import { Readable } from 'node:stream';
import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Param,
  Post,
  Put,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import {
  type ListAdminNewsQuery,
  ListAdminNewsQuerySchema,
  ListNewsQuerySchema,
  type SaveNewsRequest,
  SaveNewsRequestSchema,
} from '@vcraft/contracts';
import { type Actor, CurrentActor, Public, Roles } from '../../common/auth/auth.guard';
import type { HttpReply, HttpRequest } from '../../common/http/http-types';
import { IfMatchVersion } from '../../common/http/if-match';
import { LIVE_CHECK_MS, LIVE_HEARTBEAT_MS, liveMaxMs } from '../../common/http/live-stream';
import { withPublicCache } from '../../common/http/public-cache';
import { UuidPipe } from '../../common/pipes/uuid.pipe';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { NewsService } from './application/news.service';
import { NewsAdminService } from './application/news-admin.service';
import { NewsLive } from './application/news-live';

/** Declared before the public controller, whose `:slug` route would otherwise catch `village`. */
@Controller('news/village')
@Roles('HOUSEHOLD', 'ADMIN')
export class VillageNewsController {
  constructor(private readonly news: NewsService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  list(@CurrentActor() actor: Actor) {
    return this.news.listVillage(actor, 24);
  }

  /** Today's planned power cuts, for the Studio banner (PLAN E11). Declared before `:slug`. */
  @Get('outages')
  @Header('Cache-Control', 'private, no-store')
  outages(@CurrentActor() actor: Actor) {
    return this.news.todayOutages(actor);
  }

  @Get(':slug')
  @Header('Cache-Control', 'private, no-store')
  get(@CurrentActor() actor: Actor, @Param('slug') slug: string) {
    return this.news.getVillage(actor, slug);
  }
}

interface StreamRequest extends HttpRequest {
  readonly raw: { once(event: 'close', listener: () => void): unknown };
}

/** Tin tức công khai: không cần đăng nhập, cache ngắn hạn + ETag. */
@Controller('news')
@Public()
export class NewsController {
  constructor(
    private readonly news: NewsService,
    private readonly live: NewsLive,
  ) {}

  /** Ghim trước, rồi mới nhất trước; `?householdSlug=` lọc tin của một hộ. */
  @Get()
  async list(
    @Query(new ZodValidationPipe(ListNewsQuerySchema))
    query: ReturnType<typeof ListNewsQuerySchema.parse>,
    @Req() request: HttpRequest,
    @Res({ passthrough: true }) reply: HttpReply,
  ) {
    return withPublicCache(request, reply, await this.news.list(query));
  }

  /** SSE: says when the public list changed, so open pages update by themselves. Declared before `:slug`. */
  @Get('live')
  stream(@Req() request: StreamRequest, @Res() reply: HttpReply) {
    const aborted = new AbortController();
    request.raw.once('close', () => aborted.abort());
    const timing = { check: LIVE_CHECK_MS, heartbeat: LIVE_HEARTBEAT_MS, max: liveMaxMs() };
    return reply
      .status(200)
      .header('Content-Type', 'text/event-stream; charset=utf-8')
      .header('Cache-Control', 'no-cache, no-transform')
      .header('X-Accel-Buffering', 'no')
      .send(Readable.from(this.live.stream(aborted.signal, timing)));
  }

  /** Six months of clay, glaze and gas prices for the chart (PLAN E11). Declared before `:slug`. */
  @Get('material-prices')
  async materialPrices(@Req() request: HttpRequest, @Res({ passthrough: true }) reply: HttpReply) {
    return withPublicCache(request, reply, await this.news.materialPrices());
  }

  @Get(':slug')
  async get(
    @Param('slug') slug: string,
    @Req() request: HttpRequest,
    @Res({ passthrough: true }) reply: HttpReply,
  ) {
    return withPublicCache(request, reply, await this.news.getBySlug(slug));
  }
}

/** News management for administrators (FR-NEWS-01, 02). Every write is audited. */
@Controller('admin/news')
@Roles('ADMIN')
export class AdminNewsController {
  constructor(private readonly news: NewsAdminService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  list(@Query(new ZodValidationPipe(ListAdminNewsQuerySchema)) query: ListAdminNewsQuery) {
    return this.news.list(query);
  }

  @Get(':id')
  @Header('Cache-Control', 'private, no-store')
  get(@Param('id', new UuidPipe()) id: string) {
    return this.news.get(id);
  }

  @Post()
  create(
    @CurrentActor() actor: Actor,
    @Body(new ZodValidationPipe(SaveNewsRequestSchema)) body: SaveNewsRequest,
  ) {
    return this.news.create(actor, body);
  }

  @Put(':id')
  update(
    @CurrentActor() actor: Actor,
    @Param('id', new UuidPipe()) id: string,
    @IfMatchVersion() version: number,
    @Body(new ZodValidationPipe(SaveNewsRequestSchema)) body: SaveNewsRequest,
  ) {
    return this.news.update(actor, id, version, body);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(
    @CurrentActor() actor: Actor,
    @Param('id', new UuidPipe()) id: string,
    @IfMatchVersion() version: number,
  ) {
    return this.news.remove(actor, id, version);
  }
}
