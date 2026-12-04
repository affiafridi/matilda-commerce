import { Injectable } from '@nestjs/common';
import { BrandScopedAccess } from '../admin/brand-access';

/** Tracking settings belong to a brand; those of one market are checked over that market. */
@Injectable()
export class TrackingAccess extends BrandScopedAccess {}
