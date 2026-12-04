import { Injectable } from '@nestjs/common';
import { z } from '@matilda/validation';
import { ApiException } from '../../common/errors/api-exception';
import { uuidv7 } from '../../common/ids/uuid7';
import { EncryptionService } from '../../common/security/encryption.service';
import type { ResolvedTenant } from '../tenancy/tenant-resolver.service';
import { MarketingAccess, emailHash } from './marketing-common';

const PURPOSE = 'marketing:unsubscribe';
const claims = z.object({ b: z.uuid(), c: z.uuid(), k: z.uuid() });

const badLink = () =>
  new ApiException(422, 'UNSUBSCRIBE_INVALID', 'This unsubscribe link is not valid');

/**
 * Unsubscribing without signing in. The link carries a sealed token (brand, customer, campaign), so
 * no table of tokens is needed and nobody can unsubscribe someone else by guessing.
 */
@Injectable()
export class UnsubscribeService {
  constructor(
    private readonly access: MarketingAccess,
    private readonly encryption: EncryptionService,
  ) {}

  token(brandId: string, customerId: string, campaignId: string): string {
    return this.encryption.encrypt(
      JSON.stringify({ b: brandId, c: customerId, k: campaignId }),
      PURPOSE,
    );
  }

  /** Safe to repeat: the second time changes nothing. */
  async unsubscribe(tenant: ResolvedTenant, token: string) {
    let claim: z.infer<typeof claims>;
    try {
      claim = claims.parse(JSON.parse(this.encryption.decrypt(token, PURPOSE)));
    } catch {
      throw badLink();
    }
    if (claim.b !== tenant.brand.id) throw badLink();
    await this.access.runPublic(claim.b, async (tx) => {
      const customer = await tx.customer.findFirst({ where: { id: claim.c, brandId: claim.b } });
      if (!customer) throw badLink();
      await tx.marketingSuppression.createMany({
        data: [
          {
            id: uuidv7(),
            brandId: claim.b,
            emailHash: emailHash(customer.email),
            reason: 'UNSUBSCRIBE',
            campaignId: claim.k,
          },
        ],
        skipDuplicates: true,
      });
      if (customer.marketingConsent) {
        await tx.customer.update({
          where: { id: customer.id },
          data: {
            marketingConsent: false,
            marketingConsentAt: new Date(),
            marketingConsentSource: 'unsubscribe',
          },
        });
      }
    });
    return { unsubscribed: true };
  }
}
