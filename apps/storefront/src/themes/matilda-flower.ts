/**
 * Matilda Flower's design copy and layout, taken from the approved mockup
 * (docs/design/storefront-mockups/refined.html). It names real categories, collections and
 * products by their address; anything missing is simply left out. Published menus and a
 * published homepage replace the matching parts. Delivery wording, branches and contacts
 * are the mockup's and must move to admin settings or be confirmed before launch.
 */
export interface Text {
  en: string;
  ar: string;
}
const t = (en: string, ar: string): Text => ({ en, ar });

export interface MenuColumn {
  title: Text;
  categories?: string[];
  collections?: string[];
  /** Values of a catalog filter, linking into the given category. */
  filter?: { key: 'colour'; category: string };
  stems?: Array<{ label: Text; from: number; to: number }>;
}
/** A square close-up on the home page: which photo, where to zoom, and what it opens. */
export type Tile = { photo: string; at: string; zoom: number } & (
  { category: string } | { collection: string } | { colour: string; label: Text }
);

const NO_SOCIAL: Record<'instagram' | 'facebook' | 'tiktok', string | null> = {
  instagram: null,
  facebook: null,
  tiktok: null,
};

export interface MenuItem {
  label: Text;
  columns?: MenuColumn[];
  all?: { label: Text; path: string };
  features?: Array<{ product: string; label: Text; path: string; note?: Text }>;
  path?: string;
}

const TILES: Tile[] = [
  { photo: 'eternal-flame', at: '50% 22%', zoom: 2.4, category: 'roses' },
  { photo: 'the-matilda-charm', at: '50% 28%', zoom: 2.2, category: 'mixed-bouquets' },
  {
    photo: 'the-grace-box',
    at: '50% 45%',
    zoom: 1.3,
    colour: 'pink',
    label: t('Pink flowers', 'زهور وردية'),
  },
  {
    photo: 'morning-mist',
    at: '50% 25%',
    zoom: 2.3,
    category: 'seasonal-flowers',
  },
  {
    photo: 'the-matilda-elegance',
    at: '48% 28%',
    zoom: 2.1,
    colour: 'white',
    label: t('White flowers', 'زهور بيضاء'),
  },
  {
    photo: 'rose-reverie',
    at: '50% 30%',
    zoom: 2.2,
    collection: 'signature',
  },
];

export const matildaFlower = {
  branches: [
    { name: t('Al Quoz', 'القوز'), city: t('Dubai', 'دبي') },
    { name: t('International City', 'المدينة العالمية'), city: t('Dubai', 'دبي') },
  ],
  text: {
    bar: t('Delivery and language', 'التوصيل واللغة'),
    from: t('Delivering from', 'التوصيل من'),
    chooseBranch: t(
      'Choose the branch that delivers your order. Prices and delivery times follow the branch.',
      'اختر الفرع الذي يوصل طلبك. الأسعار ومواعيد التوصيل حسب الفرع.',
    ),
    sameDay: t('Same-day delivery, order by 3 pm', 'توصيل في نفس اليوم عند الطلب قبل ٣ مساءً'),
    search: t('Search', 'بحث'),
    account: t('Account', 'حسابي'),
    bag: t('Cart', 'السلة'),
    headline: t('Hand-tied in Dubai, delivered today', 'منسّقة يدوياً في دبي، تصل اليوم'),
    finderIntro: t(
      "Tell us where and when, and we'll show only what can arrive on time.",
      'أخبرنا أين ومتى، ونعرض لك ما يصل في الوقت المحدد.',
    ),
    deliverTo: t('Deliver to', 'التوصيل إلى'),
    chooseArea: t('Choose an area', 'اختر المنطقة'),
    deliveryDay: t('Delivery day', 'يوم التوصيل'),
    today: t('Today', 'اليوم'),
    orderBy: t('Order by 3 pm', 'اطلب قبل ٣ مساءً'),
    tomorrow: t('Tomorrow', 'غداً'),
    anotherDay: t('Another day', 'يوم آخر'),
    pickDate: t('Pick a date', 'اختر التاريخ'),
    deliveryDate: t('Delivery date', 'تاريخ التوصيل'),
    show: t('Show bouquets', 'اعرض الباقات'),
    sameDayOpen: t(
      'Same-day delivery is open in Dubai right now.',
      'التوصيل في نفس اليوم متاح في دبي الآن.',
    ),
    shopByFlower: t('Shop by flower', 'تسوّق حسب الزهرة'),
    viewAll: t('View all', 'عرض الكل'),
    bouquets: t('bouquets', 'باقة'),
    newsTitle: t('New collections, first', 'كن أول من يرى الجديد'),
    newsText: t(
      'One email when a new collection or seasonal edit arrives. Never daily.',
      'رسالة واحدة عند وصول مجموعة جديدة. ليست يومية.',
    ),
    emailLabel: t('Email address', 'البريد الإلكتروني'),
    emailPlaceholder: t('Your email address', 'بريدك الإلكتروني'),
    subscribe: t('Subscribe', 'اشترك'),
    consent: t(
      'I agree to receive emails from Matilda Flower. Unsubscribe at any time.',
      'أوافق على استلام رسائل من Matilda Flower. يمكن إلغاء الاشتراك في أي وقت.',
    ),
    newsClosed: t('Email sign-up is not open yet.', 'التسجيل في النشرة غير متاح بعد.'),
    about: t(
      'Bouquets hand-tied in our Dubai studio and delivered across Dubai.',
      'باقات منسّقة يدوياً في الاستوديو بدبي وتصل إلى جميع أنحاء دبي.',
    ),
    talk: t('Talk to us', 'تواصل معنا'),
    whatsapp: t('WhatsApp us', 'راسلنا على واتساب'),
    place: t('Dubai, United Arab Emirates', 'دبي، الإمارات العربية المتحدة'),
    legal: t('Legal', 'قانوني'),
    payments: t('Payment methods', 'طرق الدفع'),
    track: t('Track an order', 'تتبّع الطلب'),
  },
  phone: '+971 50 794 6622',
  whatsapp: 'https://api.whatsapp.com/send?phone=971507946622',
  /** Page addresses for the icons; an icon without one is not shown. */
  social: NO_SOCIAL,
  payments: ['Visa', 'Mastercard', 'Apple Pay'],
  menu: [
    {
      label: t('Occasions', 'المناسبات'),
      columns: [
        {
          title: t('Celebrate', 'احتفل'),
          categories: [
            'birthday',
            'celebrations',
            'congratulations',
            'graduation',
            'new-born',
            'wedding',
          ],
        },
        {
          title: t('Say it with flowers', 'قلها بالورد'),
          categories: [
            'love-romance',
            'appreciation-thank-you',
            'get-well-soon',
            'sympathy-support',
            'friendship',
          ],
        },
        {
          title: t('For whom', 'لمن'),
          categories: ['for-her', 'for-him', 'for-family', 'for-friends', 'for-kids'],
        },
      ],
      all: { label: t('All occasions', 'كل المناسبات'), path: '/categories/occasions' },
      features: [
        {
          product: 'rose-reverie',
          label: t('Birthday favourites', 'مختارات أعياد الميلاد'),
          path: '/categories/birthday',
        },
        {
          product: 'eternal-flame',
          label: t('Love & Romance', 'الحب والرومانسية'),
          path: '/categories/love-romance',
        },
      ],
    },
    {
      label: t('Flowers', 'الزهور'),
      columns: [
        {
          title: t('By flower', 'حسب الزهرة'),
          categories: ['roses', 'tulips', 'orchids', 'mixed-bouquets', 'seasonal-flowers'],
        },
        { title: t('By colour', 'حسب اللون'), filter: { key: 'colour', category: 'flowers' } },
        {
          title: t('By size', 'حسب الحجم'),
          stems: [
            { label: t('Petite, up to 15 stems', 'صغيرة، حتى ١٥ ساقاً'), from: 0, to: 15 },
            { label: t('Classic, 16 to 30 stems', 'كلاسيكية، ١٦ إلى ٣٠ ساقاً'), from: 16, to: 30 },
            { label: t('Grand, 31 stems and more', 'كبيرة، ٣١ ساقاً فأكثر'), from: 31, to: 999 },
          ],
        },
      ],
      all: { label: t('All flowers', 'كل الزهور'), path: '/categories/flowers' },
      features: [
        {
          product: 'the-grace-box',
          label: t('Flower boxes', 'صناديق الورد'),
          path: '/products/the-grace-box',
        },
        {
          product: 'the-matilda-elegance',
          label: t('White roses', 'الورد الأبيض'),
          path: '/categories/flowers?attr=colour:white',
        },
      ],
    },
    {
      label: t('Collections', 'المجموعات'),
      columns: [
        {
          title: t('Collections', 'المجموعات'),
          collections: ['signature', 'new-arrivals', 'best-sellers'],
        },
        { title: t('Seasons', 'المواسم'), categories: ['spring', 'summer', 'autumn', 'winter'] },
        {
          title: t('Offers', 'العروض'),
          collections: ['holiday-collections', 'festive-offers', 'clearance-end-of-season'],
        },
      ],
      all: { label: t('All collections', 'كل المجموعات'), path: '/collections/signature' },
      features: [
        {
          product: 'the-matilda-charm',
          label: t('The Signature edit', 'التشكيلة المميزة'),
          path: '/collections/signature',
        },
        {
          product: 'morning-mist',
          label: t('New arrivals', 'وصل حديثاً'),
          path: '/collections/new-arrivals',
        },
      ],
    },
    { label: t('Gifts & add-ons', 'الهدايا والإضافات'), path: '/categories/gifts' },
  ] satisfies MenuItem[],
  home: {
    lead: ['rose-reverie', 'morning-mist', 'eternal-flame'],
    banners: [
      {
        product: 'the-grace-box',
        path: '/products/the-grace-box',
        flag: 'price' as const,
        title: t('Flower boxes', 'صناديق الورد'),
        text: t('Arranged to open like a present.', 'منسّقة لتُفتح كالهدية.'),
      },
      {
        product: 'the-matilda-elegance',
        path: '/collections/signature',
        flag: t('New season', 'موسم جديد'),
        title: t('The Signature edit', 'التشكيلة المميزة'),
        text: t('Compositions designed in our studio.', 'تنسيقات مصممة في الاستوديو.'),
      },
    ],
    /** Square close-ups: which photo, where to zoom, and what the tile opens. */
    tiles: TILES,
  },
  footer: [
    {
      title: t('Shop', 'تسوّق'),
      links: [
        [t('Occasions', 'المناسبات'), '/categories/occasions'],
        [t('Flowers', 'الزهور'), '/categories/flowers'],
        [t('Collections', 'المجموعات'), '/collections/signature'],
        [t('Gifts & add-ons', 'الهدايا والإضافات'), '/categories/gifts'],
        [t('New arrivals', 'وصل حديثاً'), '/collections/new-arrivals'],
      ],
    },
    {
      title: t('Help', 'المساعدة'),
      links: [
        [t('Track an order', 'تتبّع الطلب'), '/track'],
        [t('Delivery areas and times', 'مناطق وأوقات التوصيل'), '/pages/delivery'],
        [t('Questions and answers', 'الأسئلة الشائعة'), '/pages/faq'],
        [t('Flower care', 'العناية بالزهور'), '/pages/flower-care'],
        [t('Contact us', 'اتصل بنا'), '/pages/contact'],
      ],
    },
    {
      title: t('Matilda', 'ماتيلدا'),
      links: [
        [t('Our story', 'قصتنا'), '/pages/our-story'],
        [t('Journal', 'المدونة'), '/blog'],
        [t('Corporate orders', 'طلبات الشركات'), '/pages/corporate'],
        [t('Matilda Cake', 'Matilda Cake'), 'https://matildacake.com'],
        [t('Cookies by Matilda', 'Cookies by Matilda'), 'https://cookiesbymatilda.com'],
      ],
    },
  ] as Array<{ title: Text; links: Array<[Text, string]> }>,
  legal: [
    [t('Privacy policy', 'سياسة الخصوصية'), '/pages/privacy'],
    [t('Terms of sale', 'شروط البيع'), '/pages/terms'],
    [t('Delivery policy', 'سياسة التوصيل'), '/pages/delivery'],
    [t('Cookie settings', 'إعدادات ملفات الارتباط'), '/pages/cookies'],
  ] as Array<[Text, string]>,
};

export type Theme = typeof matildaFlower;
