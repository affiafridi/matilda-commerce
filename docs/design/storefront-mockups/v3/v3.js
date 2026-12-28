// Design preview version 3: shared header, cards and footer. Static mockup only.
const PHOTO = '../../../../apps/storefront/public/brands/matilda-flower/photos/';
const BRAND = '../../../../apps/storefront/public/brands/matilda-flower/';

// Names and starting prices as seen in the development shop; ratings are sample figures.
const PRODUCTS = [
  { name: 'Bloom Rose Bouquet', from: 130, img: 'DSC_1409_DONE', today: true, rating: '4.9', n: 38 },
  { name: 'Pastel Rose Box', from: 289, img: 'IMG_9722', today: true, rating: '4.8', n: 24 },
  { name: 'Velvet Symphony', from: 235, img: 'DSC_1114_DONE', today: true, rating: '5.0', n: 17 },
  { name: 'Snow Harmony', from: 229, img: 'DSC_0996_MADE', today: true, rating: '4.9', n: 21 },
  { name: 'Togetherness Bouquet', from: 130, img: 'DSC_0876_MADE', today: true, rating: '4.8', n: 42 },
  { name: 'Dewkissed Roses', from: 336, img: 'DSC_1344_DONE', today: false, rating: '4.9', n: 12 },
  { name: 'Blue Serenity', from: 252, img: 'DSC_0996_MADE', today: false, rating: '4.7', n: 9 },
  { name: 'Pink Roses Box', from: 170, img: 'IMG_9722', today: true, rating: '4.9', n: 31 },
];

const I = {
  search: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></svg>',
  user: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/></svg>',
  heart: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10Z"/></svg>',
  bag: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M5 8h14l-1 13H6L5 8Z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/></svg>',
  menu: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M3 7h18M3 12h18M3 17h18"/></svg>',
  down: '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m6 9 6 6 6-6"/></svg>',
  arrow: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M4 12h16m-6-6 6 6-6 6"/></svg>',
  pin: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21Z"/><circle cx="12" cy="9.5" r="2.5"/></svg>',
  hand: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M12 3c2 2 2 5 0 7-2-2-2-5 0-7Z"/><path d="M12 10v11M12 15c-2-1-4-1-6 0M12 13c2-1 4-1 6 0"/></svg>',
  van: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M2 6h12v10H2zM14 10h4l3 3v3h-7"/><circle cx="6" cy="17.5" r="1.8"/><circle cx="17" cy="17.5" r="1.8"/></svg>',
  card: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4"><rect x="3" y="5" width="18" height="14"/><path d="m3 6 9 7 9-7"/></svg>',
  lock: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4"><rect x="5" y="11" width="14" height="10"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>',
};

function minutesToCutoff() {
  // Cut-off 10 PM in Dubai (UTC+4).
  const now = new Date();
  const dubai = new Date(now.getTime() + (now.getTimezoneOffset() + 240) * 60000);
  const cut = new Date(dubai);
  cut.setHours(22, 0, 0, 0);
  return Math.max(0, Math.round((cut - dubai) / 60000));
}
function cutoffText() {
  const m = minutesToCutoff();
  if (m === 0) return 'Order now for tomorrow';
  return `Today if you order within ${Math.floor(m / 60)}h ${m % 60}m`;
}

function header(active) {
  const links = [
    ['Same-day', 'today'],
    ['Occasions'],
    ['Flowers'],
    ['Flower boxes'],
    ['Collections'],
    ['Gifts & extras'],
  ];
  return `
  <header class="site">
    <div class="bar">
      <button class="ico menubtn" aria-label="Menu">${I.menu}</button>
      <a class="logo" href="home.html" aria-label="Matilda Flower home"><img src="${BRAND}logo.png" alt="Matilda Flower"></a>
      <nav class="nav" aria-label="Shop">${links
        .map(([t, c]) => `<a href="#" class="${c || ''}" ${t === active ? 'aria-current="page"' : ''}>${t}</a>`)
        .join('')}</nav>
      <div class="tools">
        <button class="where">
          <b>${I.pin} Deliver to Dubai ${I.down}</b>
          <small class="cut">${cutoffText()}</small>
        </button>
        <button class="ico" aria-label="Search">${I.search}</button>
        <a class="ico acc" href="#" aria-label="Account">${I.user}</a>
        <a class="ico wish" href="#" aria-label="Saved">${I.heart}</a>
        <a class="ico" href="#" aria-label="Bag, 2 items">${I.bag}<span class="badge">2</span></a>
        <a class="lang" href="#" lang="ar">العربية</a>
      </div>
    </div>
  </header>
  <div class="m-where"><span>${I.pin.replace('18', '16').replace('18', '16')} Deliver to <b>Dubai</b></span><small class="cut">${cutoffText()}</small></div>`;
}

function card(p) {
  return `
  <article class="card">
    <a href="product.html">
      <figure>
        <img src="${PHOTO}${p.img}.webp" alt="" loading="lazy">
        ${p.today ? '<span class="tag"><i></i>Today</span>' : ''}
      </figure>
      <h3>${p.name}</h3>
    </a>
    <button class="heart" aria-label="Save ${p.name}">${I.heart}</button>
    <button class="quick">Choose size</button>
    <div class="meta"><span class="price">From AED ${p.from}</span><span class="stars"><span>★★★★★</span>${p.rating} (${p.n})</span></div>
  </article>`;
}

function footer() {
  return `
  <footer class="foot">
    <div class="foot-grid">
      <div>
        <p class="big">Flowers arranged by hand, every morning, in Dubai.</p>
        <p style="color:#b9cbbf;max-width:42ch">News of new collections and seasonal flowers, once or twice a month.</p>
        <form class="news" onsubmit="return false"><input type="email" placeholder="Your email" aria-label="Your email"><button>Sign up</button></form>
      </div>
      <div><h4>Shop</h4><ul><li><a href="#">Same-day delivery</a></li><li><a href="#">Bouquets</a></li><li><a href="#">Flower boxes</a></li><li><a href="#">Gifts & extras</a></li></ul></div>
      <div><h4>Help</h4><ul><li><a href="#">Track an order</a></li><li><a href="#">Delivery areas and times</a></li><li><a href="#">Flower care</a></li><li><a href="#">Contact us</a></li></ul></div>
      <div><h4>Matilda</h4><ul><li><a href="#">Our studio</a></li><li><a href="#">Matilda Cake</a></li><li><a href="#">Cookies by Matilda</a></li><li><a href="#">Corporate gifting</a></li></ul></div>
    </div>
    <div class="foot-low">
      <span>© 2026 Matilda Flower · <a href="#">Privacy</a> · <a href="#">Terms of sale</a> · <a href="#">Delivery policy</a></span>
      <span class="pays">
        <img src="${BRAND}pay/visa.svg" alt="Visa"><img src="${BRAND}pay/mastercard.svg" alt="Mastercard"><img src="${BRAND}pay/applepay.svg" alt="Apple Pay"><img src="${BRAND}pay/googlepay.svg" alt="Google Pay">
      </span>
    </div>
  </footer>`;
}

function mount(active) {
  document.getElementById('hdr').innerHTML = header(active);
  const f = document.getElementById('ftr');
  if (f) f.innerHTML = footer();
  document.querySelectorAll('[data-cards]').forEach((el) => {
    const [from, to] = el.dataset.cards.split(',').map(Number);
    el.innerHTML = PRODUCTS.slice(from, to).map(card).join('');
  });
  document.querySelectorAll('.tabs').forEach((t) =>
    t.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      t.querySelectorAll('button').forEach((x) => x.setAttribute('aria-selected', String(x === b)));
    }),
  );
  setInterval(() => document.querySelectorAll('.cut').forEach((c) => (c.textContent = cutoffText())), 30000);
}
