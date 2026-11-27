import {
  Controller,
  Get,
  Post,
  Put,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  Headers,
  RawBody,
  Req,
  Res
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import type Stripe from 'stripe';
import { EventsService } from './events.service.js';
import { PaymentsService } from '../payments/payments.service.js';
import { CreateEventDto, UpdateEventDto, PurchaseTicketsDto, ValidateTicketDto, GenerateTicketsDto, ConfirmCheckoutDto, IssueTicketsDto, UpdateEventPostersDto, UpdateEventTicketDesignDto, RecordExternalTicketClickDto, UpdateTicketStatusDto } from './dto/index.js';
import { RequirePermission } from '../common/decorators/require-permission.decorator.js';
import { Public } from '../common/decorators/public.decorator.js';
import { PublicCache } from '../common/decorators/public-cache.decorator.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { OptionalAuth } from '../common/decorators/optional-auth.decorator.js';
import { OptionalAuthRoute } from '../common/decorators/optional-auth-route.decorator.js';
import { Permission, type TokenPayload } from '@kentslsc/shared';

@ApiTags('Events')
@Controller('events')
export class EventsController {
  constructor(
    private readonly eventsService: EventsService,
    private readonly paymentsService: PaymentsService
  ) {}

  @Get()
  @Public()
  @PublicCache()
  list(
    @Query('page') page: string,
    @Query('limit') limit: string,
    @Query('search') search?: string,
    @Query('upcoming') upcoming?: string,
    @Query('category') category?: string
  ) {
    return this.eventsService.listPublished(Number(page) || 1, Number(limit) || 20, {
      search,
      upcoming: upcoming !== 'false',
      category
    });
  }

  @Get('admin')
  @RequirePermission(Permission.MANAGE_EVENTS)
  @ApiBearerAuth()
  listAdmin(@Query('page') page: string, @Query('limit') limit: string) {
    return this.eventsService.listAll(Number(page) || 1, Number(limit) || 20);
  }

  @Get('admin/:id')
  @RequirePermission(Permission.MANAGE_EVENTS)
  @ApiBearerAuth()
  findOneAdmin(@Param('id') id: string) {
    return this.eventsService.findByIdWithTicketCountAdmin(id);
  }

  @Get(':id')
  @Public()
  findOne(@Param('id') id: string) {
    return this.eventsService.findByIdWithTicketCount(id, true);
  }

  @Post()
  @RequirePermission(Permission.MANAGE_EVENTS)
  @ApiBearerAuth()
  create(@Body() dto: CreateEventDto) {
    return this.eventsService.create(dto);
  }

  @Put(':id')
  @RequirePermission(Permission.MANAGE_EVENTS)
  @ApiBearerAuth()
  update(@Param('id') id: string, @Body() dto: UpdateEventDto) {
    return this.eventsService.update(id, dto);
  }

  @Patch(':id')
  @RequirePermission(Permission.MANAGE_EVENTS)
  @ApiBearerAuth()
  patch(@Param('id') id: string, @Body() dto: UpdateEventDto) {
    return this.eventsService.update(id, dto);
  }

  @Put(':id/posters')
  @RequirePermission(Permission.MANAGE_EVENTS)
  @ApiBearerAuth()
  updatePosters(@Param('id') id: string, @Body() dto: UpdateEventPostersDto) {
    return this.eventsService.updatePosterImages(id, dto);
  }

  @Put(':id/ticket-design')
  @RequirePermission(Permission.MANAGE_EVENTS)
  @ApiBearerAuth()
  updateTicketDesign(@Param('id') id: string, @Body() dto: UpdateEventTicketDesignDto) {
    return this.eventsService.updateTicketDesign(id, dto);
  }

  @Delete(':id')
  @RequirePermission(Permission.MANAGE_EVENTS)
  @ApiBearerAuth()
  remove(@Param('id') id: string) {
    return this.eventsService.remove(id);
  }

  @Post(':id/tickets/purchase')
  @Public()
  @OptionalAuthRoute()
  @ApiBearerAuth()
  async purchase(
    @Param('id') eventId: string,
    @Body() dto: PurchaseTicketsDto,
    @OptionalAuth() user?: TokenPayload
  ) {
    // Enforce route parameter matches body for consistency
    const body = { ...dto, eventId };
    return this.eventsService.createCheckoutSession(user?.sub ?? null, body);
  }

  @Get(':id/tickets')
  @RequirePermission(Permission.MANAGE_TICKETS)
  @ApiBearerAuth()
  listEventTickets(@Param('id') eventId: string) {
    return this.eventsService.listEventTickets(eventId);
  }

  @Get(':id/tickets/attachable-payments')
  @RequirePermission(Permission.MANAGE_TICKETS)
  @ApiBearerAuth()
  findAttachablePayments(
    @Param('id') eventId: string,
    @Query('userId') userId: string
  ) {
    return this.eventsService.findAttachablePayments(eventId, userId);
  }

  @Post(':id/tickets/generate')
  @RequirePermission(Permission.MANAGE_TICKETS)
  @ApiBearerAuth()
  generateTickets(
    @Param('id') eventId: string,
    @Body() dto: GenerateTicketsDto,
    @CurrentUser() user: TokenPayload
  ) {
    return this.eventsService.generateTickets(user.sub, eventId, dto);
  }

  @Post(':id/tickets/issue')
  @RequirePermission(Permission.MANAGE_TICKETS)
  @ApiBearerAuth()
  issueTickets(
    @Param('id') eventId: string,
    @Body() dto: IssueTicketsDto,
    @CurrentUser() user: TokenPayload
  ) {
    return this.eventsService.issueTicketsFromExistingSession(
      user.sub,
      eventId,
      dto.sessionId,
      dto.provider,
      dto.quantity ?? 1
    );
  }

  @Patch(':id/tickets/:ticketId/status')
  @RequirePermission(Permission.MANAGE_TICKETS)
  @ApiBearerAuth()
  updateTicketStatus(
    @Param('id') eventId: string,
    @Param('ticketId') ticketId: string,
    @Body() dto: UpdateTicketStatusDto
  ) {
    return this.eventsService.updateTicketStatus(eventId, ticketId, dto.status);
  }

  @Post(':id/external-ticket-click')
  @Public()
  async recordExternalTicketClick(
    @Param('id') eventId: string,
    @Body() _dto: RecordExternalTicketClickDto,
    @Req() req: Request,
    @CurrentUser() user?: TokenPayload
  ) {
    const ipAddress =
      (req.headers['x-forwarded-for'] as string | undefined)?.split(',')[0]?.trim() ||
      req.ip ||
      undefined;
    const userAgent = req.headers['user-agent'] as string | undefined;
    return this.eventsService.recordExternalTicketClick(
      eventId,
      user?.sub,
      ipAddress,
      userAgent
    );
  }

  @Post('webhook')
  @Public()
  async webhook(
    @Headers('stripe-signature') signature: string,
    @RawBody() rawBody: Buffer,
    @Res() res: Response
  ) {
    try {
      const event = await this.paymentsService.constructEvent(rawBody, signature);
      if (event.type === 'checkout.session.completed') {
        await this.eventsService.handleCheckoutCompleted(event.data.object as Stripe.Checkout.Session);
        return res.json({ received: true });
      }
      return res
        .status(501)
        .send(
          `Webhook error: event type ${event.type} is not handled by this endpoint. ` +
            'Point the Stripe dashboard webhook at /api/payments/webhook instead.'
        );
    } catch (err) {
      return res.status(400).send(`Webhook error: ${(err as Error).message}`);
    }
  }
}

@ApiTags('Tickets')
@Controller('tickets')
export class TicketsController {
  constructor(private readonly eventsService: EventsService) {}

  @Get()
  @ApiBearerAuth()
  list(@CurrentUser() user: TokenPayload) {
    return this.eventsService.getUserTickets(user.sub);
  }

  @Get(':id')
  @ApiBearerAuth()
  async findOne(@Param('id') id: string, @CurrentUser() user: TokenPayload) {
    const ticket = await this.eventsService.getTicketForUser(id, user.sub);
    const qrDataUrl = await this.eventsService.generateQrDataUrl(ticket.qrCodeValue);
    return { ...ticket, qrDataUrl };
  }

  @Post(':id/resend')
  @ApiBearerAuth()
  resend(@Param('id') id: string, @CurrentUser() user: TokenPayload) {
    return this.eventsService.resendTicketEmail(id, user.sub, user.email);
  }

  @Get('validate/:qrCodeValue')
  @RequirePermission(Permission.MANAGE_TICKETS)
  @ApiBearerAuth()
  validatePreview(@Param('qrCodeValue') qrCodeValue: string) {
    return this.eventsService.previewTicket(qrCodeValue);
  }

  @Post('validate')
  @RequirePermission(Permission.MANAGE_TICKETS)
  @ApiBearerAuth()
  validate(@Body() dto: ValidateTicketDto) {
    return this.eventsService.validateTicket(dto.qrCodeValue);
  }

  @Post('confirm-payment')
  @ApiBearerAuth()
  confirmPayment(
    @Body() dto: ConfirmCheckoutDto,
    @CurrentUser() user: TokenPayload
  ) {
    return this.eventsService.confirmCheckoutSession(dto.sessionId, dto.provider, user.sub);
  }
}
