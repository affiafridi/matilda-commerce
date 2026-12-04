import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  type CustomerNoteInput,
  type StaffCustomerUpdateInput,
  customerNoteSchema,
  staffCustomerUpdateSchema,
  z,
} from '@matilda/validation';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { Actor, type AdminActor, uuidPipe } from '../admin/admin-common';
import { RequirePermission } from '../iam/authorization/decorators';
import { CustomersService } from './customers.service';

const listQuery = z.object({
  q: z.string().trim().min(1).max(100).optional(),
  status: z.enum(['ACTIVE', 'SUSPENDED', 'DELETION_REQUESTED']).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});
type ListQuery = z.infer<typeof listQuery>;

/** The customer list and profile for staff (Phase 6 step 6.11). */
@ApiTags('admin-customers')
@Controller({ path: 'admin/brands/:brandId/customers', version: '1' })
export class CustomersController {
  constructor(private readonly customers: CustomersService) {}

  @Get()
  @RequirePermission('customers.view')
  @ApiOperation({ summary: 'Customers of the brand, with order counts' })
  list(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Query(new ZodValidationPipe(listQuery)) query: ListQuery,
  ) {
    return this.customers.list(actor, brandId, query);
  }

  @Get(':customerId')
  @RequirePermission('customers.view')
  @ApiOperation({ summary: 'A customer profile: details, preferences, notes and visible orders' })
  get(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Param('customerId', uuidPipe) customerId: string,
  ) {
    return this.customers.get(actor, brandId, customerId);
  }

  @Patch(':customerId')
  @RequirePermission('customers.edit')
  @ApiOperation({ summary: 'Correct name, phone or language (not the email)' })
  update(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Param('customerId', uuidPipe) customerId: string,
    @Body(new ZodValidationPipe(staffCustomerUpdateSchema)) body: StaffCustomerUpdateInput,
  ) {
    return this.customers.update(actor, brandId, customerId, body);
  }

  @Post(':customerId/notes')
  @HttpCode(201)
  @RequirePermission('customers.notes')
  @ApiOperation({ summary: 'Add an internal note to a customer' })
  addNote(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Param('customerId', uuidPipe) customerId: string,
    @Body(new ZodValidationPipe(customerNoteSchema)) body: CustomerNoteInput,
  ) {
    return this.customers.addNote(actor, brandId, customerId, body);
  }
}
