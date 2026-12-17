import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { z } from '@matilda/validation';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { Actor, type AdminActor, uuidPipe } from '../admin/admin-common';
import { RequirePermission } from '../iam/authorization/decorators';
import {
  ExtrasService,
  extrasGroupBody,
  productCardsQuery,
  productOverridesBody,
  setActiveBody,
  putAssignmentsBody,
} from './extras.service';

/**
 * The extras library. Declared before the taxonomy controller in the module so `extras` is not
 * captured by its `:kind` segment. Route permissions only gate entry; the service re-checks each.
 */
@ApiTags('admin-catalog')
@Controller({ path: 'admin/brands/:brandId/catalog/extras', version: '1' })
export class AdminExtrasController {
  constructor(private readonly extras: ExtrasService) {}

  @Get()
  @RequirePermission('products.view')
  @ApiOperation({ summary: 'List the shared extras groups and where each applies' })
  list(@Actor() actor: AdminActor, @Param('brandId', uuidPipe) brandId: string) {
    return this.extras.list(actor, brandId);
  }

  @Post()
  @RequirePermission('products.edit')
  @ApiOperation({ summary: 'Create a shared extras group' })
  create(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Body(new ZodValidationPipe(extrasGroupBody)) body: z.infer<typeof extrasGroupBody>,
  ) {
    return this.extras.create(actor, brandId, body);
  }

  @Get('product-cards')
  @RequirePermission('products.view')
  @ApiOperation({ summary: 'Name, photo, variations and prices of products used as extras' })
  productCards(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Query(new ZodValidationPipe(productCardsQuery)) query: z.infer<typeof productCardsQuery>,
  ) {
    return this.extras.productCards(actor, brandId, query.ids);
  }

  @Get('product/:productId')
  @RequirePermission('products.view')
  @ApiOperation({
    summary: 'The extras one product offers, where each comes from, and the library',
  })
  forProduct(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Param('productId', uuidPipe) productId: string,
  ) {
    return this.extras.forProduct(actor, brandId, productId);
  }

  @Put('product/:productId')
  @RequirePermission('products.edit')
  @ApiOperation({ summary: 'Set the groups one product shows or hides by itself' })
  putOverrides(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Param('productId', uuidPipe) productId: string,
    @Body(new ZodValidationPipe(productOverridesBody)) body: z.infer<typeof productOverridesBody>,
  ) {
    return this.extras.putOverrides(actor, brandId, productId, body);
  }

  @Get(':id')
  @RequirePermission('products.view')
  get(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Param('id', uuidPipe) id: string,
  ) {
    return this.extras.get(actor, brandId, id);
  }

  @Put(':id')
  @RequirePermission('products.edit')
  @ApiOperation({
    summary: 'Replace a group and its items (changing prices also needs pricing.edit)',
  })
  update(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Param('id', uuidPipe) id: string,
    @Body(new ZodValidationPipe(extrasGroupBody)) body: z.infer<typeof extrasGroupBody>,
  ) {
    return this.extras.update(actor, brandId, id, body);
  }

  @Patch(':id')
  @RequirePermission('products.edit')
  @ApiOperation({ summary: 'Switch a set on or off' })
  setActive(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Param('id', uuidPipe) id: string,
    @Body(new ZodValidationPipe(setActiveBody)) body: z.infer<typeof setActiveBody>,
  ) {
    return this.extras.setActive(actor, brandId, id, body.active);
  }

  @Put(':id/assignments')
  @RequirePermission('products.edit')
  @ApiOperation({ summary: 'Replace where a group is shown or hidden' })
  putAssignments(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Param('id', uuidPipe) id: string,
    @Body(new ZodValidationPipe(putAssignmentsBody)) body: z.infer<typeof putAssignmentsBody>,
  ) {
    return this.extras.putAssignments(actor, brandId, id, body);
  }

  @Delete(':id')
  @HttpCode(200)
  @RequirePermission('products.edit')
  @ApiOperation({ summary: 'Delete a group no cart or order uses' })
  remove(
    @Actor() actor: AdminActor,
    @Param('brandId', uuidPipe) brandId: string,
    @Param('id', uuidPipe) id: string,
  ) {
    return this.extras.remove(actor, brandId, id);
  }
}
