import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  type ProductionAssignInput,
  type ProductionStatusUpdateInput,
  productionAssignSchema,
  productionStatusSchema,
  productionStatusUpdateSchema,
  z,
} from '@matilda/validation';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { Actor, type AdminActor, uuidPipe } from '../admin/admin-common';
import { RequirePermission } from '../iam/authorization/decorators';
import { ProductionService } from './production.service';

const boardQuery = z.object({
  branchId: z.uuid().optional(),
  date: z.iso.date().optional(),
  status: productionStatusSchema.optional(),
  assigneeStaffId: z.uuid().optional(),
});
type BoardQuery = z.infer<typeof boardQuery>;

/** Production board and tasks for staff (Phase 6 step 6.6). */
@ApiTags('admin-production')
@Controller({ path: 'admin/brands/:brandId/production', version: '1' })
export class ProductionController {
  constructor(private readonly production: ProductionService) {}

  @Get('board')
  @RequirePermission('production.view')
  @ApiOperation({ summary: 'Open production tasks by due time, within the actor scope' })
  board(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Query(new ZodValidationPipe(boardQuery)) query: BoardQuery,
  ) {
    return this.production.board(actor, brandId, query);
  }

  @Get('tasks/:taskId')
  @RequirePermission('production.view')
  @ApiOperation({ summary: 'One task as the baker sees it (no prices, payment or contact)' })
  get(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Param('taskId', uuidPipe) taskId: string,
  ) {
    return this.production.get(actor, brandId, taskId);
  }

  @Post('tasks/:taskId/status')
  @HttpCode(200)
  @RequirePermission('production.update')
  @ApiOperation({ summary: 'Move a task forward: preparation, quality check, ready or rework' })
  updateStatus(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Param('taskId', uuidPipe) taskId: string,
    @Body(new ZodValidationPipe(productionStatusUpdateSchema)) body: ProductionStatusUpdateInput,
  ) {
    return this.production.updateStatus(actor, brandId, taskId, body);
  }

  @Post('tasks/:taskId/assign')
  @HttpCode(200)
  @RequirePermission('production.assign')
  @ApiOperation({ summary: 'Give a task to someone, or return it to the queue' })
  assign(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Param('taskId', uuidPipe) taskId: string,
    @Body(new ZodValidationPipe(productionAssignSchema)) body: ProductionAssignInput,
  ) {
    return this.production.assign(actor, brandId, taskId, body);
  }

  @Post('orders/:orderId/plan')
  @HttpCode(200)
  @RequirePermission('production.assign')
  @ApiOperation({ summary: 'Create the missing tasks of a confirmed order' })
  plan(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Param('orderId', uuidPipe) orderId: string,
  ) {
    return this.production.plan(actor, brandId, orderId);
  }
}
