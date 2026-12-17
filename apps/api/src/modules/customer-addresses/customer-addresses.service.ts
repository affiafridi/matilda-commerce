import { Injectable } from '@nestjs/common';
import { z } from '@matilda/validation';
import { ApiException } from '../../common/errors/api-exception';
import { PrismaService } from '../../database/prisma.service';
import { withScope } from '../../database/scope';
import type { Tx } from '../admin/brand-access';
import { notFound } from '../admin/admin-common';

const MAX_ADDRESSES = 10;

const text = (max: number) => z.string().trim().max(max);
const fields = {
  label: text(60).nullable(),
  recipientName: text(160).min(1),
  phone: text(40).min(6),
  line1: text(200).min(1),
  line2: text(200).nullable(),
  areaId: z.string().uuid(),
  city: text(80).nullable(),
  notes: text(300).nullable(),
  isDefault: z.boolean(),
};
export const addressBody = z.object({
  ...fields,
  label: fields.label.optional(),
  line2: fields.line2.optional(),
  city: fields.city.optional(),
  notes: fields.notes.optional(),
  isDefault: fields.isDefault.optional(),
});
export const addressPatch = z.object(fields).partial();
export type AddressBody = z.infer<typeof addressBody>;
export type AddressPatch = z.infer<typeof addressPatch>;

const SELECT = {
  id: true,
  label: true,
  recipientName: true,
  phone: true,
  line1: true,
  line2: true,
  areaId: true,
  city: true,
  notes: true,
  isDefault: true,
} as const;

/**
 * A signed-in customer's saved delivery addresses. Brand comes from the host and the customer from
 * the session; another customer's address is "not found", never "forbidden".
 */
@Injectable()
export class CustomerAddressesService {
  constructor(private readonly prisma: PrismaService) {}

  private scoped<T>(brandId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
    return withScope(this.prisma.client, { brandIds: [brandId] }, fn);
  }

  list(brandId: string, customerId: string) {
    return this.scoped(brandId, async (tx) => ({
      items: await tx.customerAddress.findMany({
        where: { brandId, customerId },
        orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
        select: SELECT,
      }),
    }));
  }

  /** Only an active area of a market this brand sells in can be chosen. */
  private async assertArea(tx: Tx, brandId: string, areaId: string): Promise<void> {
    const found = await tx.deliveryArea.findFirst({
      where: {
        id: areaId,
        status: 'ACTIVE',
        country: { markets: { some: { brandId, status: 'ACTIVE' } } },
      },
      select: { id: true },
    });
    if (!found) throw new ApiException(422, 'INVALID_AREA', 'Choose an emirate we deliver to.');
  }

  create(brandId: string, customerId: string, input: AddressBody) {
    return this.scoped(brandId, async (tx) => {
      await this.assertArea(tx, brandId, input.areaId);
      const existing = await tx.customerAddress.count({ where: { brandId, customerId } });
      if (existing >= MAX_ADDRESSES) {
        throw new ApiException(422, 'TOO_MANY_ADDRESSES', 'You can save up to 10 addresses.');
      }
      const makeDefault = input.isDefault === true || existing === 0;
      if (makeDefault) {
        await tx.customerAddress.updateMany({
          where: { brandId, customerId, isDefault: true },
          data: { isDefault: false },
        });
      }
      return tx.customerAddress.create({
        data: { ...input, brandId, customerId, isDefault: makeDefault },
        select: SELECT,
      });
    });
  }

  update(brandId: string, customerId: string, id: string, patch: AddressPatch) {
    return this.scoped(brandId, async (tx) => {
      const current = await tx.customerAddress.findFirst({
        where: { id, brandId, customerId },
        select: { id: true, isDefault: true },
      });
      if (!current) throw notFound('Address');
      if (patch.areaId) await this.assertArea(tx, brandId, patch.areaId);
      // The default is changed by choosing another one, never by switching it off.
      const { isDefault, ...rest } = patch;
      if (isDefault) {
        await tx.customerAddress.updateMany({
          where: { brandId, customerId, isDefault: true },
          data: { isDefault: false },
        });
      }
      return tx.customerAddress.update({
        where: { id },
        data: { ...rest, ...(isDefault ? { isDefault: true } : {}) },
        select: SELECT,
      });
    });
  }

  remove(brandId: string, customerId: string, id: string) {
    return this.scoped(brandId, async (tx) => {
      const current = await tx.customerAddress.findFirst({
        where: { id, brandId, customerId },
        select: { id: true, isDefault: true },
      });
      if (!current) throw notFound('Address');
      await tx.customerAddress.delete({ where: { id } });
      if (current.isDefault) {
        const next = await tx.customerAddress.findFirst({
          where: { brandId, customerId },
          orderBy: { createdAt: 'desc' },
          select: { id: true },
        });
        if (next) {
          await tx.customerAddress.update({ where: { id: next.id }, data: { isDefault: true } });
        }
      }
    });
  }
}
