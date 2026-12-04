import { Injectable } from '@nestjs/common';
import type { ApiFieldError } from '@matilda/types';
import { ApiException } from '../../common/errors/api-exception';
import { BrandScopedAccess } from '../admin/brand-access';

/** Content is managed per brand, with market-limited pages checked row by row. */
@Injectable()
export class ContentAccess extends BrandScopedAccess {}

export const contentInvalid = (details: ApiFieldError[]) =>
  new ApiException(422, 'CONTENT_INVALID', 'Check the highlighted fields', details);

export const contentConflict = (code: string, message: string) =>
  new ApiException(409, code, message);
