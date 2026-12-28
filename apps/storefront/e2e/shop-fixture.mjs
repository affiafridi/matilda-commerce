// Puts one shop's worth of TEST data into the Matilda Flower brand of the TEST database, so a
// browser can buy something: a city that is delivered to, a delivery method, a fee, times every
// day of the week, cash on delivery, and one product with a price and stock. Every name carries
// this run's id, so runs never clash with each other or with the admin tests.
// Uses the API's own compiled database client and scope helper; never the development database.
import { createRequire } from 'node:module';
import { join } from 'node:path';

const at = (hhmm) => new Date(`1970-01-01T${hhmm}:00Z`);

/** @returns {Promise<{ runId: string, productName: string, productSlug: string, cityName: string, priceMinor: number, feeMinor: number }>} */
export async function buildShop(apiDir, ownerUrl) {
  const require = createRequire(join(apiDir, 'package.json'));
  const { PrismaClient } = require(join(apiDir, 'dist/generated/prisma/client.js'));
  const { PrismaPg } = require('@prisma/adapter-pg');
  const { withScope } = require(join(apiDir, 'dist/database/scope.js'));
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: ownerUrl }) });
  const runId = Date.now().toString(36);
  const productName = `E2E Garden Roses ${runId}`;
  const productSlug = `e2e-garden-roses-${runId}`;
  const cityName = `E2E Marina ${runId}`;
  const priceMinor = 25000;
  const feeMinor = 1500;
  try {
    const brand = await withScope(db, { brandIds: [], platform: true }, (tx) =>
      tx.brand.findUniqueOrThrow({ where: { slug: 'matilda-flower' } }),
    );
    const brandId = brand.id;
    const ae = await db.country.findUniqueOrThrow({ where: { iso2: 'AE' } });
    const emirate = await db.deliveryArea.findFirstOrThrow({
      where: { countryId: ae.id, level: 'EMIRATE' },
      orderBy: { code: 'asc' },
    });
    const city = await db.deliveryArea.create({
      data: {
        countryId: ae.id,
        level: 'CITY',
        code: `e2e-city-${runId}`,
        parentId: emirate.id,
        // First in the list, so a visitor's default choice is this city.
        sortOrder: -1000,
        translations: {
          create: [
            { language: 'en', name: cityName },
            { language: 'ar', name: `مارينا ${runId}` },
          ],
        },
      },
    });

    await withScope(db, { brandIds: [brandId] }, async (tx) => {
      const market = await tx.market.findFirstOrThrow({ where: { brandId, countryId: ae.id } });
      const marketId = market.id;
      // The seed leaves the market as a draft; a shop only sells in an active one.
      if (market.status !== 'ACTIVE') {
        await tx.market.update({ where: { id: marketId }, data: { status: 'ACTIVE' } });
      }
      const branch = await tx.branch.findFirstOrThrow({ where: { code: 'test-branch-dubai' } });
      const branchId = branch.id;

      const zone = await tx.deliveryZone.create({
        data: { brandId, marketId, code: `e2e-zone-${runId}` },
      });
      await tx.deliveryZoneArea.create({
        data: { zoneId: zone.id, brandId, marketId, areaId: city.id },
      });
      await tx.branchZone.create({ data: { brandId, branchId, zoneId: zone.id } });
      const method = await tx.deliveryMethod.create({
        data: { brandId, marketId, kind: 'NEXT_DAY', code: `e2e-next-${runId}` },
      });
      await tx.zoneCharge.create({
        data: {
          brandId,
          marketId,
          zoneId: zone.id,
          methodId: method.id,
          currencyCode: 'AED',
          feeMinor,
        },
      });
      for (let weekday = 0; weekday < 7; weekday++) {
        const open = await tx.branchHours.findFirst({ where: { branchId, weekday } });
        if (!open) {
          await tx.branchHours.create({
            data: { brandId, branchId, weekday, startTime: at('00:00'), endTime: at('23:59') },
          });
        }
        await tx.deliverySlot.create({
          data: {
            brandId,
            marketId,
            branchId,
            weekday,
            startTime: at('10:00'),
            endTime: at('22:00'),
            // Order by midnight for the next day's delivery.
            cutoffTime: at('23:59'),
            cutoffDaysBefore: 1,
            capacity: 1000,
            methods: ['NEXT_DAY'],
          },
        });
      }

      // Cash on delivery for this zone, as a new settings version (the newest active one is used)
      // that keeps every zone the current version already allows.
      const cod = await tx.paymentConfig.findMany({
        where: { brandId, marketId, provider: 'COD' },
        orderBy: { version: 'desc' },
      });
      const current = cod.find((c) => c.status === 'ACTIVE');
      // One active version at a time, as the payment settings screen does it.
      await tx.paymentConfig.updateMany({
        where: { brandId, marketId, provider: 'COD', status: 'ACTIVE' },
        data: { status: 'INACTIVE' },
      });
      await tx.paymentConfig.create({
        data: {
          brandId,
          marketId,
          provider: 'COD',
          version: (cod[0]?.version ?? 0) + 1,
          displayName: current?.displayName ?? { en: 'Cash on delivery', ar: 'الدفع عند الاستلام' },
          enabledMethods: current?.enabledMethods ?? [],
          testMode: true,
          codZoneIds: [...new Set([...(current?.codZoneIds ?? []), zone.id])],
          codMaxOrderMinor: current?.codMaxOrderMinor ?? null,
        },
      });

      const product = await tx.product.create({
        data: {
          brandId,
          type: 'SIMPLE',
          status: 'PUBLISHED',
          sku: `E2E-ROSE-${runId}`.toUpperCase(),
          prepTimeMinutes: 60,
          maxQuantity: 10,
          translations: {
            create: [
              { language: 'en', name: productName, slug: productSlug },
              { language: 'ar', name: `ورد حديقة ${runId}`, slug: productSlug },
            ],
          },
        },
      });
      await tx.productMarket.create({ data: { brandId, productId: product.id, marketId } });
      await tx.marketPrice.create({
        data: {
          brandId,
          marketId,
          currencyCode: 'AED',
          productId: product.id,
          regularMinor: priceMinor,
        },
      });
      await tx.stockLevel.create({
        data: { brandId, branchId, productId: product.id, onHand: 1000 },
      });
    });
  } finally {
    await db.$disconnect();
  }
  return { runId, productName, productSlug, cityName, priceMinor, feeMinor };
}
