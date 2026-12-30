import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Type,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiBody, ApiTags, getSchemaPath } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PermissionsGuard } from '@/common/guards/permissions.guard';
import { RequirePermission } from '@/common/decorators/require-permission.decorator';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import type { JwtUser } from '@/common/types/jwt-user.type';
import { BatchService } from './batch.service';
import { ListBatchesQueryDto } from './dto/list-batches-query.dto';
import { CreateBatchDto } from './dto/create-batch.dto';
import { UpdateBatchDto } from './dto/update-batch.dto';
import { CloseBatchDto } from './dto/close-batch.dto';
import { AddTankToBatchDto } from './dto/add-tank-to-batch.dto';
import { UpdateAssignmentDto } from './dto/update-assignment.dto';
import { TransferBatchDto } from './dto/transfer-batch.dto';
import { ListBatchReadingsQueryDto } from './dto/list-batch-readings-query.dto';
import { ListBatchEventsQueryDto } from './dto/list-batch-events-query.dto';
import { CreateBatchEventDto } from './dto/create-batch-event.dto';
import { UpdateBatchEventDto } from './dto/update-batch-event.dto';
import {
  BatchEventListResponseDto,
  BatchEventResponseDto,
  CreateBatchEventResponseDto,
} from './dto/batch-event-response.dto';
import {
  CountUpdateEventPayloadDto,
  NoteEventPayloadDto,
  SaleEventPayloadDto,
  StageChangeEventPayloadDto,
} from './dto/batch-event-payload.dto';
import { ReadingListResponseDto } from '@/modules/reading/dto/reading-response.dto';
import { MessageResponseDto } from '@/common/swagger/message-response.dto';
import {
  ApiEnvelope,
  ApiErrors,
  ApiPaginatedEnvelope,
} from '@/common/swagger/api-envelope';
import {
  BatchDetailResponseDto,
  BatchResponseDto,
} from './dto/batch-response.dto';
import {
  ERRORS_PERMISSION,
  ERRORS_TENANT,
} from '@/common/swagger/error-sets';

const EVENT_ID_SCHEMA = {
  type: 'string',
  format: 'uuid',
  description: 'Client UUID; also the idempotency key',
};
const EVENT_OCCURRED_AT_SCHEMA = {
  type: 'string',
  format: 'date-time',
  description:
    'ISO 8601 with a time zone; not before 2020-01-01, not beyond the future tolerance and not before the batch start',
};

// One request-body variant per event type; `type` discriminates them.
function createEventBodyVariant(type: string, payload: Type<unknown>) {
  return {
    type: 'object',
    required: ['id', 'type', 'occurredAt', 'payload'],
    properties: {
      id: EVENT_ID_SCHEMA,
      type: { type: 'string', enum: [type] },
      occurredAt: EVENT_OCCURRED_AT_SCHEMA,
      payload: { $ref: getSchemaPath(payload) },
    },
  };
}

const EVENT_PAYLOAD_REFS = [
  { $ref: getSchemaPath(NoteEventPayloadDto) },
  { $ref: getSchemaPath(StageChangeEventPayloadDto) },
  { $ref: getSchemaPath(CountUpdateEventPayloadDto) },
  { $ref: getSchemaPath(SaleEventPayloadDto) },
];

@ApiBearerAuth('access-token')
@UseGuards(JwtAuthGuard)
@ApiTags('Batches')
@Controller('batches')
export class BatchController {
  constructor(private readonly batchService: BatchService) {}

  @RequirePermission('batch:read')
  @UseGuards(PermissionsGuard)
  @ApiPaginatedEnvelope(BatchResponseDto)
  @ApiErrors(...ERRORS_PERMISSION, ...ERRORS_TENANT, 'validation_failed')
  @Get()
  list(@Query() query: ListBatchesQueryDto, @CurrentUser() currentUser: JwtUser) {
    return this.batchService.list(query, currentUser);
  }

  @RequirePermission('batch:write')
  @UseGuards(PermissionsGuard)
  @ApiEnvelope(BatchDetailResponseDto, { status: 201 })
  @ApiErrors(
    ...ERRORS_PERMISSION,
    ...ERRORS_TENANT,
    'validation_failed',
    'bad_request',
    'code_taken',
    'tank_occupied',
    'tank_not_found',
  )
  @Post()
  create(@Body() dto: CreateBatchDto, @CurrentUser() currentUser: JwtUser) {
    return this.batchService.create(dto, currentUser);
  }

  @RequirePermission('batch:read')
  @UseGuards(PermissionsGuard)
  @ApiEnvelope(BatchDetailResponseDto)
  @ApiErrors(...ERRORS_PERMISSION, 'validation_failed', 'batch_not_found')
  @Get(':id')
  getOne(@Param('id') id: string, @CurrentUser() currentUser: JwtUser) {
    return this.batchService.getOne(id, currentUser);
  }

  @RequirePermission('batch:write')
  @UseGuards(PermissionsGuard)
  @ApiEnvelope(BatchDetailResponseDto)
  @ApiErrors(
    ...ERRORS_PERMISSION,
    'validation_failed',
    'bad_request',
    'batch_not_found',
    'batch_closed',
    'code_taken',
    'stale_batch',
  )
  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body() dto: UpdateBatchDto,
    @CurrentUser() currentUser: JwtUser,
  ) {
    return this.batchService.update(id, dto, currentUser);
  }

  @RequirePermission('batch:write')
  @UseGuards(PermissionsGuard)
  @ApiEnvelope(BatchDetailResponseDto)
  @ApiErrors(
    ...ERRORS_PERMISSION,
    'validation_failed',
    'batch_not_found',
    'batch_closed',
  )
  @Post(':id/close')
  close(
    @Param('id') id: string,
    @Body() dto: CloseBatchDto,
    @CurrentUser() currentUser: JwtUser,
  ) {
    return this.batchService.close(id, dto, currentUser);
  }

  @RequirePermission('batch:write')
  @UseGuards(PermissionsGuard)
  @ApiEnvelope(BatchDetailResponseDto)
  @ApiErrors(...ERRORS_PERMISSION, 'batch_not_found', 'conflict')
  @Post(':id/reopen')
  reopen(@Param('id') id: string, @CurrentUser() currentUser: JwtUser) {
    return this.batchService.reopen(id, currentUser);
  }

  @RequirePermission('batch:write')
  @UseGuards(PermissionsGuard)
  @ApiEnvelope(BatchDetailResponseDto)
  @ApiErrors(
    ...ERRORS_PERMISSION,
    'validation_failed',
    'batch_not_found',
    'batch_closed',
    'tank_not_found',
    'tank_occupied',
  )
  @Post(':id/tanks')
  addTank(
    @Param('id') id: string,
    @Body() dto: AddTankToBatchDto,
    @CurrentUser() currentUser: JwtUser,
  ) {
    return this.batchService.addTank(id, dto, currentUser);
  }

  @RequirePermission('batch:write')
  @UseGuards(PermissionsGuard)
  @ApiEnvelope(BatchDetailResponseDto)
  @ApiErrors(
    ...ERRORS_PERMISSION,
    'validation_failed',
    'bad_request',
    'batch_not_found',
    'batch_closed',
    'assignment_not_found',
    'tank_occupied',
    'stale_assignment',
  )
  @Patch(':id/assignments/:assignmentId')
  updateAssignment(
    @Param('id') id: string,
    @Param('assignmentId') assignmentId: string,
    @Body() dto: UpdateAssignmentDto,
    @CurrentUser() currentUser: JwtUser,
  ) {
    return this.batchService.updateAssignment(id, assignmentId, dto, currentUser);
  }

  @RequirePermission('batch:write')
  @UseGuards(PermissionsGuard)
  @ApiEnvelope(MessageResponseDto)
  @ApiErrors(
    ...ERRORS_PERMISSION,
    'batch_not_found',
    'batch_closed',
    'assignment_not_found',
  )
  @Delete(':id/assignments/:assignmentId')
  deleteAssignment(
    @Param('id') id: string,
    @Param('assignmentId') assignmentId: string,
    @CurrentUser() currentUser: JwtUser,
  ) {
    return this.batchService.deleteAssignment(id, assignmentId, currentUser);
  }

  @RequirePermission('batch:write')
  @UseGuards(PermissionsGuard)
  @ApiEnvelope(BatchDetailResponseDto)
  @ApiErrors(
    ...ERRORS_PERMISSION,
    'validation_failed',
    'batch_not_found',
    'batch_closed',
    'tank_not_found',
    'tank_occupied',
  )
  @Post(':id/transfer')
  transfer(
    @Param('id') id: string,
    @Body() dto: TransferBatchDto,
    @CurrentUser() currentUser: JwtUser,
  ) {
    return this.batchService.transfer(id, dto, currentUser);
  }

  @RequirePermission('batch:read')
  @UseGuards(PermissionsGuard)
  @ApiEnvelope(ReadingListResponseDto)
  @ApiErrors(...ERRORS_PERMISSION, 'validation_failed', 'batch_not_found')
  @Get(':id/readings')
  listReadings(
    @Param('id') id: string,
    @Query() query: ListBatchReadingsQueryDto,
    @CurrentUser() currentUser: JwtUser,
  ) {
    return this.batchService.listReadings(id, query, currentUser);
  }

  @RequirePermission('batch:read')
  @UseGuards(PermissionsGuard)
  @ApiEnvelope(BatchEventListResponseDto)
  @ApiErrors(...ERRORS_PERMISSION, 'validation_failed', 'batch_not_found')
  @Get(':id/events')
  listEvents(
    @Param('id') id: string,
    @Query() query: ListBatchEventsQueryDto,
    @CurrentUser() currentUser: JwtUser,
  ) {
    return this.batchService.listEvents(id, query, currentUser);
  }

  // The needed key depends on the type: sale needs batch:sale, the other
  // three batch-event:create; the service enforces the specific one.
  @RequirePermission(['batch-event:create', 'batch:sale'])
  @UseGuards(PermissionsGuard)
  @ApiEnvelope(CreateBatchEventResponseDto)
  @ApiErrors(
    ...ERRORS_PERMISSION,
    'validation_failed',
    'batch_not_found',
    'batch_closed',
    'id_conflict',
  )
  @ApiBody({
    required: true,
    schema: {
      discriminator: { propertyName: 'type' },
      oneOf: [
        createEventBodyVariant('note', NoteEventPayloadDto),
        createEventBodyVariant('stage_change', StageChangeEventPayloadDto),
        createEventBodyVariant('count_update', CountUpdateEventPayloadDto),
        createEventBodyVariant('sale', SaleEventPayloadDto),
      ],
    },
  })
  @Post(':id/events')
  createEvent(
    @Param('id') id: string,
    @Body() dto: CreateBatchEventDto,
    @CurrentUser() currentUser: JwtUser,
  ) {
    return this.batchService.createEvent(id, dto, currentUser);
  }

  @RequirePermission(['batch-event:create', 'batch:sale', 'batch:write'])
  @UseGuards(PermissionsGuard)
  @ApiEnvelope(BatchEventResponseDto)
  @ApiErrors(
    ...ERRORS_PERMISSION,
    'validation_failed',
    'bad_request',
    'batch_not_found',
    'event_not_found',
    'batch_closed',
    'not_author',
    'edit_window_closed',
    'stale_event',
  )
  @ApiBody({
    required: true,
    schema: {
      type: 'object',
      required: ['expectedUpdatedAt'],
      properties: {
        occurredAt: {
          ...EVENT_OCCURRED_AT_SCHEMA,
          description:
            'ISO 8601 with a time zone; same bounds as on create; at least one of occurredAt or payload is required',
        },
        payload: {
          description:
            'Validated against the stored type; the type can never change. Send the whole payload, not a patch',
          oneOf: EVENT_PAYLOAD_REFS,
        },
        expectedUpdatedAt: {
          type: 'string',
          format: 'date-time',
          description:
            'The updatedAt of the event as last read; a mismatch answers 409 stale_event',
        },
      },
    },
  })
  @Patch(':id/events/:eventId')
  updateEvent(
    @Param('id') id: string,
    @Param('eventId') eventId: string,
    @Body() dto: UpdateBatchEventDto,
    @CurrentUser() currentUser: JwtUser,
  ) {
    return this.batchService.updateEvent(id, eventId, dto, currentUser);
  }

  @RequirePermission(['batch-event:create', 'batch:sale', 'batch:write'])
  @UseGuards(PermissionsGuard)
  @ApiEnvelope(MessageResponseDto)
  @ApiErrors(
    ...ERRORS_PERMISSION,
    'batch_not_found',
    'event_not_found',
    'batch_closed',
    'not_author',
    'edit_window_closed',
  )
  @Delete(':id/events/:eventId')
  deleteEvent(
    @Param('id') id: string,
    @Param('eventId') eventId: string,
    @CurrentUser() currentUser: JwtUser,
  ) {
    return this.batchService.deleteEvent(id, eventId, currentUser);
  }
}
