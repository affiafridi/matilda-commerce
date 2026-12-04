import { Injectable } from '@nestjs/common';
import type { ApiFieldError } from '@matilda/types';
import { ApiException } from '../../common/errors/api-exception';
import { BrandScopedAccess } from '../admin/brand-access';

/** SEO data belongs to a brand; settings of one market are checked over that market. */
@Injectable()
export class SeoAccess extends BrandScopedAccess {}

export const seoInvalid = (details: ApiFieldError[]) =>
  new ApiException(422, 'SEO_INVALID', 'Check the highlighted fields', details);
