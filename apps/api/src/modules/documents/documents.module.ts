import { Module } from '@nestjs/common';
import { IamModule } from '../iam/iam.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { DocumentsController } from './documents.controller';
import { DocumentsAccess, DocumentsService } from './documents.service';

/**
 * Invoices, receipts and credit notes (Phase 6 step 6.9, docs/PHASE-6-PLAN.md): numbered, frozen
 * snapshots with a printable page. Other modules call `DocumentsService.issue*` inside their own
 * transaction so a document exists exactly when the change it records was committed.
 */
@Module({
  imports: [IamModule, NotificationsModule],
  controllers: [DocumentsController],
  providers: [DocumentsAccess, DocumentsService],
  exports: [DocumentsService],
})
export class DocumentsModule {}
