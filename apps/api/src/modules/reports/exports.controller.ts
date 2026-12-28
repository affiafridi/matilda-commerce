import { Body, Controller, Get, Param, Post, Res, StreamableFile } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import {
  type ExportRequest,
  type OrderListExportRequest,
  exportRequestSchema,
  orderListExportSchema,
} from '@matilda/validation';
import { ApiException } from '../../common/errors/api-exception';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { Actor, type AdminActor, uuidPipe } from '../admin/admin-common';
import { AuthenticatedStaff, RequirePermission } from '../iam/authorization/decorators';
import { ExportsService } from './exports.service';

/**
 * CSV exports (Phase 9 step 9.9, D9-07). Asking for a report or money record export needs
 * `finance.export`, the order list `orders.export`; both are sensitive, so the guard asks for a
 * fresh two-factor confirmation. Listing and downloading are for the person who asked.
 */
@ApiTags('admin-exports')
@Controller({ path: 'admin/brands/:brandId/exports', version: '1' })
export class ExportsController {
  constructor(private readonly exports: ExportsService) {}

  @Post()
  @RequirePermission('finance.export')
  @ApiOperation({ summary: 'Export a report or the money record as CSV' })
  request(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Body(new ZodValidationPipe(exportRequestSchema)) body: ExportRequest,
  ) {
    if (body.kind === 'order-list') {
      throw new ApiException(422, 'VALIDATION_FAILED', 'Export the order list from its own route', [
        { path: 'kind', message: 'Use the order list export' },
      ]);
    }
    return this.exports.request(actor, brandId, body);
  }

  @Post('orders')
  @RequirePermission('orders.export')
  @ApiOperation({ summary: 'Export the order list as CSV' })
  orderList(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Body(new ZodValidationPipe(orderListExportSchema)) body: OrderListExportRequest,
  ) {
    return this.exports.request(actor, brandId, { kind: 'order-list', ...body });
  }

  @Get()
  @AuthenticatedStaff()
  @ApiOperation({ summary: 'Your exports of this brand, newest first' })
  list(@Actor() actor: AdminActor, @Param('brandId', uuidPipe) brandId: string) {
    return this.exports.list(actor, brandId);
  }

  @Get(':exportId/file')
  @AuthenticatedStaff()
  @ApiOperation({ summary: 'Download a ready export (yours, within 24 hours)' })
  async download(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Param('exportId', uuidPipe) exportId: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const file = await this.exports.download(actor, brandId, exportId);
    res.set({
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${file.filename}"`,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    return new StreamableFile(file.data);
  }
}
