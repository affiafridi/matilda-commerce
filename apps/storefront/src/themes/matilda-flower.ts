/**
 * Matilda Flower's design copy and layout, from the approved version 2 mockups
 * (docs/design/storefront-mockups). It names real categories and collections by their address;
 * anything missing is simply left out. `{time}` is filled from the delivery slots, never written
 * here. Contacts and claims are the mockup's and must be confirmed before launch.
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
export interface MenuItem {
  label: Text;
  columns?: MenuColumn[];
  all?: { label: Text; path: string };
  features?: Array<{ category?: string; collection?: string; label: Text }>;
  path?: string;
  /** Hide a plain link until this category exists. */
  needs?: string;
}

/** What a group of products on the home page asks the catalog for. */
export type Query = Record<string, string>;

/** Studio photos of the current website. Copy them into the shop before launch. */
const STUDIO = 'https://matildaflower.com/wp-content/uploads/2025/10/';

const SOCIAL: Record<'instagram' | 'facebook' | 'tiktok', string | null> = {
  instagram: null,
  facebook: null,
  tiktok: null,
};

const TABS: Array<{ label: Text; query: Query }> = [
  { label: t('Best sellers', 'الأكثر مبيعاً'), query: { collection: 'best-sellers' } },
  { label: t('Roses', 'الورد'), query: { category: 'roses' } },
  { label: t('Flower boxes', 'صناديق الورد'), query: { q: 'box' } },
  { label: t('Under AED 200', 'أقل من ٢٠٠ درهم'), query: { maxPrice: '20000' } },
];

export const matildaFlower = {
  /** The ideas offered under the card message. */
  messageIdeas: [
    t('Happy birthday', 'عيد ميلاد سعيد'),
    t('Thinking of you', 'أفكر فيك'),
    t('With love', 'مع حبي'),
    t('Congratulations', 'مبروك'),
  ],
  /** The three promises beside the add button. */
  trust: [
    {
      icon: 'hand',
      title: t('Arranged by hand', 'تنسيق يدوي'),
      text: t('by our florists', 'من خبراء الزهور لدينا'),
    },
    {
      icon: 'drivers',
      title: t('Our own drivers', 'سائقونا'),
      text: t('across the UAE', 'في أنحاء الإمارات'),
    },
    { icon: 'safe', title: t('Secure payment', 'دفع آمن'), text: t('by CCAvenue', 'عبر CCAvenue') },
  ],
  /** "A little extra" on the cart page: small gifts up to this price (minor units). */
  cartExtras: { maxPrice: '20000' },
  text: {
    viewCart: t('View cart', 'عرض السلة'),
    yourCart: t('Your cart', 'سلتك'),
    subtotal: t('Subtotal', 'المجموع الفرعي'),
    total: t('Total', 'الإجمالي'),
    delivery: t('Delivery', 'التوصيل'),
    atCheckout: t('Calculated at checkout', 'تُحسب عند الدفع'),
    checkout: t('Checkout', 'إتمام الطلب'),
    giftCode: t('Gift code', 'رمز الخصم'),
    discount: t('Discount', 'الخصم'),
    apply: t('Apply', 'تطبيق'),
    codeOk: t('Code applied', 'تم تطبيق الرمز'),
    codeBad: t('This code is not valid.', 'هذا الرمز غير صالح.'),
    securePayment: t('Secure payment', 'دفع آمن'),
    extra: t('A little extra', 'لمسة إضافية'),
    removeLine: t('Remove', 'إزالة'),
    edit: t('Edit', 'تعديل'),
    removed: t('Removed', 'تمت الإزالة'),
    undo: t('Undo', 'تراجع'),
    oneItem: t('item', 'منتج'),
    manyItems: t('items', 'منتجات'),
    emptyCart: t('Your cart is empty', 'سلتك فارغة'),
    startShopping: t('Start shopping', 'ابدأ التسوق'),
    qty: t('Qty', 'الكمية'),
    gone: t('No longer available', 'لم يعد متوفراً'),
    summary: t('Order summary', 'ملخص الطلب'),
    failedChange: t('That did not work. Please try again.', 'لم يتم ذلك، حاول مرة أخرى.'),
    loading: t('Loading…', 'جارٍ التحميل…'),
    proceed: t('Continue', 'متابعة'),
    vat: t('VAT included', 'شامل الضريبة'),
    cardMessage: t('Card message', 'رسالة البطاقة'),
    free: t('Free', 'مجاناً'),
    stems: t('stems', 'وردة'),
    details: t('Details', 'التفاصيل'),
    alsoLike: t('You may also like', 'قد يعجبك أيضاً'),
    photos: t('Photos', 'الصور'),
    photo: t('Photo', 'صورة'),
    less: t('One less', 'إنقاص'),
    moreOne: t('One more', 'زيادة'),
    added: t('added to your cart', 'أضيف إلى سلتك'),
    addFailed: t('It could not be added. Please try again.', 'تعذّرت الإضافة، حاول مرة أخرى.'),
    notOnline: t(
      'This item cannot be ordered online yet.',
      'لا يمكن طلب هذا المنتج عبر الموقع بعد.',
    ),
    special: t('Make it extra special', 'اجعلها مميزة أكثر'),
    all: t('All', 'الكل'),
    add: t('Add', 'أضف'),
    changeSize: t('Change size', 'تغيير الحجم'),
    quantity: t('Quantity', 'الكمية'),
    allBouquets: t('All bouquets', 'كل الباقات'),
    home: t('Home', 'الرئيسية'),
    filterSort: t('Filter and sort', 'التصفية والترتيب'),
    filters: t('Filters', 'التصفية'),
    sortBy: t('Sort by', 'ترتيب حسب'),
    mostLoved: t('Most loved', 'الأكثر حباً'),
    newest: t('Newest', 'الأحدث'),
    priceLow: t('Price, low to high', 'السعر، من الأقل'),
    priceHigh: t('Price, high to low', 'السعر، من الأعلى'),
    category: t('Category', 'الفئة'),
    price: t('Price', 'السعر'),
    lowest: t('Lowest price', 'أقل سعر'),
    highest: t('Highest price', 'أعلى سعر'),
    colour: t('Colour', 'اللون'),
    size: t('Size', 'الحجم'),
    flower: t('Flower', 'الزهرة'),
    clear: t('Clear', 'مسح'),
    clearAll: t('Clear filters', 'مسح الخيارات'),
    loadMore: t('Load more', 'عرض المزيد'),
    items: t('items', 'منتج'),
    showing: t('Showing', 'عرض'),
    of: t('of', 'من'),
    show: t('Show', 'عرض'),
    noMatch: t('Nothing matches these filters.', 'لا توجد نتائج لهذه الخيارات.'),
    remove: t('remove', 'إزالة'),
    breadcrumb: t('Breadcrumb', 'مسار التصفح'),
    menu: t('Menu', 'القائمة'),
    close: t('Close', 'إغلاق'),
    shop: t('Shop', 'تسوّق'),
    search: t('Search', 'بحث'),
    account: t('Account', 'حسابي'),
    cart: t('Cart', 'السلة'),
    deliverTo: t('Deliver to', 'التوصيل إلى'),
    where: t('Where should we deliver?', 'أين نوصل طلبك؟'),
    sameDayUntil: t('Same-day until {time}', 'توصيل اليوم للطلبات قبل {time}'),
    nextDay: t('Next-day delivery', 'التوصيل في اليوم التالي'),
    sameDay: t('Same-day', 'نفس اليوم'),
    orderWithin: t('Order within', 'اطلب خلال'),
    forToday: t('for delivery today', 'للتوصيل اليوم'),
    track: t('Track an order', 'تتبّع الطلب'),
    featured: t('Featured', 'مختارات'),
    previous: t('Previous slide', 'السابق'),
    nextSlide: t('Next slide', 'التالي'),
    pause: t('Pause slides', 'إيقاف'),
    play: t('Play slides', 'تشغيل'),
    next: t('Next', 'التالي'),
    occasions: t('Find it by occasion', 'اختر حسب المناسبة'),
    back: t('Back', 'السابق'),
    more: t('More', 'المزيد'),
    loved: t('Loved this week', 'الأكثر حباً هذا الأسبوع'),
    lovedSub: t('Hand-tied in our studio every morning.', 'تُنسّق يدوياً في الاستوديو كل صباح.'),
    viewAll: t('View all', 'عرض الكل'),
    seeAll: t('See all bouquets', 'كل الباقات'),
    newArrivals: t('New arrivals', 'وصل حديثاً'),
    byFlower: t('Shop by flower', 'تسوّق حسب الزهرة'),
    todayTitle: t('Need it today?', 'تحتاجها اليوم؟'),
    todayText: t(
      'Order by {time} and we deliver across Dubai today.',
      'اطلب حتى {time} ونوصل في دبي اليوم.',
    ),
    closedTitle: t('Need it tomorrow?', 'تحتاجها غداً؟'),
    closedText: t(
      'Today’s same-day orders are closed. Order now for delivery tomorrow.',
      'انتهى وقت التوصيل اليوم. اطلب الآن للتوصيل غداً.',
    ),
    timeLeft: t('Time left for delivery today', 'الوقت المتبقي للتوصيل اليوم'),
    hrs: t('hrs', 'ساعة'),
    min: t('min', 'دقيقة'),
    sec: t('sec', 'ثانية'),
    shopSameDay: t('Shop same-day', 'تسوّق لليوم'),
    promise: t('Our promise', 'وعدنا'),
    options: t('options', 'خيارات'),
    addToCart: t('Add to cart', 'أضف إلى السلة'),
    newsTitle: t('New collections, first', 'كن أول من يرى الجديد'),
    newsText: t(
      'One email when a new collection or seasonal edit arrives. Never daily.',
      'رسالة واحدة عند وصول مجموعة جديدة. ليست يومية.',
    ),
    emailLabel: t('Email address', 'البريد الإلكتروني'),
    emailPlaceholder: t('Your email address', 'بريدك الإلكتروني'),
    subscribe: t('Subscribe', 'اشترك'),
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
  },
  checkout: {
    trackTitle: t('Track your order', 'تتبع طلبك'),
    trackLead: t(
      'Enter your order number and the email you ordered with.',
      'أدخل رقم الطلب والبريد الإلكتروني الذي طلبت به.',
    ),
    orderNumber: t('Order number', 'رقم الطلب'),
    showOrder: t('Show order', 'عرض الطلب'),
    notFound: t(
      'We could not find that order. Check the number and the email.',
      'لم نجد هذا الطلب. تحقق من الرقم والبريد الإلكتروني.',
    ),
    tooMany: t('Too many tries. Please wait a minute.', 'محاولات كثيرة. انتظر دقيقة.'),
    cancelled: t('This order was cancelled.', 'تم إلغاء هذا الطلب.'),
    undelivered: t(
      'We could not deliver this order. Please contact us.',
      'تعذّر توصيل هذا الطلب. يرجى التواصل معنا.',
    ),
    paidLabel: t('Paid', 'المدفوع'),
    vat: t('VAT', 'الضريبة'),
    trackOrder: t('Track order', 'تتبع الطلب'),
    back: t('Back to cart', 'العودة إلى السلة'),
    secure: t('Secure checkout', 'دفع آمن'),
    title: t('Checkout', 'إتمام الطلب'),
    recipient: t('Recipient', 'المستلم'),
    name: t('Name', 'الاسم'),
    yourName: t('Your name', 'اسمك'),
    mobile: t('Mobile', 'الجوال'),
    countryCode: t('Country code', 'رمز الدولة'),
    city: t('City', 'المدينة'),
    area: t('Area', 'المنطقة'),
    address: t('Building, villa or street', 'المبنى أو الفيلا أو الشارع'),
    note: t('Note for the driver', 'ملاحظة للسائق'),
    next: t('Continue', 'متابعة'),
    when: t('Delivery time', 'موعد التوصيل'),
    day: t('Delivery day', 'يوم التوصيل'),
    today: t('Today', 'اليوم'),
    tomorrow: t('Tomorrow', 'غداً'),
    pick: t('Pick date & time', 'التاريخ والوقت'),
    upTo: t('Up to 2 months', 'حتى شهرين'),
    chooseDate: t('Choose a date', 'اختر التاريخ'),
    chooseTime: t('Choose a time', 'اختر الوقت'),
    prevMonth: t('Previous month', 'الشهر السابق'),
    nextMonth: t('Next month', 'الشهر التالي'),
    backDate: t('Back to the date', 'العودة إلى التاريخ'),
    close: t('Close', 'إغلاق'),
    card: t('Card message', 'رسالة البطاقة'),
    message: t('Message', 'الرسالة'),
    from: t('From', 'من'),
    anon: t('Keep my name off the card', 'لا تكتب اسمي على البطاقة'),
    noMessage: t('No message', 'بدون رسالة'),
    you: t('Your details', 'بياناتك'),
    email: t('Email', 'البريد الإلكتروني'),
    payment: t('Payment', 'الدفع'),
    cod: t('Cash on delivery', 'الدفع عند الاستلام'),
    codNote: t('Pay when it is delivered.', 'ادفع عند التسليم.'),
    place: t('Place order', 'تأكيد الطلب'),
    placing: t('Placing your order', 'جارٍ تأكيد طلبك'),
    terms: t(
      'By placing your order you agree to our terms of sale.',
      'بتأكيد طلبك فإنك توافق على شروط البيع.',
    ),
    summary: t('Order summary', 'ملخص الطلب'),
    edit: t('Edit', 'تعديل'),
    stems: t('stems', 'ساق'),
    subtotal: t('Subtotal', 'المجموع الفرعي'),
    discount: t('Discount', 'الخصم'),
    delivery: t('Delivery', 'التوصيل'),
    total: t('Total', 'الإجمالي'),
    required: t('Please fill this in.', 'يرجى تعبئة هذا الحقل.'),
    badEmail: t('Check this email address.', 'تحقق من البريد الإلكتروني.'),
    badPhone: t('Check this number.', 'تحقق من الرقم.'),
    noDelivery: t(
      'We cannot deliver this cart there yet.',
      'لا يمكننا توصيل هذه السلة إلى هناك حالياً.',
    ),
    slotGone: t(
      'That time is no longer free. Please choose another.',
      'هذا الموعد لم يعد متاحاً. اختر موعداً آخر.',
    ),
    belowMin: t(
      'This order is below the minimum for that area.',
      'الطلب أقل من الحد الأدنى لهذه المنطقة.',
    ),
    noStock: t('Something in your cart is out of stock.', 'أحد المنتجات في سلتك غير متوفر.'),
    totalChanged: t(
      'The total changed. Please check it and place the order again.',
      'تغيّر الإجمالي. راجعه ثم أكّد الطلب من جديد.',
    ),
    noCod: t(
      'Cash on delivery is not available for this order.',
      'الدفع عند الاستلام غير متاح لهذا الطلب.',
    ),
    failed: t('Something went wrong. Please try again.', 'حدث خطأ. حاول مرة أخرى.'),
    thanks: t('Thank you', 'شكراً لك'),
    order: t('Order', 'الطلب'),
    copy: t('Copy order number', 'نسخ رقم الطلب'),
    copied: t('Order number copied', 'تم نسخ رقم الطلب'),
    progress: t('Order progress', 'حالة الطلب'),
    received: t('Received', 'تم الاستلام'),
    arranging: t('Being arranged', 'قيد التنسيق'),
    onWay: t('On the way', 'في الطريق'),
    delivered: t('Delivered', 'تم التوصيل'),
    deliverTo: t('Delivering to', 'التوصيل إلى'),
    whenShort: t('When', 'الموعد'),
    payOnDelivery: t('To pay on delivery', 'المبلغ المطلوب عند التسليم'),
    shopMore: t('Keep shopping', 'متابعة التسوق'),
  },
  searchHint: {
    start: t('Search for ', 'ابحث عن '),
    words: [
      t('red roses', 'ورد أحمر'),
      t('birthday flowers', 'ورد عيد الميلاد'),
      t('white tulips', 'توليب أبيض'),
      t('flower boxes', 'صناديق الورد'),
      t('a thank you bouquet', 'باقة شكر'),
      t('same-day delivery', 'توصيل اليوم'),
    ],
  },
  phone: '+971 50 794 6622',
  whatsapp: 'https://api.whatsapp.com/send?phone=971507946622',
  /** Page addresses; a social link without one is not shown. */
  social: SOCIAL,
  payments: [
    ['visa.svg', 'Visa'],
    ['mastercard.svg', 'Mastercard'],
    ['applepay.svg', 'Apple Pay'],
    ['googlepay.svg', 'Google Pay'],
    ['ccavenue.png', 'CCAvenue'],
  ] as Array<[string, string]>,
  menu: [
    {
      label: t('Occasions', 'المناسبات'),
      columns: [
        {
          title: t('Celebrate', 'احتفل'),
          categories: ['birthday', 'congratulations', 'graduation', 'new-born', 'wedding'],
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
      all: { label: t('All occasions', 'كل المناسبات'), path: '/occasions' },
      features: [
        { category: 'birthday', label: t('Birthday favourites', 'مختارات أعياد الميلاد') },
        { category: 'love-romance', label: t('Love & Romance', 'الحب والرومانسية') },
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
      all: { label: t('All flowers', 'كل الزهور'), path: '/flowers' },
      features: [
        { category: 'roses', label: t('Roses', 'الورد') },
        { category: 'tulips', label: t('Tulips', 'التوليب') },
      ],
    },
    { label: t('Flower boxes', 'صناديق الورد'), path: '/search?q=box' },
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
        { collection: 'signature', label: t('The Signature edit', 'التشكيلة المميزة') },
        { collection: 'new-arrivals', label: t('New arrivals', 'وصل حديثاً') },
      ],
    },
    { label: t('Gifts & add-ons', 'الهدايا والإضافات'), path: '/gifts', needs: 'gifts' },
  ] as MenuItem[],
  slides: [
    {
      photo: `${STUDIO}DSC_1409_DONE-scaled.jpg`,
      position: '50% 55%',
      eyebrow: t('Same-day across Dubai', 'التوصيل في نفس اليوم في دبي'),
      title: [
        t('Hand-tied this morning,', 'نُنسّقها صباحاً،'),
        t('at the door tonight', 'وتصل الليلة'),
      ],
      text: t(
        'Order by {time} and your bouquet leaves our studio the same day.',
        'اطلب حتى {time} وتغادر باقتك الاستوديو في اليوم نفسه.',
      ),
      closed: t(
        'Order today and your bouquet is tied fresh for tomorrow.',
        'اطلب اليوم وننسّق باقتك طازجة للغد.',
      ),
      cta: t('Shop same-day', 'تسوّق لليوم'),
      name: t('Rosé Reverie', 'Rosé Reverie'),
      path: '/flowers',
    },
    {
      photo: `${STUDIO}DSC_0996_MADE-scaled.jpg`,
      position: '50% 60%',
      eyebrow: t('The Signature edit', 'التشكيلة المميزة'),
      title: [t('Quiet, generous,', 'هادئة، سخية،'), t('unmistakably Matilda', 'وبلمسة ماتيلدا')],
      text: t(
        'Nine compositions designed in our studio, in soft whites and blush.',
        'تسعة تنسيقات صُممت في الاستوديو بالأبيض والوردي الهادئ.',
      ),
      cta: t('Discover the edit', 'اكتشف التشكيلة'),
      name: t('The Signature edit', 'التشكيلة المميزة'),
      path: '/collections/signature',
    },
    {
      photo: `${STUDIO}IMG_9722-scaled.jpg`,
      position: '50% 50%',
      eyebrow: t('Flower boxes', 'صناديق الورد'),
      title: [t('Made to be opened,', 'صُممت لتُفتح'), t('like a present', 'كالهدية')],
      text: t(
        'Roses and hydrangea arranged in a keepsake box.',
        'ورد وهيدرانجيا في صندوق يُحتفظ به.',
      ),
      cta: t('Shop flower boxes', 'تسوّق الصناديق'),
      name: t('Flower boxes', 'صناديق الورد'),
      path: '/search?q=box',
    },
    {
      photo: `${STUDIO}DSC_1114_DONE-scaled.jpg`,
      position: '50% 50%',
      eyebrow: t('Love & Romance', 'الحب والرومانسية'),
      title: [t('Say it in red,', 'قلها بالأحمر،'), t('say it beautifully', 'قلها بأجمل طريقة')],
      text: t(
        'Deep red roses, hand-wrapped and ribboned for the one you mean.',
        'ورد أحمر داكن، مغلّف يدوياً ومزيّن بشريطة لمن تحب.',
      ),
      cta: t('Shop romance', 'تسوّق الرومانسية'),
      name: t('Eternal Flame', 'Eternal Flame'),
      path: '/love-romance',
    },
  ],
  occasions: [
    'birthday',
    'love-romance',
    'congratulations',
    'new-born',
    'appreciation-thank-you',
    'get-well-soon',
    'friendship',
    'sympathy-support',
    'for-her',
    'for-him',
  ],
  tabs: TABS,
  /** The shop's side panel: the occasion pages, who a gift is for, and flower kinds. */
  shopOccasions: [
    'birthday',
    'congratulations',
    'love-romance',
    'appreciation-thank-you',
    'graduation',
    'new-born',
    'get-well-soon',
    'sympathy-support',
    'wedding',
  ],
  forWhom: ['for-her', 'for-him', 'for-family', 'for-friends', 'for-kids'],
  flowerKinds: ['roses', 'tulips', 'orchids', 'mixed-bouquets', 'seasonal-flowers'],
  stemSizes: [
    { key: 'petite', label: t('Petite', 'صغير'), from: 0, to: 15 },
    { key: 'classic', label: t('Classic', 'كلاسيكي'), from: 16, to: 30 },
    { key: 'grand', label: t('Grand', 'كبير'), from: 31, to: 999 },
  ],
  /** The picture tile after the sixth product of a list. */
  shopTile: {
    photo: `${STUDIO}DSC_1344_DONE-scaled.jpg`,
    text: t('Arranged by hand, every morning', 'تُنسّق يدوياً كل صباح'),
  },
  banners: [
    {
      photo: `${STUDIO}DSC_0996_MADE-scaled.jpg`,
      position: '50% 60%',
      title: t('The Signature edit', 'التشكيلة المميزة'),
      text: t('Compositions designed in our studio.', 'تنسيقات مصممة في الاستوديو.'),
      path: '/collections/signature',
    },
    {
      photo: `${STUDIO}IMG_9722-scaled.jpg`,
      position: '50% 50%',
      title: t('Flower boxes', 'صناديق الورد'),
      text: t('Arranged to open like a present.', 'منسّقة لتُفتح كالهدية.'),
      path: '/search?q=box',
    },
  ],
  flowers: [
    { category: 'roses' },
    { category: 'tulips' },
    { category: 'mixed-bouquets' },
    { q: 'box', label: t('Flower boxes', 'صناديق الورد') },
  ] as Array<{ category?: string; q?: string; label?: Text }>,
  promises: [
    {
      icon: 'flower',
      title: t('Hand-tied each morning', 'تُنسّق كل صباح'),
      text: t('In our Dubai studio, never pre-made.', 'في الاستوديو بدبي، وليست جاهزة مسبقاً.'),
    },
    {
      icon: 'van',
      title: t('Same-day delivery', 'توصيل في نفس اليوم'),
      text: t('Across Dubai when you order by {time}.', 'في دبي عند الطلب قبل {time}.'),
      closed: t('Across Dubai.', 'في أنحاء دبي.'),
    },
    {
      icon: 'card',
      title: t('A card, written for you', 'بطاقة مكتوبة لك'),
      text: t('Free message card with every order.', 'بطاقة رسالة مجانية مع كل طلب.'),
    },
    {
      icon: 'lock',
      title: t('Secure payment', 'دفع آمن'),
      text: t('Card, Apple Pay or cash on delivery.', 'بطاقة أو Apple Pay أو عند الاستلام.'),
    },
  ] as Array<{ icon: 'flower' | 'van' | 'card' | 'lock'; title: Text; text: Text; closed?: Text }>,
  footer: [
    {
      title: t('Shop', 'تسوّق'),
      links: [
        [t('Occasions', 'المناسبات'), '/occasions'],
        [t('Flowers', 'الزهور'), '/flowers'],
        [t('Collections', 'المجموعات'), '/collections/signature'],
        [t('Gifts & add-ons', 'الهدايا والإضافات'), '/gifts'],
      ],
    },
    {
      title: t('Help', 'المساعدة'),
      links: [
        [t('Track an order', 'تتبّع الطلب'), '/track'],
        [t('Delivery areas and times', 'مناطق وأوقات التوصيل'), '/pages/delivery'],
        [t('Questions and answers', 'الأسئلة الشائعة'), '/pages/faq'],
        [t('Contact us', 'اتصل بنا'), '/pages/contact'],
      ],
    },
    {
      title: t('Matilda', 'ماتيلدا'),
      links: [
        [t('Our story', 'قصتنا'), '/pages/our-story'],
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
