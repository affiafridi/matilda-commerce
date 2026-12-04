import { Body, Controller, Get, HttpCode, Param, Post, Query, Res } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import {
  type IssueDocumentInput,
  documentKindSchema,
  issueDocumentSchema,
  z,
} from '@matilda/validation';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { Actor, type AdminActor, uuidPipe } from '../admin/admin-common';
import { RequirePermission } from '../iam/authorization/decorators';
import { DocumentsService } from './documents.service';

const listQuery = z.object({ orderId: z.uuid().optional(), kind: documentKindSchema.optional() });
type ListQuery = z.infer<typeof listQuery>;

/** The printable page is its own document: no scripts, nothing external, never cached. */
export function sendPrintable(res: Response, html: string): void {
  res
    .set({
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'",
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    })
    .send(html);
}

/** Invoices, receipts and credit notes for staff (Phase 6 step 6.9). */
@ApiTags('admin-documents')
@Controller({ path: 'admin/brands/:brandId', version: '1' })
export class DocumentsController {
  constructor(private readonly documents: DocumentsService) {}

  @Get('documents')
  @RequirePermission('documents.view')
  @ApiOperation({ summary: 'Issued documents within the actor scope' })
  list(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Query(new ZodValidationPipe(listQuery)) query: ListQuery,
  ) {
    return this.documents.list(actor, brandId, query);
  }

  @Get('documents/:documentId')
  @RequirePermission('documents.view')
  @ApiOperation({ summary: 'The frozen content of one document' })
  get(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Param('documentId', uuidPipe) documentId: string,
  ) {
    return this.documents.get(actor, brandId, documentId);
  }

  @Get('documents/:documentId/print')
  @RequirePermission('documents.view')
  @ApiOperation({ summary: 'The printable page (save as PDF from the browser)' })
  async print(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Param('documentId', uuidPipe) documentId: string,
    @Res() res: Response,
  ): Promise<void> {
    sendPrintable(res, await this.documents.print(actor, brandId, documentId));
  }

  @Post('orders/:orderId/documents')
  @HttpCode(201)
  @RequirePermission('documents.issue')
  @ApiOperation({
    summary: 'Issue an invoice, a receipt for a payment, or a credit note for a refund',
    description:
      'Asking again for the same invoice, payment or refund returns the document already issued.',
  })
  issue(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Param('orderId', uuidPipe) orderId: string,
    @Body(new ZodValidationPipe(issueDocumentSchema)) body: IssueDocumentInput,
  ) {
    return this.documents.issue(actor, brandId, orderId, body);
  }
}
