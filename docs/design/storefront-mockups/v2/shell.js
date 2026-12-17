/* Shared by the version 2 page mockups: header, footer, bag, search, language. Design only. */
(() => {
  const M = 'http://localhost:4000/api/v1/media/01a211a0-d43b-704f-a99f-aaa7df1472db/';
  const $ = (q, el = document) => el.querySelector(q), $$ = (q, el = document) => [...el.querySelectorAll(q)];
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const page = document.body.dataset.page, slim = document.body.dataset.shell === 'slim';
  let AR = localStorage.getItem('mf-lang') === 'ar';

  const I = {
    arrow: '<svg class="flip" width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h15m-6-6 6 6-6 6" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    back: '<svg class="flip" width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12H5m6-6-6 6 6 6" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    chev: '<svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="m2 3.5 3 3 3-3" fill="none" stroke="currentColor" stroke-width="1.2"/></svg>',
    close: '<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>',
    search: '<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="m15.5 15.5 5 5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>',
    pin: '<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s-6.5-6.1-6.5-11a6.5 6.5 0 0 1 13 0c0 4.9-6.5 11-6.5 11Z" fill="none" stroke="currentColor" stroke-width="1.4"/><circle cx="12" cy="10" r="2.3" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>',
    user: '<svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8.5" r="3.8" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M4.5 20.5c1.2-3.6 4.1-5.5 7.5-5.5s6.3 1.9 7.5 5.5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>',
    heart: '<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20s-7.5-4.6-7.5-10A4.3 4.3 0 0 1 12 7.6 4.3 4.3 0 0 1 19.5 10c0 5.4-7.5 10-7.5 10Z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>',
    bag: '<svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 8h14l-1 12.5H6L5 8Z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M9 10V6.5a3 3 0 0 1 6 0V10" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>',
    lock: '<svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="10" width="14" height="10" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M8 10V7a4 4 0 0 1 8 0v3" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>',
    plus: '<svg class="p" width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
    menu: '<svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 7h17M3.5 12h17M3.5 17h17" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>',
  };

  /* words: shell first, pages add their own with MF.words() */
  const W = {
    deliverto: ['Deliver to', 'التوصيل إلى'], sameday: ['Same-day', 'نفس اليوم'], occasions: ['Occasions', 'المناسبات'],
    flowers: ['Flowers', 'الزهور'], boxes: ['Flower boxes', 'صناديق الورد'], collections: ['Collections', 'المجموعات'],
    gifts: ['Gifts & add-ons', 'الهدايا والإضافات'], orderwithin: ['Order within', 'اطلب خلال'], fortoday: ['for delivery today', 'للتوصيل اليوم'],
    where: ['Where should we deliver?', 'أين نوصل طلبك؟'], from: ['From', 'من'], bag: ['Your cart', 'سلتك'], subtotal: ['Subtotal', 'المجموع'],
    checkout: ['Checkout', 'إتمام الطلب'], viewbag: ['View cart', 'عرض السلة'], added: ['Added to your cart', 'أضيف إلى سلتك'],
    empty: ['Your cart is empty.', 'سلتك فارغة.'], addtobag: ['Add to cart', 'أضف إلى السلة'], today: ['Today', 'اليوم'],
    arrivestoday: ['Arrives today', 'يصل اليوم'], arrivestomorrow: ['Arrives tomorrow', 'يصل غداً'], securecheckout: ['Secure checkout', 'دفع آمن'],
    backtobag: ['Back to cart', 'العودة للسلة'], search: ['Search', 'بحث'], searchph: ['Search bouquets, flowers or occasions', 'ابحث عن باقة أو زهرة أو مناسبة'],
    choose: ['Choose size', 'اختر الحجم'], options: ['options', 'خيارات'], addone: ['Add to cart', 'أضف إلى السلة'], size: ['Size', 'الحجم'], stems: ['stems', 'وردة'], details: ['Full details', 'كل التفاصيل'], close: ['Close', 'إغلاق'],
    delivery: ['Delivery', 'التوصيل'], total: ['Total', 'الإجمالي'], qty: ['Quantity', 'الكمية'],
  };
  const t = (k) => (W[k] ? W[k][AR ? 1 : 0] : k);
  const aed = (n) => (AR ? 'د.إ ' : 'AED ') + Number(n).toLocaleString('en');
  const pic = (id, s = 'medium') => M + id + '/' + s;
  const P = (typeof PRODUCTS === 'undefined' ? [] : PRODUCTS).map(([slug, name, price, imgs, cats, colours, stems], i) => ({
    slug, name, price, imgs, cats, colours, stems, today: i % 3 !== 2,
    sizes: (typeof VARIATIONS === 'undefined' ? {} : VARIATIONS)[slug] || [],
  }));
  const bySlug = (s) => P.find((p) => p.slug === s);
  const listeners = [];
  const SOON = 'Today, 5 PM – 7 PM';

  /* ---------- markup ---------- */
  const nav = [['home-v2.html', 'Home'], ['shop.html', 'Shop'], ['product.html', 'Product'], ['cart.html', 'Cart'], ['checkout.html', 'Checkout'], ['thank-you.html', 'Thank you'], ['account.html#login', 'Account']];
  document.body.insertAdjacentHTML('afterbegin', `<nav class="mocknote" aria-label="Mockup pages">${nav.map(([h, n]) => `<a href="${h}" ${location.pathname.endsWith(h.split('#')[0]) ? 'aria-current="page"' : ''}>${n}</a>`).join('')}<span>Design mockup, version 2 · not a working shop</span><button id="mockreset" style="color:#aaa;text-decoration:underline">Reset demo cart</button></nav>`);
  document.getElementById('mockreset').onclick = () => { ['mf-bag2', 'mf-order2'].forEach((k) => localStorage.removeItem(k)); location.reload(); };
  const mega = (id, cols, feat) => `<div class="mega" id="${id}" hidden>${cols.map(([h, l]) => `<div><h3>${h}</h3><ul>${l.map((x) => `<li><a href="shop.html">${x}</a></li>`).join('')}</ul></div>`).join('')}<div class="mfeat">${feat.map(([n, s]) => { const p = bySlug(s); return p ? `<a href="product.html"><figure><img alt="" src="${pic(p.imgs[0])}"></figure>${n}<small>${t('from')} ${aed(p.price)}</small></a>` : ''; }).join('')}</div></div>`;
  const header = slim
    ? `<header class="site slim" id="site"><div class="row1"><a class="back" href="cart.html">${I.back}<span data-t="backtobag">Back to cart</span></a><a class="logo" href="home-v2.html"><img alt="Matilda Flower" src="../../../apps/storefront/public/brands/matilda-flower/logo.png"></a><p class="secure">${I.lock}<span data-t="securecheckout">Secure checkout</span></p></div></header>`
    : `<header class="site" id="site">
  <div class="row1">
    <button class="ico menubtn" id="menubtn" aria-label="Menu">${I.menu}</button>
    <a class="logo" href="home-v2.html"><img alt="Matilda Flower" src="../../../apps/storefront/public/brands/matilda-flower/logo.png"></a>
    <form class="search" role="search" id="searchform"><label class="vh" for="q" data-t="search">Search</label><input id="q" type="search" autocomplete="off">${I.search}</form>
    <div class="right">
      <button class="where" id="wherebtn" aria-expanded="false" aria-controls="wherebox">${I.pin}<span><small data-t="deliverto">Deliver to</small><b><span data-area>Dubai</span>${I.chev}</b></span></button>
      <button class="langbtn" data-switch></button>
      <button class="ico searchico" id="searchico" aria-label="Search">${I.search}</button>
      <a class="ico hide-s" href="account.html#login" aria-label="Account">${I.user}</a>
      <button class="ico hide-s" aria-label="Saved">${I.heart}<span class="badge" id="savedcount" hidden>0</span></button>
      <button class="ico" id="bagbtn" aria-label="Cart">${I.bag}<span class="badge" id="bagcount" hidden>0</span></button>
    </div>
  </div>
  <div class="phonerow"><button id="wherebtn2">${I.pin.replace(/20/g, '16')}<span data-t="deliverto">Deliver to</span> <b data-area>Dubai</b>${I.chev}</button><button data-switch></button></div>
  <div class="row2">
    <nav class="cats-nav" aria-label="Shop">
      <a class="mm sd" href="shop.html#today"><i class="dot" aria-hidden="true"></i><span data-t="sameday">Same-day</span></a>
      <button class="mm" aria-expanded="false" aria-controls="mm-occ"><span data-t="occasions">Occasions</span>${I.chev}</button>
      <button class="mm" aria-expanded="false" aria-controls="mm-flo"><span data-t="flowers">Flowers</span>${I.chev}</button>
      <a class="mm" href="shop.html" data-t="boxes" ${page === 'shop' ? 'aria-current="page"' : ''}>Flower boxes</a>
      <button class="mm" aria-expanded="false" aria-controls="mm-col"><span data-t="collections">Collections</span>${I.chev}</button>
      <a class="mm" href="shop.html" data-t="gifts">Gifts &amp; add-ons</a>
    </nav>
    <p class="cutoff"><span data-t="orderwithin">Order within</span> <b id="cut">2h 14m</b> <span data-t="fortoday">for delivery today</span></p>
  </div>
  ${mega('mm-occ', [['Celebrate', ['Birthday', 'Congratulations', 'Graduation', 'New Born', 'Wedding']], ['Say it with flowers', ['Love & Romance', 'Thank You', 'Get Well Soon', 'Sympathy', 'Friendship']], ['For whom', ['For her', 'For him', 'For family', 'For friends', 'For kids']]], [['Birthday favourites', 'celebration-blooms-2'], ['Love & Romance', 'red-roses-box']])}
  ${mega('mm-flo', [['By flower', ['Roses', 'Tulips', 'Orchids', 'Mixed bouquets', 'Seasonal flowers']], ['By colour', ['Red', 'Pink', 'White', 'Purple', 'Blue', 'Peach']], ['By size', ['Petite, up to 15 stems', 'Classic, 16 to 30 stems', 'Grand, 31 stems and more']]], [['Roses', 'sunrise-rose-bouquet'], ['Tulips', 'bloom-tulip-bouquet']])}
  ${mega('mm-col', [['Collections', ['Signature', 'New arrivals', 'Best sellers']], ['Seasons', ['Spring', 'Summer', 'Autumn', 'Winter']], ['Offers', ['Holiday collections', 'Festive offers', 'End of season']]], [['The Signature edit', 'matilda-signature'], ['New arrivals', 'whispering-elegance']])}
  <div class="pop" id="wherebox" role="dialog" aria-labelledby="whereh" hidden>
    <h2 id="whereh" data-t="where">Where should we deliver?</h2>
    <div class="areas" id="areas" role="listbox" aria-labelledby="whereh"></div>
    <p class="branchnote" aria-live="polite"><i class="dot" aria-hidden="true"></i><span id="branchnote"></span></p>
  </div>
</header>`;
  $('.mocknote').insertAdjacentHTML('afterend', header);
  const sel = (en, ar) => (AR ? ar : en);
  document.body.insertAdjacentHTML('beforeend', `
<footer class="foot ${slim ? 'slim' : ''}">
  ${slim ? '' : `<div class="fcols"><div><p class="fmark">Matilda Flower</p></div>
    <div><h3>Shop</h3><ul><li><a href="shop.html">Occasions</a></li><li><a href="shop.html">Flowers</a></li><li><a href="shop.html">Collections</a></li><li><a href="shop.html">Gifts &amp; add-ons</a></li></ul></div>
    <div><h3>Help</h3><ul><li><a href="thank-you.html">Track an order</a></li><li><a href="#">Delivery areas and times</a></li><li><a href="#">Questions and answers</a></li><li><a href="#">Contact us</a></li></ul></div>
    <div><h3>Matilda</h3><ul><li><a href="#">Our story</a></li><li><a href="#">Corporate orders</a></li><li><a href="https://matildacake.com">Matilda Cake</a></li><li><a href="https://cookiesbymatilda.com">Cookies by Matilda</a></li></ul></div>
    <div><h3>Talk to us</h3><ul><li><a href="tel:+971507946622" dir="ltr">+971 50 794 6622</a></li><li><a href="#">WhatsApp us</a></li></ul></div></div>`}
  <div class="fbottom"><span>© 2026 Matilda Flower</span><nav aria-label="Legal"><a href="#">Privacy policy</a><a href="#">Terms of sale</a><a href="#">Delivery policy</a></nav><div class="pay"><span><img src="v2/pay/visa.svg" alt="Visa"></span><span><img src="v2/pay/mastercard.svg" alt="Mastercard"></span><span><img src="v2/pay/applepay.svg" alt="Apple Pay"></span><span><img src="v2/pay/googlepay.svg" alt="Google Pay"></span><span><img src="v2/pay/ccavenue.png" alt="CCAvenue"></span></div></div>
</footer>
<div class="scrim" id="scrim" hidden></div>
<div class="toast" id="toast" role="status"><span id="toasttext"></span><button type="button" id="toastbtn" hidden></button></div>
<aside class="drawer" id="bagbox" role="dialog" aria-modal="true" aria-labelledby="bagh" hidden>
  <div class="dhead"><h2 id="bagh" data-t="bag">Your cart</h2><button data-close aria-label="Close">${I.close}</button></div>
  <ul class="dlines" id="dlines"></ul>
  <div class="dfoot" id="dfoot"><div class="row"><span data-t="subtotal">Subtotal</span><b id="dsub" style="font-weight:500"></b></div><a class="btn wide" href="checkout.html" data-t="checkout">Checkout</a><a class="btn line wide" href="cart.html" data-t="viewbag">View cart</a></div>
</aside>
<div class="sbox" id="sbox" role="dialog" aria-modal="true" aria-label="Search" hidden>
  <div class="sbar">${I.search}<label class="vh" for="sq">Search</label><input id="sq" type="search" autocomplete="off"><button data-close class="u">✕</button></div>
  <div class="hits" id="hits"></div>
</div>
<nav class="mnav" id="mnav" aria-label="Menu" hidden>
  <div class="row" style="padding:10px 0;align-items:center"><img alt="Matilda Flower" src="../../../apps/storefront/public/brands/matilda-flower/logo.png" style="width:44px;height:48px;object-fit:contain"><button data-close aria-label="Close menu">${I.close}</button></div>
  <a class="plain" href="shop.html#today" style="color:var(--green)"><i class="dot" aria-hidden="true"></i><span data-t="sameday">Same-day</span></a>
  <details><summary data-t="occasions">Occasions</summary><ul><li><a href="shop.html">Birthday</a></li><li><a href="shop.html">Love &amp; Romance</a></li><li><a href="shop.html">Congratulations</a></li><li><a href="shop.html">New Born</a></li></ul></details>
  <details><summary data-t="flowers">Flowers</summary><ul><li><a href="shop.html">Roses</a></li><li><a href="shop.html">Tulips</a></li><li><a href="shop.html">Orchids</a></li><li><a href="shop.html">Mixed bouquets</a></li></ul></details>
  <details><summary data-t="collections">Collections</summary><ul><li><a href="shop.html">Signature</a></li><li><a href="shop.html">New arrivals</a></li><li><a href="shop.html">Best sellers</a></li></ul></details>
  <a class="plain" href="shop.html" data-t="boxes">Flower boxes</a><a class="plain" href="account.html#login">Account</a><a class="plain" href="thank-you.html">Track an order</a>
</nav>`);
  void sel;

  /* ---------- panels: one at a time, Escape closes, focus returns ---------- */
  let openEl = null, opener = null;
  function openP(el, from, scrim = true) { closeP(); openEl = el; opener = from; el.hidden = false; $('#scrim').hidden = !scrim; ($('input,button,a', el) || el).focus(); }
  function closeP() { if (!openEl) return; openEl.hidden = true; $('#scrim').hidden = true; $('#wherebtn')?.setAttribute('aria-expanded', 'false'); opener?.focus?.(); openEl = null; }
  addEventListener('keydown', (e) => { if (e.key === 'Escape') { closeP(); mmOpen(null); } });
  $('#scrim').onclick = () => { closeP(); mmOpen(null); };
  $$('[data-close]').forEach((b) => b.addEventListener('click', closeP));

  /* header behaviour */
  let lastY = 0;
  addEventListener('scroll', () => { const y = Math.max(0, scrollY); if (slim) return; if (y <= 180) { $('#site').classList.remove('compact'); lastY = y; } else if (Math.abs(y - lastY) > 12) { $('#site').classList.toggle('compact', y > lastY); lastY = y; } }, { passive: true });
  const mmBtns = $$('button.mm'); let mmT;
  function mmOpen(b) { mmBtns.forEach((x) => { const on = x === b; x.setAttribute('aria-expanded', on); document.getElementById(x.getAttribute('aria-controls')).hidden = !on; }); }
  mmBtns.forEach((b) => { b.onclick = () => mmOpen(b.getAttribute('aria-expanded') === 'true' ? null : b); b.onmouseenter = () => { clearTimeout(mmT); mmT = setTimeout(() => mmOpen(b), 120); }; });
  $('#site').onmouseleave = () => { clearTimeout(mmT); mmT = setTimeout(() => mmOpen(null), 200); };
  $('#site').onmouseenter = () => clearTimeout(mmT);

  /* delivery place: customers choose a city; the branch is the shop's business */
  const CITIES = { Dubai: 'دبي', 'Abu Dhabi': 'أبوظبي', Sharjah: 'الشارقة', Ajman: 'عجمان' };
  let city = localStorage.getItem('mf-area'); if (!CITIES[city]) { city = 'Dubai'; localStorage.setItem('mf-area', city); }
  const cityName = (c) => (document.documentElement.lang === 'ar' ? CITIES[c] : c);
  function showArea() {
    $$('[data-area]').forEach((x) => (x.textContent = cityName(city)));
    const note = $('#branchnote'), ar = document.documentElement.lang === 'ar';
    if (note) note.textContent = city === 'Dubai' ? (ar ? 'توصيل اليوم للطلبات قبل 10 مساءً' : 'Same-day until 10 PM') : (ar ? 'التوصيل في اليوم التالي' : 'Next-day delivery');
  }
  function renderAreas() { $('#areas').innerHTML = Object.keys(CITIES).map((c) => `<button role="option" aria-selected="${city === c}" data-a="${c}"><span>${cityName(c)}</span></button>`).join(''); showArea(); }
  if (!slim) {
    $('#areas').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; city = b.dataset.a; localStorage.setItem('mf-area', city); renderAreas(); setTimeout(closeP, 250); };
    const openWhere = (from) => { renderAreas(); $('#wherebtn').setAttribute('aria-expanded', 'true'); openP($('#wherebox'), from, false); };
    $('#wherebtn').onclick = (e) => (openEl?.id === 'wherebox' ? closeP() : openWhere(e.currentTarget));
    $('#wherebtn2').onclick = (e) => openWhere(e.currentTarget);
    document.addEventListener('click', (e) => { if (openEl?.id === 'wherebox' && !openEl.contains(e.target) && !e.target.closest('#wherebtn,#wherebtn2')) closeP(); });
    $('#menubtn').onclick = (e) => openP($('#mnav'), e.currentTarget);
    showArea();
  }

  /* search */
  function runSearch() { const q = $('#sq').value.trim().toLowerCase(); const list = P.filter((p) => !q || p.name.toLowerCase().includes(q)).slice(0, q ? 12 : 6); $('#hits').innerHTML = list.map((p) => { const i = p.name.toLowerCase().indexOf(q); const nm = q && i >= 0 ? p.name.slice(0, i) + '<mark>' + p.name.slice(i, i + q.length) + '</mark>' + p.name.slice(i + q.length) : p.name; return `<a class="hit" href="product.html"><figure><img alt="" src="${pic(p.imgs[0], 'thumbnail')}"></figure><span>${nm}</span><span class="muted">${aed(p.price)}</span></a>`; }).join('') || `<p class="muted">—</p>`; }
  const openSearch = (from) => { openP($('#sbox'), from); $('#sq').value = $('#q')?.value || ''; $('#sq').focus(); runSearch(); };
  if (!slim) { $('#searchform').onsubmit = (e) => { e.preventDefault(); openSearch($('#q')); }; $('#searchico').onclick = (e) => openSearch(e.currentTarget); }
  $('#sq').oninput = runSearch;

  /* ---------- bag, kept between pages ---------- */
  const load = () => JSON.parse(localStorage.getItem('mf-bag2') || 'null');
  let bag = load();
  if (!bag) { bag = [
    { slug: 'pastel-rose-box', size: '15 stems', price: 289, qty: 1, extras: [['Gold Color Balloons', 160]], date: SOON, msg: 'Happy birthday, Sara! With love, from all of us.' },
    { slug: 'bloom-tulip-bouquet', size: '10 stems', price: 260, qty: 1, extras: [], date: SOON, msg: '' },
  ]; localStorage.setItem('mf-bag2', JSON.stringify(bag)); }
  const save = () => { localStorage.setItem('mf-bag2', JSON.stringify(bag)); renderBag(); listeners.forEach((f) => f('bag')); };
  const lineTotal = (l) => (l.price + l.extras.reduce((s, x) => s + x[1], 0)) * l.qty;
  const subtotal = () => bag.reduce((s, l) => s + lineTotal(l), 0);
  function renderBag() {
    const n = bag.reduce((s, l) => s + l.qty, 0), c = $('#bagcount');
    if (c) { c.textContent = n; c.hidden = !n; $('#bagbtn').setAttribute('aria-label', 'Cart, ' + n + (n === 1 ? ' item' : ' items')); }
    $('#dlines').innerHTML = bag.length ? bag.map((l) => { const p = bySlug(l.slug); return `<li class="dline"><figure><img alt="" src="${pic(p.imgs[0], 'thumbnail')}"></figure><div>${p.name}<small>${l.size}${l.extras.length ? ' · +' + l.extras.length : ''}</small><small>${t('qty')} ${l.qty}</small></div><span>${aed(lineTotal(l))}</span></li>`; }).join('') : `<li class="muted" style="padding:32px 0">${t('empty')}</li>`;
    $('#dfoot').hidden = !bag.length; $('#dsub').textContent = aed(subtotal());
  }
  function toast(text, label, fn) { $('#toasttext').textContent = text; const b = $('#toastbtn'); b.textContent = label || ''; b.hidden = !label; b.onclick = () => { $('#toast').classList.remove('show'); fn?.(); }; const el = $('#toast'); el.classList.add('show'); clearTimeout(el._h); el._h = setTimeout(() => el.classList.remove('show'), 3600); }
  const openBag = () => { $('#toast').classList.remove('show'); renderBag(); openP($('#bagbox'), $('#bagbtn')); };
  if (!slim) $('#bagbtn').onclick = () => (page === 'cart' ? scrollTo({ top: 0, behavior: 'smooth' }) : openBag());
  function addToBag(line, img, ask) {
    const same = bag.find((l) => l.slug === line.slug && l.size === line.size && JSON.stringify(l.extras) === JSON.stringify(line.extras));
    same ? (same.qty += line.qty) : bag.push(line);
    const target = $('#bagbtn') || $('.logo');
    if (img && !reduce) window.flyToBag(img, target);
    setTimeout(() => { save(); const c = $('#bagcount'); if (c) { c.classList.remove('bump'); void c.offsetWidth; c.classList.add('bump'); } }, img && !reduce ? 760 : 0);
    const p = bySlug(line.slug), keys = (typeof ADDONS_OF === 'undefined' ? {} : ADDONS_OF)[line.slug] || [];
    const offered = ask && window.extrasPick && setTimeout(() => window.extrasPick({
      name: p.name, image: pic(p.imgs[0], 'thumbnail'), detail: (line.qty > 1 ? line.qty + ' × ' : '') + line.size, aed,
      groups: keys.map((k) => [k, ADDONS[k]]),
      onAdd: (chosen, msg) => { const l = same || line; l.extras = [...l.extras, ...chosen]; if (msg) l.msg = msg; save(); toast(p.name + ' · ' + t('added').toLowerCase(), t('viewbag'), openBag); },
      onBag: openBag,
    }), img && !reduce ? 820 : 0);
    if (!offered || !keys.length) toast(p.name + ' · ' + t('added').toLowerCase(), t('viewbag'), openBag);
  }

  /* a product with several sizes asks which one before it goes in the bag */
  const addonsOf = (slug) => ((typeof ADDONS_OF === 'undefined' ? {} : ADDONS_OF)[slug] || []).map((k) => [k, ADDONS[k]]);
  const quick = (p, from) => window.quickPick({ name: p.name, image: pic(p.imgs[0]), sizes: p.sizes, groups: addonsOf(p.slug), t, aed, onAdd: (c) => addToBag({ slug: p.slug, ...c, date: SOON }, from, false) });
  const chev = '<svg width="12" height="12" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const addButton = (p) => p.sizes.length > 1
    ? `<button class="cadd opts" data-add="${p.slug}" aria-haspopup="dialog" aria-label="${p.name}: ${p.sizes.length} ${t('options')}">${p.sizes.length} ${t('options')}${chev}</button>`
    : `<button class="cadd" data-add="${p.slug}" aria-label="${t('addone')}: ${p.name}">${I.plus}</button>`;

  /* product card shared by every grid */
  function card(p, i = 0, opts = {}) {
    return `<article class="card" style="--i:${i}"><div class="ph" data-imgs="${p.imgs.map((x) => pic(x)).join(' ')}"><a href="product.html" tabindex="-1" aria-hidden="true"><img alt="" loading="lazy" src="${pic(p.imgs[0])}"></a>${p.today ? `<span class="tag"><i class="dot"></i>${t('today')}</span>` : ''}<button class="heart" aria-pressed="false" aria-label="Save ${p.name}">${I.heart}</button>${opts.noAdd ? '' : addButton(p)}</div><a href="product.html" class="meta"><span>${p.name}</span><span>${aed(p.price)}</span></a><small>${p.today ? t('arrivestoday') : t('arrivestomorrow')}</small></article>`;
  }
  let saved = 0;
  document.addEventListener('click', (e) => {
    const h = e.target.closest('.heart');
    if (h) { const on = h.getAttribute('aria-pressed') !== 'true'; h.setAttribute('aria-pressed', on); h.classList.remove('beat'); void h.offsetWidth; h.classList.add('beat'); saved += on ? 1 : -1; const s = $('#savedcount'); if (s) { s.textContent = saved; s.hidden = !saved; } return; }
    const a = e.target.closest('[data-add]'); if (!a) return;
    const p = bySlug(a.dataset.add), img = $('img.on', a.closest('.ph')) || $('img', a.closest('.ph'));
    if (p.sizes.length > 1) return quick(p, img);
    addToBag({ slug: p.slug, size: p.sizes[0]?.[0] || 'Classic', price: p.sizes[0]?.[1] || p.price, qty: 1, extras: [], date: SOON, msg: '' }, img, true);
    a.classList.add('ok'); setTimeout(() => a.classList.remove('ok'), 1500);
  });
  function rowButtons(scope = document) {
    $$('.nav2', scope).forEach((nv) => { const tr = document.getElementById(nv.dataset.for); const [b, f] = $$('button', nv); const step = () => tr.clientWidth * 0.8 * (AR ? -1 : 1); b.onclick = () => tr.scrollBy({ left: -step() }); f.onclick = () => tr.scrollBy({ left: step() }); const upd = () => { const max = tr.scrollWidth - tr.clientWidth - 2, x = Math.abs(tr.scrollLeft); b.disabled = x < 2; f.disabled = x >= max; }; tr.addEventListener('scroll', upd, { passive: true }); addEventListener('resize', upd); upd(); });
  }

  /* same-day cut-off, 10 PM Dubai */
  function cutoff() { const d = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Dubai' })); const c = new Date(d); c.setHours(22, 0, 0, 0); let s = Math.floor((c - d) / 1000); const open = s > 0; if (!open) { c.setDate(c.getDate() + 1); s = Math.floor((c - d) / 1000); } return { open, s, h: Math.floor(s / 3600), m: Math.floor((s % 3600) / 60), sec: s % 60 }; }
  const tick = () => { const c = cutoff(), el = $('#cut'); if (el) el.textContent = c.h + 'h ' + String(c.m).padStart(2, '0') + 'm'; };
  tick(); setInterval(tick, 30000);

  /* ---------- language: everything with data-t, and pages re-render ---------- */
  function applyLang() {
    document.documentElement.lang = AR ? 'ar' : 'en'; document.documentElement.dir = AR ? 'rtl' : 'ltr';
    $$('[data-switch]').forEach((x) => { x.textContent = AR ? 'English' : 'العربية'; x.lang = AR ? 'en' : 'ar'; });
    $$('[data-t]').forEach((el) => { const w = W[el.dataset.t]; if (w) el.textContent = w[AR ? 1 : 0]; });
    showArea();
    if ($('#q'))
    renderBag(); listeners.forEach((f) => f('lang'));
  }
  $$('[data-switch]').forEach((b) => (b.onclick = () => { AR = !AR; localStorage.setItem('mf-lang', AR ? 'ar' : 'en'); applyLang(); }));

  window.MF = {
    $, $$, I, P, pic, aed, t, bySlug, card, toast, addToBag, openBag, rowButtons, cutoff, reduce,
    get AR() { return AR; }, get bag() { return bag; }, set bag(v) { bag = v; save(); },
    save, lineTotal, subtotal,
    words(extra) { Object.assign(W, extra); applyLang(); },
    on(fn) { listeners.push(fn); },
    studio: (n) => 'https://matildaflower.com/wp-content/uploads/2025/10/DSC_' + n + '-scaled.jpg',
  };
  applyLang();
})();
