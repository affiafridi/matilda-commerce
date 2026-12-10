/**
 * One-off: the Matilda Flower footer pages (delivery, questions, contact, our story, corporate)
 * and a first journal post, written from the facts on the current matildaflower.com. Everything
 * goes through the content services, so validation, permissions, revisions and the audit log
 * apply. Safe to run again: a page whose English address is already used is left alone, unless
 * --update is given, which saves this wording over it and publishes it again.
 * Staff edit the pages afterwards in Content → Pages; the Arabic still needs a native speaker.
 *
 *   node --env-file=.env dist/cli/flower-pages.js [--update]
 */
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { ContentPageCreate, PageSection, RichText } from '@matilda/validation';
import { AppModule } from '../app.module';
import { PrismaService } from '../database/prisma.service';
import { withScope } from '../database/scope';
import type { AdminActor } from '../modules/admin/admin-common';
import { BlogCategoriesService } from '../modules/content/blog-categories.service';
import { ContentPagesService } from '../modules/content/content-pages.service';
import { AuthorizationService } from '../modules/iam/authorization/authorization.service';
import { can } from '../modules/iam/authorization/scope';

const BRAND = 'matilda-flower';
const PHONE = '+971 50 794 6622';
const TEL = 'tel:+971507946622';
const WHATSAPP = 'https://wa.me/971507946622';
const say = (line: string) => process.stdout.write(`${line}\n`);

// ------------------------------------------------------------------ rich text in a few words

type Inline = string | { text: string; href: string } | { text: string; bold: true };
type Block = Record<string, unknown>;
const inline = (parts: Inline[]) =>
  parts.map((part) =>
    typeof part === 'string'
      ? { type: 'text', text: part }
      : 'href' in part
        ? { type: 'text', text: part.text, marks: [{ type: 'link', attrs: { href: part.href } }] }
        : { type: 'text', text: part.text, marks: [{ type: 'bold' }] },
  );
const p = (...parts: Inline[]): Block => ({ type: 'paragraph', content: inline(parts) });
const h = (text: string): Block => ({
  type: 'heading',
  attrs: { level: 2 },
  content: [{ type: 'text', text }],
});
const ul = (...items: Inline[][]): Block => ({
  type: 'bulletList',
  content: items.map((parts) => ({ type: 'listItem', content: [p(...parts)] })),
});
const doc = (...content: Block[]): RichText => ({ type: 'doc', content });
const text = (en: Block[], ar: Block[]): PageSection => ({
  type: 'TEXT',
  visible: true,
  body: { en: doc(...en), ar: doc(...ar) },
});
const faq = (
  heading: { en: string; ar: string } | undefined,
  items: Array<[en: [string, string], ar: [string, string]]>,
): PageSection => ({
  type: 'FAQ',
  visible: true,
  ...(heading && { heading }),
  items: items.map(([[qe, ae], [qa, aa]]) => ({
    question: { en: qe, ar: qa },
    answer: { en: ae, ar: aa },
  })),
});

interface Words {
  title: string;
  slug: string;
  excerpt: string;
  seoTitle: string;
  seoDescription: string;
}
const page = (
  kind: 'PAGE' | 'BLOG_POST',
  en: Words,
  ar: Words,
  sections: PageSection[],
): ContentPageCreate => ({
  kind,
  marketId: null,
  translations: [
    { language: 'en', ...en },
    { language: 'ar', ...ar },
  ],
  sections,
  blogCategoryId: null,
  authorName: null,
  coverMediaId: null,
});

// ------------------------------------------------------------------ the shared questions

const SAME_DAY: [[string, string], [string, string]] = [
  [
    'Do you deliver on the same day?',
    'Yes, on most orders placed before the day’s order-by time, which is shown on every product page. The dates and time slots available for your address appear at checkout.',
  ],
  [
    'هل تقدمون التوصيل في اليوم نفسه؟',
    'نعم، لمعظم الطلبات التي تصل قبل آخر موعد للطلب في ذلك اليوم، ويظهر هذا الموعد في صفحة كل منتج. وتظهر التواريخ والفترات المتاحة لعنوانك عند الدفع.',
  ],
];
const NOT_HOME: [[string, string], [string, string]] = [
  [
    'What happens if the recipient is not at home?',
    'Our driver follows your delivery notes: we leave the flowers in a safe place or arrange to deliver again. Add any instructions at checkout.',
  ],
  [
    'ماذا يحدث إذا لم يكن المستلم في المنزل؟',
    'يتبع السائق ملاحظات التوصيل التي تكتبها: نترك الزهور في مكان آمن أو نرتب موعداً آخر للتوصيل. أضف تعليماتك عند الدفع.',
  ],
];

// ------------------------------------------------------------------ the pages

const contactLines = {
  en: [
    ul(
      [
        { text: 'Phone: ', bold: true },
        { text: PHONE, href: TEL },
      ],
      [
        { text: 'WhatsApp: ', bold: true },
        { text: 'message us on WhatsApp', href: WHATSAPP },
      ],
      [
        { text: 'Studio: ', bold: true },
        'Matilda Cakes and Sweets L.L.C, England Cluster, Building Z05, Shop 09, International City, Dubai, United Arab Emirates',
      ],
    ),
  ],
  ar: [
    ul(
      [
        { text: 'الهاتف: ', bold: true },
        { text: PHONE, href: TEL },
      ],
      [
        { text: 'واتساب: ', bold: true },
        { text: 'راسلنا عبر واتساب', href: WHATSAPP },
      ],
      [
        { text: 'الاستوديو: ', bold: true },
        'Matilda Cakes and Sweets L.L.C، مجمع إنجلترا، المبنى Z05، المحل 09، المدينة العالمية، دبي، الإمارات العربية المتحدة',
      ],
    ),
  ],
};

const PAGES: ContentPageCreate[] = [
  page(
    'PAGE',
    {
      title: 'Delivery areas and times',
      slug: 'delivery',
      excerpt: 'Where we deliver, how late you can order for today, and what to expect on the day.',
      seoTitle: 'Flower delivery areas and times | Matilda Flower',
      seoDescription:
        'Where Matilda Flower delivers in the UAE, the order-by time for same-day delivery, and how delivery dates, time slots and fees work.',
    },
    {
      title: 'مناطق التوصيل ومواعيده',
      slug: 'delivery',
      excerpt: 'أين نوصل، وآخر موعد للطلب اليوم، وما يمكنك توقعه يوم التوصيل.',
      seoTitle: 'مناطق ومواعيد توصيل الزهور | ماتيلدا فلاور',
      seoDescription:
        'المناطق التي توصل إليها ماتيلدا فلاور في الإمارات، وآخر موعد للطلب للتوصيل في اليوم نفسه، وكيف تعمل مواعيد التوصيل والفترات والرسوم.',
    },
    [
      text(
        [
          p(
            'Every bouquet is hand-tied in our Dubai studio. Choose a delivery date and time slot when you order; the fee for your address is shown before you pay.',
          ),
        ],
        [
          p(
            'نُنسّق كل باقة يدوياً في الاستوديو في دبي. اختر تاريخ التوصيل والفترة الزمنية عند الطلب، وتظهر رسوم التوصيل لعنوانك قبل الدفع.',
          ),
        ],
      ),
      { type: 'DELIVERY_AREAS', visible: true },
      faq({ en: 'Delivery questions', ar: 'أسئلة عن التوصيل' }, [
        SAME_DAY,
        NOT_HOME,
        [
          [
            'Can I follow my order?',
            'Yes. Use Track your order with your order number and email, or open the order in your account.',
          ],
          [
            'هل يمكنني متابعة طلبي؟',
            'نعم. استخدم صفحة تتبع الطلب برقم الطلب والبريد الإلكتروني، أو افتح الطلب من حسابك.',
          ],
        ],
      ]),
    ],
  ),
  page(
    'PAGE',
    {
      title: 'Questions and answers',
      slug: 'faq',
      excerpt: 'Delivery, choosing a bouquet, message cards and looking after your flowers.',
      seoTitle: 'Questions and answers | Matilda Flower',
      seoDescription:
        'Answers about same-day flower delivery in the UAE, custom bouquets, message cards and gifts, event flowers and flower care.',
    },
    {
      title: 'الأسئلة والأجوبة',
      slug: 'faq',
      excerpt: 'التوصيل واختيار الباقة وبطاقات الرسائل والعناية بالزهور.',
      seoTitle: 'الأسئلة والأجوبة | ماتيلدا فلاور',
      seoDescription:
        'إجابات عن توصيل الزهور في اليوم نفسه في الإمارات، والباقات حسب الطلب، وبطاقات الرسائل والهدايا، وزهور المناسبات، والعناية بالزهور.',
    },
    [
      faq(undefined, [
        SAME_DAY,
        [
          [
            'Can I change a bouquet?',
            'Choose from our designs, or contact us for particular flowers, colours or sizes and we will do our best to make it for you.',
          ],
          [
            'هل يمكنني تعديل الباقة؟',
            'اختر من تصاميمنا، أو تواصل معنا لطلب زهور أو ألوان أو أحجام معينة وسنبذل جهدنا لتنسيقها لك.',
          ],
        ],
        [
          [
            'How do I look after my flowers?',
            'Trim the stems at an angle, put them in fresh water, change the water every two to three days, and keep them away from direct sun and heat.',
          ],
          [
            'كيف أعتني بالزهور؟',
            'قصّ السيقان بشكل مائل، وضعها في ماء نظيف، وغيّر الماء كل يومين إلى ثلاثة أيام، وأبعدها عن أشعة الشمس المباشرة والحرارة.',
          ],
        ],
        [
          [
            'Do you make flowers for weddings, funerals and events?',
            'Yes. We make arrangements for weddings, sympathy and other occasions. Contact us with the date and what you have in mind.',
          ],
          [
            'هل تنسقون زهور الأعراس والعزاء والمناسبات؟',
            'نعم. ننسق الزهور للأعراس والعزاء والمناسبات الأخرى. تواصل معنا وأخبرنا بالتاريخ وما تتخيله.',
          ],
        ],
        [
          [
            'Can I add a message or a gift?',
            'Yes. Add a greeting card at checkout and we handwrite your message. Gifts such as chocolates, balloons and teddy bears can be added on the product page when available.',
          ],
          [
            'هل يمكنني إضافة رسالة أو هدية؟',
            'نعم. أضف بطاقة تهنئة عند الدفع ونكتب رسالتك بخط اليد. ويمكن إضافة هدايا مثل الشوكولاتة والبالونات والدببة من صفحة المنتج عند توفرها.',
          ],
        ],
        NOT_HOME,
      ]),
    ],
  ),
  page(
    'PAGE',
    {
      title: 'Contact us',
      slug: 'contact',
      excerpt: 'Call or message us about an order, a custom bouquet or flowers for an event.',
      seoTitle: 'Contact Matilda Flower',
      seoDescription:
        'Call or WhatsApp Matilda Flower about an order, a custom bouquet or event flowers. Studio in International City, Dubai.',
    },
    {
      title: 'تواصل معنا',
      slug: 'contact',
      excerpt: 'اتصل بنا أو راسلنا بخصوص طلب أو باقة خاصة أو زهور لمناسبة.',
      seoTitle: 'تواصل مع ماتيلدا فلاور',
      seoDescription:
        'اتصل بماتيلدا فلاور أو راسلها عبر واتساب بخصوص طلب أو باقة خاصة أو زهور لمناسبة. الاستوديو في المدينة العالمية، دبي.',
    },
    [
      text(
        [
          p(
            'The quickest way to reach us is by phone or WhatsApp. For an order, have your order number ready.',
          ),
          ...contactLines.en,
          p('You can also ', { text: 'track your order', href: '/track' }, ' at any time.'),
        ],
        [
          p(
            'أسرع طريقة للتواصل معنا هي الهاتف أو واتساب. إذا كان الأمر يتعلق بطلب، جهّز رقم الطلب.',
          ),
          ...contactLines.ar,
          p('ويمكنك أيضاً ', { text: 'تتبع طلبك', href: '/ar/track' }, ' في أي وقت.'),
        ],
      ),
    ],
  ),
  page(
    'PAGE',
    {
      title: 'Our story',
      slug: 'our-story',
      excerpt: 'Flowers for the moments that matter, hand-tied in our Dubai studio.',
      seoTitle: 'Our story | Matilda Flower',
      seoDescription:
        'Matilda Flower makes hand-tied bouquets in Dubai for birthdays, love, new babies and every moment worth marking.',
    },
    {
      title: 'قصتنا',
      slug: 'our-story',
      excerpt: 'زهور للحظات التي تهمّك، تُنسّق يدوياً في الاستوديو في دبي.',
      seoTitle: 'قصتنا | ماتيلدا فلاور',
      seoDescription:
        'ماتيلدا فلاور تنسّق باقات يدوية في دبي لأعياد الميلاد والحب والمواليد وكل لحظة تستحق الاحتفال.',
    },
    [
      text(
        [
          p(
            'We believe a bouquet can change someone’s day. Matilda Flower makes flowers for the moments that matter: a birthday, a new baby, a thank you, an apology, or simply to say you are thinking of someone.',
          ),
          p(
            'Roses, tulips, orchids and the best of each season are chosen by hand and arranged in our Dubai studio. We care about three things: flowers that are fresh, made well, and presented with thought.',
          ),
          p(
            'Matilda Flower is part of the Matilda family, with ',
            {
              text: 'Matilda Cake',
              href: 'https://matildacake.com',
            },
            ' and ',
            { text: 'Cookies by Matilda', href: 'https://cookiesbymatilda.com' },
            '.',
          ),
        ],
        [
          p(
            'نؤمن بأن باقة زهور قد تغيّر يوم شخص ما. تنسّق ماتيلدا فلاور الزهور للحظات التي تهمّك: عيد ميلاد، مولود جديد، كلمة شكر، اعتذار، أو لتقول ببساطة إنك تفكر في أحدهم.',
          ),
          p(
            'نختار الورود والتوليب والأوركيد وأجمل زهور كل موسم يدوياً، وننسقها في الاستوديو في دبي. ونهتم بثلاثة أمور: زهور طازجة، وصنعة متقنة، وتقديم مدروس.',
          ),
          p(
            'ماتيلدا فلاور جزء من عائلة ماتيلدا، مع ',
            {
              text: 'Matilda Cake',
              href: 'https://matildacake.com',
            },
            ' و',
            { text: 'Cookies by Matilda', href: 'https://cookiesbymatilda.com' },
            '.',
          ),
        ],
      ),
    ],
  ),
  page(
    'PAGE',
    {
      title: 'Corporate orders',
      slug: 'corporate',
      excerpt: 'Flowers for offices, client gifts and company events.',
      seoTitle: 'Corporate flower orders | Matilda Flower',
      seoDescription:
        'Flowers from Matilda Flower for offices, client gifts and company events in the UAE. Tell us what you need and we will prepare a proposal.',
    },
    {
      title: 'طلبات الشركات',
      slug: 'corporate',
      excerpt: 'زهور للمكاتب وهدايا العملاء وفعاليات الشركات.',
      seoTitle: 'طلبات الزهور للشركات | ماتيلدا فلاور',
      seoDescription:
        'زهور من ماتيلدا فلاور للمكاتب وهدايا العملاء وفعاليات الشركات في الإمارات. أخبرنا بما تحتاجه وسنعدّ لك عرضاً.',
    },
    [
      text(
        [
          p(
            'For flowers for your office or reception, gifts for clients and colleagues, or a company event, tell us what you need: the occasion, the date, how many bouquets or arrangements, and your budget. We will come back with a proposal.',
          ),
          h('Talk to us'),
          ...contactLines.en,
        ],
        [
          p(
            'لزهور مكتبك أو الاستقبال، أو هدايا العملاء والزملاء، أو فعالية لشركتك، أخبرنا بما تحتاجه: المناسبة والتاريخ وعدد الباقات أو التنسيقات والميزانية، وسنعود إليك بعرض.',
          ),
          h('تواصل معنا'),
          ...contactLines.ar,
        ],
      ),
    ],
  ),
];

/** A first journal post, from the flower-care advice the shop already gives. */
const POST = page(
  'BLOG_POST',
  {
    title: 'How to keep your flowers fresh for longer',
    slug: 'keep-flowers-fresh-longer',
    excerpt: 'Four simple habits that help a bouquet last days longer.',
    seoTitle: 'How to keep fresh flowers longer | Matilda Flower',
    seoDescription:
      'Simple flower care from Matilda Flower: trim the stems, use fresh water, change it every few days and keep flowers away from sun and heat.',
  },
  {
    title: 'كيف تحافظ على زهورك طازجة لفترة أطول',
    slug: 'keep-flowers-fresh-longer',
    excerpt: 'أربع عادات بسيطة تساعد الباقة على البقاء أياماً أطول.',
    seoTitle: 'كيف تحافظ على الزهور طازجة لفترة أطول | ماتيلدا فلاور',
    seoDescription:
      'نصائح بسيطة من ماتيلدا فلاور للعناية بالزهور: قصّ السيقان، واستخدم ماءً نظيفاً، وغيّره كل بضعة أيام، وأبعد الزهور عن الشمس والحرارة.',
  },
  [
    text(
      [
        p(
          'A few minutes of care when your bouquet arrives, and every few days after, helps it last.',
        ),
        h('1. Trim the stems'),
        p(
          'Cut a little off each stem at an angle with a clean, sharp knife or scissors. An angled cut gives the stem more surface to drink through.',
        ),
        h('2. Use fresh water'),
        p(
          'Fill a clean vase with fresh, cool water and remove any leaves that would sit below it.',
        ),
        h('3. Change the water every two to three days'),
        p('Each time, rinse the vase and trim the stems again.'),
        h('4. Keep them cool'),
        p(
          'Keep your flowers away from direct sun, heat and air-conditioning vents, and away from ripening fruit.',
        ),
      ],
      [
        p('بضع دقائق من العناية عند وصول الباقة، ثم كل بضعة أيام، تساعدها على البقاء أطول.'),
        h('١. قصّ السيقان'),
        p(
          'قصّ جزءاً صغيراً من كل ساق بشكل مائل بسكين أو مقص نظيف وحاد. فالقص المائل يمنح الساق مساحة أكبر لامتصاص الماء.',
        ),
        h('٢. استخدم ماءً نظيفاً'),
        p('املأ مزهرية نظيفة بماء بارد نظيف، وأزل الأوراق التي ستكون تحت الماء.'),
        h('٣. غيّر الماء كل يومين إلى ثلاثة أيام'),
        p('واغسل المزهرية في كل مرة وقصّ السيقان من جديد.'),
        h('٤. أبقِها في مكان بارد'),
        p('أبعد الزهور عن أشعة الشمس المباشرة والحرارة وفتحات المكيف، وعن الفاكهة التي تنضج.'),
      ],
    ),
  ],
);

async function main(): Promise<void> {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Run this against development until the owner has checked the wording');
  }
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error'] });
  try {
    const prisma = app.get(PrismaService);
    const authorization = app.get(AuthorizationService);
    const pages = app.get(ContentPagesService);
    const categories = app.get(BlogCategoriesService);

    const brandId = await withScope(prisma.client, { brandIds: [], platform: true }, async (tx) => {
      return (await tx.brand.findUniqueOrThrow({ where: { slug: BRAND } })).id;
    });
    let actor: AdminActor | undefined;
    for (const staff of await prisma.client.staffUser.findMany({ where: { status: 'ACTIVE' } })) {
      const grants = await authorization.loadGrants(staff.id);
      if (can(grants, 'cms.publish', { brandId })) {
        actor = { staffId: staff.id, sessionId: 'flower-pages', grants };
        break;
      }
    }
    if (!actor) throw new Error('No active staff account may publish content for this brand');
    const staff = actor;

    const update = process.argv.includes('--update');
    const used = await withScope(
      prisma.client,
      { brandIds: [brandId] },
      async (tx) =>
        new Map(
          (
            await tx.contentPageTranslation.findMany({
              where: { language: 'en', page: { brandId, status: { not: 'ARCHIVED' } } },
              select: {
                slug: true,
                page: { select: { id: true, kind: true, draftVersion: true } },
              },
            })
          ).map((t) => [`${t.page.kind}:${t.slug}`, t.page] as const),
        ),
    );

    const make = async (input: ContentPageCreate) => {
      const slug = input.translations[0]!.slug!;
      const there = used.get(`${input.kind}:${slug}`);
      if (there && !update) {
        say(`skipped ${slug} (already there)`);
        return;
      }
      if (there) {
        const { kind: _kind, ...fields } = input;
        await pages.update(staff, brandId, there.id, {
          ...fields,
          draftVersion: there.draftVersion,
        });
        await pages.publish(staff, brandId, there.id, {});
        say(`updated ${slug}`);
        return;
      }
      const created = (await pages.create(staff, brandId, input)) as { id: string };
      await pages.publish(staff, brandId, created.id, {});
      say(`published ${input.kind === 'BLOG_POST' ? 'blog/' : ''}${slug}`);
    };

    for (const input of PAGES) await make(input);

    // The post's topic, so the journal can be filtered.
    const all = (
      (await categories.list(staff, brandId)) as unknown as {
        items: Array<{ id: string; translations: Array<{ language: string; slug: string }> }>;
      }
    ).items;
    let care = all.find((c) => c.translations.some((t) => t.slug === 'flower-care'))?.id;
    if (!care) {
      care = (
        (await categories.create(staff, brandId, {
          translations: [
            { language: 'en', name: 'Flower care', slug: 'flower-care' },
            { language: 'ar', name: 'العناية بالزهور', slug: 'flower-care' },
          ],
          sortOrder: 0,
        })) as { id: string }
      ).id;
      await categories.act(staff, brandId, care, 'publish');
      say('published blog category flower-care');
    }
    await make({ ...POST, blogCategoryId: care });
  } finally {
    await app.close();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
