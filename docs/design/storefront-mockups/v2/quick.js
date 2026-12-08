/* The card popup: choose a size, then the add-ons window. */
window.quickPick = ({ name, image, sizes, groups = [], t, aed, onAdd }) => {
  let d = document.getElementById('quick');
  if (!d) { d = document.createElement('dialog'); d.id = 'quick'; d.className = 'quick'; d.setAttribute('aria-labelledby', 'qkname'); document.body.append(d); }
  let k = 0, n = 1;
  const x = '<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>';
  d.innerHTML = `<figure><img alt="" src="${image}"></figure><div class="qbody">
    <button class="qx" aria-label="${t('close')}">${x}</button>
    <h2 id="qkname">${name}</h2><p class="qprice" aria-live="polite"></p>
    <div class="qstep">
      <fieldset><legend>${t('size')}</legend><div class="qsizes">${sizes.map(([s, p], i) => `<label><input type="radio" name="qs" value="${i}" ${i ? '' : 'checked'}><span>${s.replace('stems', t('stems'))}<small>${aed(p)}</small></span></label>`).join('')}</div></fieldset>
      <div class="qact"><div class="qty"><button data-n="-1" aria-label="Less">−</button><output>1</output><button data-n="1" aria-label="More">+</button></div><button class="btn" data-go></button></div>
      <a class="u" href="product.html">${t('details')}</a>
    </div></div>`;
  const draw = () => {
    const p = sizes[k][1];
    d.querySelector('.qprice').textContent = aed(p);
    d.querySelector('output').textContent = n;
    d.querySelector('[data-go]').textContent = (groups.length ? window.MFX.t('next') : t('addtobag')) + ' · ' + aed(p * n);
  };
  const done = (extras = [], msg = '') => onAdd({ size: sizes[k][0], price: sizes[k][1], qty: n, extras, msg });
  d.onchange = (e) => { if (e.target.name === 'qs') { k = +e.target.value; draw(); } };
  d.onclick = (e) => {
    if (e.target === d || e.target.closest('.qx')) return d.close();
    const less = e.target.closest('.qty [data-n]');
    if (less) { n = Math.max(1, Math.min(20, n + +less.dataset.n)); return draw(); }
    if (!e.target.closest('[data-go]')) return;
    d.close();
    if (!groups.length) return done();
    window.extrasPick({ groups, aed, base: sizes[k][1] * n, onAdd: done, onBack: () => d.showModal() });
  };
  draw();
  d.showModal();
};

/* Photos of a card change one by one while the pointer rests on it. */
(() => {
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const stop = (ph) => { clearInterval(ph._cycle); ph._cycle = 0; ph.querySelectorAll('.ph a img').forEach((im, i) => im.classList.toggle('on', !i)); ph.querySelectorAll('.dots i').forEach((dot, i) => dot.classList.toggle('on', !i)); };
  document.addEventListener('pointerover', (e) => {
    if (e.pointerType === 'touch') return;
    const ph = e.target.closest('.ph[data-imgs]');
    if (!ph || ph._cycle || ph.contains(e.relatedTarget)) return;
    const urls = ph.dataset.imgs.split(' ');
    if (urls.length < 2) return;
    const link = ph.querySelector('a');
    if (!ph._ready) {
      ph._ready = true;
      urls.slice(1).forEach((u) => link.insertAdjacentHTML('beforeend', `<img alt="" src="${u}">`));
      link.querySelector('img').classList.add('on');
      ph.insertAdjacentHTML('beforeend', `<span class="dots" aria-hidden="true">${urls.map((_, i) => `<i${i ? '' : ' class="on"'}></i>`).join('')}</span>`);
    }
    const imgs = link.querySelectorAll('img'), dots = ph.querySelectorAll('.dots i');
    let at = 0;
    const go = () => { at = (at + 1) % imgs.length; imgs.forEach((im, i) => im.classList.toggle('on', i === at)); dots.forEach((dot, i) => dot.classList.toggle('on', i === at)); };
    if (still) { go(); ph._cycle = -1; return; }
    ph._cycle = setInterval(go, 1200);
  });
  document.addEventListener('pointerout', (e) => {
    const ph = e.target.closest('.ph[data-imgs]');
    if (ph && ph._cycle && !ph.contains(e.relatedTarget)) stop(ph);
  });
})();

/* The search box types suggestions, deletes them and types the next one. */
(() => {
  const WORDS = {
    en: ['red roses', 'birthday flowers', 'white tulips', 'flower boxes', 'a thank you bouquet', 'same-day delivery'],
    ar: ['ورد أحمر', 'ورد عيد الميلاد', 'توليب أبيض', 'صناديق الورد', 'باقة شكر', 'توصيل اليوم'],
  };
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let word = 0, length = 0, step = 1;
  function tick() {
    const ar = document.documentElement.lang === 'ar';
    const list = WORDS[ar ? 'ar' : 'en'];
    const text = list[word % list.length];
    let wait = step > 0 ? 85 : 40;
    length = still ? text.length : Math.max(0, Math.min(text.length, length + step));
    const typed = (ar ? 'ابحث عن ' : 'Search for ') + text.slice(0, length) + (still ? '' : '|');
    document.querySelectorAll('#q, #sq').forEach((input) => (input.placeholder = typed));
    if (still) return;
    if (step > 0 && length === text.length) { step = -1; wait = 1600; }
    else if (step < 0 && length === 0) { step = 1; word += 1; wait = 300; }
    setTimeout(tick, wait);
  }
  addEventListener('load', tick);
})();

/* The product photo lifts, curves over to the bag and shrinks into it. */
window.flyToBag = (img, target) => {
  const from = img.getBoundingClientRect(), to = target.getBoundingClientRect();
  const dot = document.createElement('div');
  dot.className = 'fly';
  const size = Math.min(from.width, from.height, 220);
  const x0 = from.left + (from.width - size) / 2, y0 = from.top + (from.height - size) / 2;
  const dx = to.left + to.width / 2 - x0 - size / 2, dy = to.top + to.height / 2 - y0 - size / 2;
  dot.style.cssText = `position:fixed;z-index:60;pointer-events:none;overflow:hidden;left:${x0}px;top:${y0}px;width:${size}px;height:${size}px;box-shadow:0 14px 34px -12px rgba(0,0,0,.5)`;
  const photo = new Image();
  photo.alt = '';
  photo.src = img.currentSrc || img.src;
  photo.style.cssText = 'width:100%;height:100%;object-fit:cover';
  dot.append(photo);
  document.body.append(dot);
  /* 24 points along a curve, so the path is smooth rather than two straight legs */
  const cx = dx * 0.35, cy = Math.min(0, dy) - 120;
  const frames = Array.from({ length: 25 }, (_, i) => {
    const t = i / 24;
    const x = 2 * (1 - t) * t * cx + t * t * dx, y = 2 * (1 - t) * t * cy + t * t * dy;
    return { transform: `translate(${x}px,${y}px) scale(${1 - 0.88 * t})`, borderRadius: `${Math.min(50, t * 90)}%`, opacity: t > 0.9 ? 0.4 : 1 };
  });
  dot.animate(frames, { duration: 850, easing: 'cubic-bezier(.45,.05,.35,1)', fill: 'forwards' }).onfinish = () => dot.remove();
};

/* Delivery day and time in one row: Today, Tomorrow, and one popup for any date and time. */
(() => {
  const AHEAD = 60; /* how far ahead an order can be booked; an admin setting on the real site */
  const ar = () => document.documentElement.lang === 'ar';
  const dubai = () => new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Dubai' }));
  const date = (i) => { const d = dubai(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + i); return d; };
  const fmt = (d, o) => d.toLocaleDateString(ar() ? 'ar-AE-u-nu-latn-ca-gregory' : 'en-GB', o);
  const word = (i) => (ar() ? ['اليوم', 'غداً'] : ['Today', 'Tomorrow'])[i];
  const clock = (s) => (ar() ? s.replace(/AM/g, 'ص').replace(/PM/g, 'م') : s);
  const label = (i) => (i < 2 ? word(i) : fmt(date(i), { weekday: 'short', day: 'numeric', month: 'short' }));
  /* today a slot closes 1½ hours before it ends */
  const open = (slots, i, k) => { const n = dubai(); return i > 0 || slots[k][1] - 1.5 > n.getHours() + n.getMinutes() / 60; };
  const dayOpen = (slots, i) => slots.some((_, k) => open(slots, i, k));
  function fix(state, slots) {
    if (!dayOpen(slots, state.day)) state.day = 1;
    if (!slots[state.slot] || !open(slots, state.day, state.slot)) state.slot = slots.findIndex((_, k) => open(slots, state.day, k));
  }
  const icon = '<svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16v14H4zM4 10h16M8 3v5M16 3v5" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>';
  const side = (next) => `<svg class="flip" width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path d="${next ? 'm9 5 7 7-7 7' : 'm15 5-7 7 7 7'}" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>`;

  /* one popup, two steps: the day, then the time (with a way back to the day) */
  function calendar(state, slots, done, start) {
    let d = document.getElementById('cal');
    if (!d) { d = document.createElement('dialog'); d.id = 'cal'; d.className = 'cal'; document.body.append(d); }
    const first = date(0), last = date(AHEAD), picked = date(state.day);
    let month = new Date(picked.getFullYear(), picked.getMonth(), 1, 12), day = state.day;
    const close = `<button type="button" data-x aria-label="${ar() ? 'إغلاق' : 'Close'}">✕</button>`;
    function days() {
      const y = month.getFullYear(), m = month.getMonth();
      const lead = month.getDay(), count = new Date(y, m + 1, 0).getDate();
      const cells = Array.from({ length: count }, (_, k) => {
        const i = Math.round((new Date(y, m, k + 1, 12) - first) / 864e5);
        const ok = i >= 0 && i <= AHEAD && dayOpen(slots, i);
        return `<button type="button" data-i="${i}" ${ok ? '' : 'disabled'} aria-pressed="${i === day}" aria-label="${fmt(new Date(y, m, k + 1, 12), { day: 'numeric', month: 'long' })}">${k + 1}</button>`;
      }).join('');
      const heads = Array.from({ length: 7 }, (_, k) => `<span>${fmt(new Date(2023, 0, 1 + k, 12), { weekday: 'narrow' })}</span>`).join('');
      d.setAttribute('aria-label', ar() ? 'اختر التاريخ' : 'Choose a date');
      d.innerHTML = `<div class="ctitle"><b>${ar() ? 'اختر التاريخ' : 'Choose a date'}</b>${close}</div><div class="chead"><button type="button" data-m="-1" aria-label="Previous month" ${y === first.getFullYear() && m === first.getMonth() ? 'disabled' : ''}>${side(false)}</button><b aria-live="polite">${fmt(month, { month: 'long', year: 'numeric' })}</b><button type="button" data-m="1" aria-label="Next month" ${y === last.getFullYear() && m === last.getMonth() ? 'disabled' : ''}>${side(true)}</button></div><div class="cgrid">${heads}${'<span></span>'.repeat(lead)}${cells}</div>`;
    }
    function hours() {
      d.setAttribute('aria-label', ar() ? 'اختر الوقت' : 'Choose a time');
      d.innerHTML = `<div class="ctitle"><button type="button" data-back aria-label="${ar() ? 'العودة إلى التاريخ' : 'Back to the date'}">${side(false)}</button><b>${label(day)}</b>${close}</div><div class="tgrid">${slots.map(([s], k) => `<button type="button" data-k="${k}" aria-pressed="${day === state.day && k === state.slot}" ${open(slots, day, k) ? '' : 'disabled'}>${clock(s)}</button>`).join('')}</div>`;
      (d.querySelector('.tgrid [aria-pressed=true]') || d.querySelector('.tgrid button:not(:disabled)'))?.focus();
    }
    d.onclick = (e) => {
      if (e.target === d) return d.close();
      const b = e.target.closest('button');
      if (!b || b.disabled) return;
      if ('x' in b.dataset) return d.close();
      if ('back' in b.dataset) { days(); d.querySelector('.cgrid [aria-pressed=true]')?.focus(); return; }
      if (b.dataset.m) { month.setMonth(month.getMonth() + +b.dataset.m); days(); d.querySelector(`[data-m="${b.dataset.m}"]:not(:disabled)`)?.focus(); return; }
      if (b.dataset.i !== undefined) { day = +b.dataset.i; return hours(); }
      /* nothing changes until a time is chosen */
      state.day = day;
      state.slot = +b.dataset.k;
      d.close();
      done();
    };
    d.showModal();
    /* Today and Tomorrow go straight to the times */
    if (start === undefined) days();
    else { day = start; hours(); }
  }

  window.deliveryPicker = (el, state, slots, onChange) => {
    fix(state, slots);
    const later = state.day > 1;
    el.classList.add('dpick');
    el.innerHTML = `<div class="dchips" role="group" aria-label="${ar() ? 'يوم التوصيل' : 'Delivery day'}">
      ${[0, 1].map((i) => `<button type="button" data-when="${i}" aria-pressed="${state.day === i}" ${dayOpen(slots, i) ? '' : 'disabled'}><b>${word(i)}</b><small>${state.day === i ? clock(slots[state.slot][0]) : fmt(date(i), { day: 'numeric', month: 'short' })}</small></button>`).join('')}
      <button type="button" data-when="cal" aria-pressed="${later}" aria-haspopup="dialog"><b>${icon}${later ? label(state.day) : ar() ? 'التاريخ والوقت' : 'Pick date & time'}</b><small>${later ? clock(slots[state.slot][0]) : ar() ? 'حتى شهرين' : 'Up to 2 months'}</small></button></div>`;
    const again = (focus) => { fix(state, slots); window.deliveryPicker(el, state, slots, onChange); el.querySelector(focus)?.focus(); onChange(); };
    el.querySelectorAll('[data-when]').forEach((b) => (b.onclick = () => {
      if (b.dataset.when === 'cal') return calendar(state, slots, () => again('[data-when="cal"]'));
      state.day = +b.dataset.when;
      again(`[data-when="${state.day}"]`);
      calendar(state, slots, () => again(`[data-when="${state.day}"]`), state.day);
    }));
  };
  window.deliveryText = (state, slots) => { fix(state, slots); return `${label(state.day)}, ${clock(slots[state.slot][0])}`; };
})();

/* After a product goes in the bag from a card: offer its add-ons ("Make it extra special"). */
(() => {
  const W = {
    added: ['Added to your cart', 'أضيف إلى سلتك'], special: ['Make it extra special', 'اجعلها مميزة أكثر'],
    balloons: ['Balloons', 'بالونات'], cards: ['A card', 'بطاقة'], message: ['Card message', 'رسالة البطاقة'],
    skip: ['No thanks', 'لا، شكراً'], next: ['Continue', 'متابعة'], back: ['Change size', 'تغيير الحجم'], all: ['All', 'الكل'], less: ['One less', 'إنقاص'], more: ['One more', 'زيادة'], addcart: ['Add to cart', 'أضف إلى السلة'], bag: ['View cart', 'عرض السلة'], add: ['Add', 'أضف'], close: ['Close', 'إغلاق'],
  };
  const t = (k) => W[k][document.documentElement.lang === 'ar' ? 1 : 0];
  const COLOUR = { gold: '#d4b26a', lavender: '#bfa8dc', blue: '#8fb2de', 'rose-gold': '#e3b3a3', 'purple-red': '#8e3352', silver: '#c9cdd1', pink: '#eab0c0', purple: '#7d5a9e', 'mix-color-confetti': 'conic-gradient(#eab0c0,#d4b26a,#8fb2de,#bfa8dc,#eab0c0)' };
  const colourOf = (key) => { const k = Object.keys(COLOUR).sort((a, b) => b.length - a.length).find((c) => key.startsWith(c)); return k ? COLOUR[k] : '#ddd'; };
  const short = (name) => name.replace(/ ?Colou?r ?/i, ' ').replace(/ Balloons$/, '').trim();
  const cardIcon = '<svg width="30" height="30" viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="5" width="16" height="14" fill="none" stroke="currentColor" stroke-width="1.2"/><path d="M4 5l8 7 8-7" fill="none" stroke="currentColor" stroke-width="1.2"/></svg>';

  const tile = (key, [k, n, p, photo], aed) => `<li><div class="xitem" data-k="${k}" data-n="${n}" data-p="${p}" data-g="${key}">
      <div class="xart">${photo ? `<img alt="" src="${photo}">` : key === 'balloons' ? `<i class="ball" style="background:${colourOf(k)}"></i>` : cardIcon}
        <button type="button" class="xplus" data-q="1" aria-label="${t('add')} ${n}">+</button>
        <span class="xstep" hidden><button type="button" data-q="-1" aria-label="${t('less')} ${n}">−</button><output aria-live="polite">0</output><button type="button" data-q="1" aria-label="${t('more')} ${n}">+</button></span></div>
      <span class="xname">${n.replace(/Colou?r /i, '')}</span><small>${aed(p)}</small></div></li>`;

  /* base: price of the product when it is not in the cart yet; without it the product was just added */
  window.extrasPick = ({ groups, aed, base, onAdd, onBag, onBack }) => {
    if (!groups.length) return false;
    const before = base !== undefined;
    let d = document.getElementById('extras');
    if (!d) { d = document.createElement('dialog'); d.id = 'extras'; d.className = 'extras'; d.setAttribute('aria-labelledby', 'xhead'); document.body.append(d); }
    const picked = new Map();
    d.innerHTML = `<div class="xhead">${before ? `<button type="button" class="qback" data-back>‹ ${t('back')}</button>` : `<span class="xok">✓ ${t('added')}</span>`}
        <h2 id="xhead">${t('special')}</h2><button type="button" class="qx" data-x aria-label="${t('close')}">✕</button>
        <div class="xtabs" role="group" aria-label="${t('special')}">${[['', t('all')], ...groups.map(([key]) => [key, t(key === 'balloons' ? 'balloons' : 'cards')])].map(([key, label], i) => `<button type="button" data-tab="${key}" aria-pressed="${!i}">${label}</button>`).join('')}</div></div>
      <div class="xbody"><ul class="xgrid">${groups.map(([key, [, items]]) => items.map((item) => tile(key, item, aed)).join('')).join('')}</ul></div>
      <div class="xbottom"><label class="xmsg" hidden><span class="vh">${t('message')}</span><textarea maxlength="200" placeholder="${t('message')}"></textarea></label>
        <div class="xfoot">${before ? '' : `<button type="button" class="btn line" data-bag>${t('bag')}</button>`}<button type="button" class="btn" data-go></button></div></div>`;
    /* picked: key -> [name, unit price, quantity]; the cart line carries "name × 2" at the total price */
    const draw = () => {
      const all = [...picked.values()], sum = all.reduce((a, [, p, q]) => a + p * q, 0), count = all.reduce((a, x) => a + x[2], 0);
      d.querySelector('[data-go]').textContent = before ? `${t('addcart')} · ${aed(base + sum)}` : count ? `${t('add')} ${count} · ${aed(sum)}` : t('skip');
      d.querySelector('.xmsg').hidden = ![...picked.keys()].some((k) => k.endsWith('card'));
    };
    const lines = () => [...picked.values()].map(([n, p, q]) => [q > 1 ? `${n} × ${q}` : n, p * q]);
    const finish = (add, bag) => {
      d.close();
      if (add && (before || picked.size)) onAdd(lines(), d.querySelector('.xmsg').hidden ? '' : d.querySelector('textarea').value.trim());
      if (bag) onBag();
    };
    d.onclick = (e) => {
      /* closing before the product is added adds nothing */
      if (e.target === d || e.target.closest('[data-x]')) return finish(!before);
      const tab = e.target.closest('[data-tab]');
      if (tab) {
        d.querySelectorAll('[data-tab]').forEach((x) => x.setAttribute('aria-pressed', x === tab));
        d.querySelectorAll('.xitem').forEach((x) => (x.parentElement.hidden = !!tab.dataset.tab && x.dataset.g !== tab.dataset.tab));
        return;
      }
      const step = e.target.closest('[data-q]');
      if (step) {
        const it = step.closest('.xitem'), { k, n, p } = it.dataset;
        const q = Math.max(0, Math.min(20, (picked.get(k)?.[2] || 0) + +step.dataset.q));
        q ? picked.set(k, [n, +p, q]) : picked.delete(k);
        it.classList.toggle('on', !!q);
        it.querySelector('output').textContent = q;
        it.querySelector('.xplus').hidden = !!q;
        it.querySelector('.xstep').hidden = !q;
        /* keep the keyboard on the control that replaced the one just used */
        it.querySelector(q ? `.xstep [data-q="${step.dataset.q}"]` : '.xplus').focus();
        return draw();
      }
      if (e.target.closest('[data-back]')) { d.close(); return onBack(); }
      if (e.target.closest('[data-go]')) return finish(true);
      if (e.target.closest('[data-bag]')) return finish(true, true);
    };
    d.oncancel = () => finish(!before);
    draw();
    d.showModal();
    d.querySelector('.xplus')?.focus();
    return true;
  };
  window.MFX = { t };
})();
