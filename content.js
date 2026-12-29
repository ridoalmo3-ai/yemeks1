(function() {
  const api = typeof chrome !== 'undefined' ? chrome : (typeof browser !== 'undefined' ? browser : null);
  if (api && !window.chrome) {
    window.chrome = api;
  }
})();

(function () {
  var host = window.location.hostname;
  if (!host.includes('uber.com') && !host.includes('cdn-net.com')) return;

  function writeSeedAttr(seed) {
    if (seed) document.documentElement.setAttribute('data-uber-seed', seed);
  }

  try {
    chrome.storage.local.get('uberFpSeed', function (result) {
      if (result.uberFpSeed) writeSeedAttr(result.uberFpSeed);
    });
  } catch (_) {}

  chrome.runtime.onMessage.addListener(function (request) {
    if (request.action === 'uberNewFpSeed' && request.seed) {
      writeSeedAttr(request.seed);
    }
  });
})();

function kuppoShowAddrOverlay() {
  if (document.getElementById('kuppo-addr-overlay')) return;

  var style = document.createElement('style');
  style.id = 'kuppo-addr-style';
  style.textContent =
    '#kuppo-addr-overlay{position:fixed;inset:0;background:#fff;' +
    'display:flex;flex-direction:column;justify-content:center;align-items:center;' +
    'z-index:2147483647;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;}' +
    '#kuppo-addr-overlay::before{content:"";position:absolute;top:0;left:0;right:0;height:3px;' +
    'background:linear-gradient(90deg,#FF6000,#ff8c42);transform-origin:left;animation:kuppoBar 1.8s ease-in-out infinite;}' +
    '.kuppo-addr-svg-wrap{width:80px;height:80px;margin-bottom:16px;display:flex;align-items:center;justify-content:center;position:relative;}' +
    '.kuppo-addr-pin{animation:kuppoPinBounce 1.4s cubic-bezier(.36,.07,.19,.97) infinite;}' +
    '.kuppo-addr-pin-head{fill:#FF6000;}' +
    '.kuppo-addr-pin-hole{fill:#fff;}' +
    '.kuppo-addr-pin-tail{fill:#c94d00;}' +
    '.kuppo-addr-ripple{transform-origin:40px 62px;animation:kuppoRipple 1.4s ease-out infinite;opacity:0;}' +
    '.kuppo-addr-ripple2{transform-origin:40px 62px;animation:kuppoRipple 1.4s ease-out 0.5s infinite;opacity:0;}' +
    '.kuppo-addr-pulse{fill:#FF6000;transform-origin:40px 62px;animation:kuppoPulse 1.4s ease-out infinite;opacity:0;}' +
    '.kuppo-addr-title{font-size:14px;font-weight:600;color:#1a1a1a;margin-bottom:5px;letter-spacing:-.1px;}' +
    '.kuppo-addr-sub{font-size:12px;color:#aaa;line-height:1.5;text-align:center;max-width:200px;}' +
    '@keyframes kuppoPinBounce{' +
      '0%,100%{transform:translateY(0);}' +
      '20%{transform:translateY(-10px);}' +
      '40%{transform:translateY(-4px);}' +
      '60%{transform:translateY(-7px);}' +
      '80%{transform:translateY(-2px);}' +
    '}' +
    '@keyframes kuppoRipple{' +
      '0%{transform:scale(0.3);opacity:0.7;}' +
      '100%{transform:scale(1.6);opacity:0;}' +
    '}' +
    '@keyframes kuppoPulse{' +
      '0%{transform:scale(0.2);opacity:0.5;}' +
      '100%{transform:scale(1.2);opacity:0;}' +
    '}' +
    '@keyframes kuppoBar{0%{transform:scaleX(0);opacity:1;}65%{transform:scaleX(1);opacity:1;}100%{transform:scaleX(1);opacity:0;}}';

  var overlay = document.createElement('div');
  overlay.id = 'kuppo-addr-overlay';
  overlay.innerHTML =
    '<div class="kuppo-addr-svg-wrap">' +
      '<svg width="80" height="80" viewBox="0 0 80 80" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">' +
        '<ellipse class="kuppo-addr-ripple" cx="40" cy="62" rx="14" ry="5" fill="#FF6000" opacity="0"/>' +
        '<ellipse class="kuppo-addr-ripple2" cx="40" cy="62" rx="14" ry="5" fill="#FF6000" opacity="0"/>' +
        '<ellipse class="kuppo-addr-pulse" cx="40" cy="62" rx="8" ry="3" fill="#FF6000" opacity="0"/>' +
        '<g class="kuppo-addr-pin">' +
          '<path class="kuppo-addr-pin-head" d="M40 10C31.716 10 25 16.716 25 25C25 36.25 40 58 40 58C40 58 55 36.25 55 25C55 16.716 48.284 10 40 10Z"/>' +
          '<circle class="kuppo-addr-pin-hole" cx="40" cy="25" r="7"/>' +
          '<path class="kuppo-addr-pin-tail" d="M40 55C40 55 37 50 37 48C37 46.343 38.343 45 40 45C41.657 45 43 46.343 43 48C43 50 40 55 40 55Z" opacity="0.4"/>' +
        '</g>' +
      '</svg>' +
    '</div>' +
    '<div class="kuppo-addr-title">Adresiniz ayarlanıyor</div>' +
    '<div class="kuppo-addr-sub">Lütfen bekleyin...</div>';

  document.documentElement.appendChild(style);
  document.documentElement.appendChild(overlay);
}

function ysLocalGet(keys) {
  return new Promise((resolve) => chrome.storage.local.get(keys, resolve));
}

function ysLocalSet(data) {
  return new Promise((resolve) => chrome.storage.local.set(data, resolve));
}

function ysLocalRemove(keys) {
  return new Promise((resolve) => chrome.storage.local.remove(keys, resolve));
}

function kuppoHideAddrOverlay() {
  ['kuppo-addr-overlay', 'kuppo-addr-style'].forEach(function(id) {
    var el = document.getElementById(id);
    if (el) el.remove();
  });
}

function ysSleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function ysWhenDomReady() {
  if (document.readyState !== 'loading') return Promise.resolve();
  return new Promise((resolve) => document.addEventListener('DOMContentLoaded', resolve, { once: true }));
}

function kuppoIsYsCaptchaPage() {
  try {
    var selector = [
      '#px-captcha', '#px-captcha-wrapper', '[id^="px-captcha"]', '.px-captcha-container',
      'iframe[src*="captcha"]', 'iframe[src*="px-cdn"]', 'iframe[src*="perimeterx"]',
      'iframe[src*="hcaptcha"]', 'iframe[src*="recaptcha"]', 'iframe[src*="challenges.cloudflare"]',
      'script[src*="captcha.px-cdn"]', 'script[src*="/captcha/"]', '#challenge-form', '.cf-turnstile'
    ].join(',');
    if (document.querySelector(selector)) return true;
    var title = (document.title || '').toLowerCase();
    if (/access to this page has been denied|access denied|captcha|human verification|erişim engellendi/.test(title)) return true;
  } catch (_) {}
  return false;
}

async function kuppoDetectYsCaptcha() {
  await ysWhenDomReady();
  if (kuppoIsYsCaptchaPage()) return true;
  await ysSleep(500);
  return kuppoIsYsCaptchaPage();
}

function kuppoWaitForCaptchaSolve() {
  kuppoHideAddrOverlay();
  var clearCount = 0;
  var timer = setInterval(function() {
    if (kuppoIsYsCaptchaPage()) { clearCount = 0; return; }
    clearCount++;
    if (clearCount >= 2) {
      clearInterval(timer);
      window.location.reload();
    }
  }, 1000);
}

async function ysWithRetry(fn, attempts, delayMs) {
  let lastError;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn(i);
    } catch (error) {
      lastError = error;
      console.warn(`Yemeksepeti adres işlemi deneme ${i + 1}/${attempts} başarısız:`, error && error.message);
      if (i < attempts - 1) await ysSleep(delayMs * (i + 1));
    }
  }
  throw lastError;
}

function getCookieByName(name) {
  const parts = document.cookie ? document.cookie.split('; ') : [];
  for (const part of parts) {
    const eqIndex = part.indexOf('=');
    if (eqIndex < 0) continue;
    const key = part.substring(0, eqIndex);
    if (key === name) return decodeURIComponent(part.substring(eqIndex + 1));
  }
  return '';
}

function extractTokenFromUnknown(value, depth = 0) {
  if (!value || depth > 4) return '';
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return '';
    if (/^[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+$/.test(trimmed)) return trimmed;
    try {
      return extractTokenFromUnknown(JSON.parse(trimmed), depth + 1);
    } catch (_) {
      return '';
    }
  }

  if (Array.isArray(value)) {
    for (const item of value) {
      const found = extractTokenFromUnknown(item, depth + 1);
      if (found) return found;
    }
    return '';
  }

  if (typeof value === 'object') {
    const candidateKeys = ['access_token', 'accessToken', 'token', 'jwt', 'bearerToken', 'authorization'];
    for (const key of candidateKeys) {
      if (value[key]) {
        const found = extractTokenFromUnknown(value[key], depth + 1);
        if (found) return found;
      }
    }
    for (const key of Object.keys(value)) {
      const found = extractTokenFromUnknown(value[key], depth + 1);
      if (found) return found;
    }
  }

  return '';
}

async function resolveYemeksepetiAccessToken() {
  const tokenCookie = getCookieByName('token');
  if (tokenCookie) return tokenCookie.replace(/^Bearer\s+/i, '').replace(/^"+|"+$/g, '').trim();

  const accessTokenCookie = getCookieByName('access_token');
  if (accessTokenCookie) return accessTokenCookie.replace(/^Bearer\s+/i, '').replace(/^"+|"+$/g, '').trim();

  const localStorageKeys = ['access_token', 'token', 'auth', 'authorization', 'persist:root', 'reduxPersist:root'];
  for (const key of localStorageKeys) {
    try {
      const raw = localStorage.getItem(key);
      const token = extractTokenFromUnknown(raw);
      if (token) return token;
    } catch (_) {}
  }

  return '';
}

function normalizeBearerToken(token) {
  return String(token || '').replace(/^Bearer\s+/i, '').replace(/^"+|"+$/g, '').trim();
}

function randomizeLocation(lat, lng, radiusMeters) {
  const degreeToMeter = 111320;
  const angle = Math.random() * 2 * Math.PI;
  const distance = Math.sqrt(Math.random()) * radiusMeters;
  const deltaLat = (distance * Math.cos(angle)) / degreeToMeter;
  const deltaLng = (distance * Math.sin(angle)) / (degreeToMeter * Math.cos(lat * Math.PI / 180));
  return { lat: lat + deltaLat, lng: lng + deltaLng };
}

function addRandomBlankSpaces(text, enableRandomSpaces = true) {
  if (!text || !enableRandomSpaces) return text;
  const unicodeBlank = '⠀ ';
  const words = text.split(' ');
  if (words.length === 1) return words[0] + unicodeBlank.trim();
  return words.join(unicodeBlank);
}

function buildYsHeaders(accessToken, includeContentType) {
  const normalizedToken = normalizeBearerToken(accessToken);
  const headers = {
    'Accept': 'application/json',
    'x-pd-language-id': '2',
    'x-fp-api-key': 'volo',
    'Authorization': `Bearer ${normalizedToken}`
  };
  if (includeContentType) headers['Content-Type'] = 'application/json;charset=UTF-8';
  return headers;
}

async function getYemeksepetiAddressesInPage(accessToken) {
  const response = await fetch('https://tr.fd-api.com/api/v5/customers/addresses', {
    method: 'GET',
    headers: buildYsHeaders(accessToken, false)
  });
  if (!response.ok) throw new Error(`Yemeksepeti adresleri alınamadı: ${response.status}`);
  const data = await response.json();
  return data?.data?.items || [];
}

async function deleteYemeksepetiAddressInPage(addressId, accessToken) {
  const response = await fetch(`https://tr.fd-api.com/api/v5/customers/addresses/${addressId}`, {
    method: 'DELETE',
    headers: buildYsHeaders(accessToken, false)
  });
  if (!response.ok) throw new Error(`Adres silme hatası (${addressId}): ${response.status}`);
}

function getYsCityId(address) {
  const cityId = parseInt(address?.cityId || address?.city_id, 10);
  return Number.isFinite(cityId) && cityId > 0 ? cityId : 34;
}

async function createYemeksepetiAddressInPage(address, accessToken) {
  const useRandomSpaces = true;
  const processedNeighborhood = addRandomBlankSpaces(address.neighborhood || '', useRandomSpaces);
  const processedStreet = addRandomBlankSpaces(address.street || '', useRandomSpaces);
  const randomizedLocation = randomizeLocation(
    parseFloat(address.latitude),
    parseFloat(address.longitude),
    60
  );

  let normalizedPhone = (address.phone || '').replace(/\s+/g, '').replace(/\D/g, '');
  if (normalizedPhone.startsWith('90') && normalizedPhone.length === 12) normalizedPhone = normalizedPhone.substring(2);
  if (normalizedPhone.startsWith('0') && normalizedPhone.length === 11) normalizedPhone = normalizedPhone.substring(1);
  const phoneNumber = normalizedPhone.length === 10 ? `+90${normalizedPhone}` : (address.phone || '');

  const payload = {
    city_id: getYsCityId(address),
    city: address.province || '',
    city_name: address.province || '',
    areas: processedNeighborhood,
    address_line1: processedStreet,
    address_line2: address.building || '',
    address_line3: processedNeighborhood,
    address_line4: address.district || '',
    building: address.building || '',
    entrance: address.apartment || '1',
    floor: address.floor || '1',
    postcode: address.postcode || '',
    meta: '{"provider":"google"}',
    longitude: randomizedLocation.lng,
    latitude: randomizedLocation.lat,
    delivery_instructions: address.description || '',
    formatted_customer_address: `${processedNeighborhood}, ${processedStreet}, ${address.building || ''}, ${address.district || ''} ${address.province || ''}`.trim(),
    form_id: 'mi' + Math.random().toString(36).substring(2, 10),
    country_code: 'TR',
    location_type: 'polygon',
    object_type: 'new address',
    place_id: address.place_id || '',
    type: '0',
    phone_number: phoneNumber,
    street: processedStreet
  };

  const response = await fetch('https://tr.fd-api.com/api/v5/customers/addresses?locale=tr_TR', {
    method: 'POST',
    headers: buildYsHeaders(accessToken, true),
    body: JSON.stringify(payload)
  });

  if (!response.ok) throw new Error(`Adres oluşturma hatası: ${response.status}`);
  const result = await response.json();
  if (result?.status_code !== 201) throw new Error('Adres ekleme başarısız');
  return result.data || payload;
}

async function updateYemeksepetiCustomerNameInPage(address, accessToken) {
  const fullname = (address?.fullname || '').trim();
  if (!fullname) return;
  const spaceIdx = fullname.indexOf(' ');
  const firstName = spaceIdx > -1 ? fullname.substring(0, spaceIdx).trim() : fullname;
  const lastName = spaceIdx > -1 ? fullname.substring(spaceIdx + 1).trim() : '';
  if (!firstName) return;

  const response = await fetch('https://tr.fd-api.com/api/v5/customers', {
    method: 'PUT',
    headers: buildYsHeaders(accessToken, true),
    body: JSON.stringify({ first_name: firstName, last_name: lastName })
  });
  if (!response.ok) throw new Error(`İsim güncelleme hatası: ${response.status}`);
}

async function waitForYemeksepetiAccessToken(timeoutMs = 6000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const token = await resolveYemeksepetiAccessToken();
    if (token) return token;
    await ysSleep(300);
  }
  return '';
}

async function runYemeksepetiAddressTaskInPage(task) {
  const accessToken = await waitForYemeksepetiAccessToken();
  if (!accessToken) throw new Error('Yemeksepeti access token bulunamadı');

  await ysWithRetry(async () => {
    const addresses = await getYemeksepetiAddressesInPage(accessToken);
    await Promise.allSettled((addresses || []).map((addr) => deleteYemeksepetiAddressInPage(addr.id, accessToken)));
  }, 3, 1200);

  if (!task?.shouldAddAddress || !task?.address) return null;

  const [addedResult, nameResult] = await Promise.allSettled([
    ysWithRetry(() => createYemeksepetiAddressInPage(task.address, accessToken), 3, 1200),
    ysWithRetry(() => updateYemeksepetiCustomerNameInPage(task.address, accessToken), 2, 1000)
  ]);
  if (nameResult.status === 'rejected') {
    console.warn('Yemeksepeti isim güncellenemedi:', nameResult.reason && nameResult.reason.message);
  }
  if (addedResult.status === 'rejected') throw addedResult.reason;

  return addedResult.value;
}

// /vouchers/use-now sayfasının sessionStorage['use-now-voucher'] içinde beklediği Doyasıya kupon nesnesi
// ("İlk 5 siparişe 2000TL İndirim!", 30 Eyl 2027). Restoran listesi isteği code, constructId, type,
// verticalTypes, expeditionTypes ve hasVendor alanlarını kullanır; kampanya değişirse constructId güncellenmeli.
const YS_DOYASIYA_USE_NOW_VOUCHER = {
  _key: 'doyasıya',
  type: 'AMOUNT',
  description: 'İlk 5 siparişe 2000TL İndirim!',
  value: 400,
  code: 'doyasıya',
  startDate: '2026-11-01T00:00:00+03:00',
  endDate: '2027-09-30T23:59:00+03:00',
  lastUsageDate: '',
  minimumOrderValue: 450,
  quantity: 5,
  used: 0,
  isProCustomer: false,
  isNewCustomer: false,
  tags: ['NEXTGEN_VOUCHER_TAG_RESTAURANTS'],
  voucherTags: null,
  status: 'NOT_APPLICABLE',
  addMore: 0,
  terms: [
    { text: 'Minimum 450 TL tutarındaki siparişlerde geçerlidir.' },
    { text: 'Teslimat, Gel Al için geçerlidir.' },
    { text: 'Cüzdan, Online Kredi Kartı/Banka Kartı, iyzico ile Öde ile ödemelerde geçerlidir.' },
    { text: 'Sadece seçili işletmeler için geçerlidir.' },
    { text: 'Kullanıcı başına 5 kullanımla sınırlıdır.' },
    { text: 'Android uygulaması, iOS uygulaması kanalından verilen siparişler için geçerli' }
  ],
  voucherType: 'AMOUNT',
  issueTime: '2026-05-14T09:46:23+03:00',
  expeditionTypes: ['DELIVERY', 'PICKUP'],
  verticalTypes: ['restaurants', 'caterers', 'home_based_kitchen', 'street_food'],
  hasVendor: true,
  platforms: ['ANDROID', 'IOS'],
  constructId: '179215565200'
};

const YS_ADDRESS_TASK_MAX_PAGE_ATTEMPTS = 3;
const YS_ADDRESS_TASK_MAX_AGE_MS = 15 * 60 * 1000;

(function() {
  if (!window.location.hostname.includes('yemeksepeti.com')) return;

  if (window.location.href.includes('/campaigns')) {
    chrome.storage.local.remove('_needReload');
  }

  chrome.storage.local.get('_needReload', function(data) {
    if (!data._needReload) return;
    if (window.location.href.includes('/campaigns')) {
      chrome.storage.local.remove('_needReload');
      return;
    }
    chrome.storage.local.remove('_needReload');
    kuppoShowAddrOverlay();

    function doReloadOnVendorLane() {
      if (kuppoIsYsCaptchaPage()) {
        kuppoHideAddrOverlay();
        return;
      }
      if (document.querySelector('[data-testid="vendor-lane"]')) {
        window.location.reload();
        return;
      }
      var obs = new MutationObserver(function() {
        if (document.querySelector('[data-testid="vendor-lane"]')) {
          obs.disconnect();
          window.location.reload();
        }
      });
      obs.observe(document.body || document.documentElement, { childList: true, subtree: true });
      setTimeout(function() { obs.disconnect(); window.location.reload(); }, 6000);
    }

    if (document.readyState === 'complete') {
      doReloadOnVendorLane();
    } else {
      window.addEventListener('load', doReloadOnVendorLane, { once: true });
    }
  });

  // Doyasıya: use-now sayfası kupon nesnesini bulduysa yedek tıklama işini iptal et.
  (function() {
    if (window.top !== window) return;
    if (window.location.pathname.replace(/\/+$/, '') !== '/vouchers/use-now') return;
    try {
      if (sessionStorage.getItem('use-now-voucher')) ysLocalRemove('ys_doyasiya_use_now');
    } catch (_) {}
  })();

  // Doyasıya yedeği: /vouchers sayfasında doğru kartın "Kullan" butonuna basıp /vouchers/use-now'a geç.
  (async function() {
    if (window.top !== window) return;
    if (window.location.pathname.replace(/\/+$/, '') !== '/vouchers') return;

    const stored = await ysLocalGet(['ys_doyasiya_use_now']);
    const job = stored.ys_doyasiya_use_now;
    if (!job) return;
    if (!job.createdAt || Date.now() - job.createdAt > 5 * 60 * 1000) {
      await ysLocalRemove('ys_doyasiya_use_now');
      return;
    }

    kuppoShowAddrOverlay();
    if (await kuppoDetectYsCaptcha()) {
      // İş kaydı duruyor; doğrulama geçilince sayfa yenilenir ve tekrar denenir.
      kuppoWaitForCaptchaSolve();
      return;
    }
    await ysLocalRemove('ys_doyasiya_use_now');

    var fallbackUrl = job.fallbackUrl || 'https://www.yemeksepeti.com/campaigns?url_key=ilk5siparis_doyasiya';
    var PREFERRED_TITLE = 'ilk5siparişe2000tlindirim';
    var TR_MONTHS = { oca: 0, şub: 1, mar: 2, nis: 3, may: 4, haz: 5, tem: 6, ağu: 7, eyl: 8, eki: 9, kas: 10, ara: 11 };

    function norm(s) {
      return String(s || '').toLocaleLowerCase('tr-TR').replace(/[\s!.,]/g, '');
    }

    function cardExpiry(card) {
      var re = /(\d{1,2})\s+([A-Za-zÇĞİÖŞÜçğıöşü]{3})[A-Za-zÇĞİÖŞÜçğıöşü]*\s+(\d{4})/g;
      var text = card.innerText || '';
      var m;
      while ((m = re.exec(text))) {
        var month = TR_MONTHS[m[2].toLocaleLowerCase('tr-TR')];
        if (month != null) return new Date(Number(m[3]), month, Number(m[1])).getTime();
      }
      return 0;
    }

    function findDoyasiyaButton() {
      var cards = Array.prototype.slice.call(
        document.querySelectorAll('[data-testid^="voucher-card-wrapper-doyas"]')
      ).filter(function(c) { return c.querySelector('button[data-testid^="voucher-card-use-now-"]'); });
      if (!cards.length) return null;

      var target = cards.find(function(c) {
        var nameEl = c.querySelector('[data-testid="voucher-card-name"]');
        return norm(nameEl ? nameEl.textContent : c.innerText).indexOf(PREFERRED_TITLE) !== -1;
      });
      if (!target) {
        target = cards.slice().sort(function(a, b) { return cardExpiry(b) - cardExpiry(a); })[0];
      }
      return target.querySelector('button[data-testid^="voucher-card-use-now-"]');
    }

    var done = false;
    function finish(ok) {
      if (done) return;
      done = true;
      obs.disconnect();
      clearTimeout(timer);
      if (!ok) {
        window.location.href = fallbackUrl;
        return;
      }
      // SPA geçişi /vouchers/use-now'a olduktan sonra overlay'i kaldır.
      var waited = 0;
      var poll = setInterval(function() {
        waited += 200;
        if (window.location.pathname.indexOf('/vouchers/use-now') !== -1 || waited >= 5000) {
          clearInterval(poll);
          if (window.location.pathname.indexOf('/vouchers/use-now') === -1) {
            window.location.href = fallbackUrl;
            return;
          }
          kuppoHideAddrOverlay();
        }
      }, 200);
    }

    function tryClick() {
      if (done) return true;
      var btn = findDoyasiyaButton();
      if (!btn) return false;
      btn.click();
      finish(true);
      return true;
    }

    var obs = new MutationObserver(function() { tryClick(); });
    var timer = setTimeout(function() { finish(false); }, 20000);
    await ysWhenDomReady();
    if (!tryClick()) {
      obs.observe(document.body || document.documentElement, { childList: true, subtree: true });
    }
  })();

  (async function() {
    if (window.top !== window) return;

    const isAddressTransitionPage = window.location.pathname.toLowerCase().includes('adresayarlaniyor');
    const localData = await ysLocalGet(['ys_pending_address_task']);
    let pendingTask = localData.ys_pending_address_task;

    if (pendingTask && pendingTask.createdAt && Date.now() - pendingTask.createdAt > YS_ADDRESS_TASK_MAX_AGE_MS) {
      await ysLocalRemove('ys_pending_address_task');
      pendingTask = null;
    }

    if (pendingTask && !isAddressTransitionPage) {
      kuppoShowAddrOverlay();
      if (await kuppoDetectYsCaptcha()) {
        kuppoWaitForCaptchaSolve();
        return;
      }
      window.location.href = 'https://www.yemeksepeti.com/adresayarlaniyor';
      return;
    }

    if (!isAddressTransitionPage) return;

    kuppoShowAddrOverlay();
    if (await kuppoDetectYsCaptcha()) {
      kuppoWaitForCaptchaSolve();
      return;
    }

    document.title = 'Adres Ayarlanıyor... | Yemeksepeti';
    (function() {
      var titleEl = document.querySelector('title');
      if (titleEl) {
        titleEl.textContent = 'Adres Ayarlanıyor... | Yemeksepeti';
      } else {
        var t = document.createElement('title');
        t.textContent = 'Adres Ayarlanıyor... | Yemeksepeti';
        (document.head || document.documentElement).appendChild(t);
      }
      var titleObserver = new MutationObserver(function() {
        if (document.title !== 'Adres Ayarlanıyor... | Yemeksepeti') {
          document.title = 'Adres Ayarlanıyor... | Yemeksepeti';
        }
      });
      titleObserver.observe(document.querySelector('title') || document.documentElement, { childList: true, subtree: true, characterData: true });
      setTimeout(function() { titleObserver.disconnect(); }, 5000);
    })();

    kuppoShowAddrOverlay();

    const postLoginRedirect = pendingTask && pendingTask.postLoginRedirect;
    const customRedirectUrl = pendingTask && pendingTask.redirectPath
      ? bkBuildRedirectUrl('https://www.yemeksepeti.com', pendingTask.redirectPath)
      : null;

    if (pendingTask) {
      try {
        const addedAddressData = await runYemeksepetiAddressTaskInPage(pendingTask);
        if (addedAddressData) {
          await ysLocalSet({ ys_pending_location_model: addedAddressData });
        } else {
          await ysLocalRemove('ys_pending_location_model');
        }
      } catch (error) {
        console.error('Yemeksepeti adres işlemi content.js içinde başarısız:', error);
        if (kuppoIsYsCaptchaPage()) {
          kuppoWaitForCaptchaSolve();
          return;
        }
        const attempts = (pendingTask.attempts || 0) + 1;
        if (attempts < YS_ADDRESS_TASK_MAX_PAGE_ATTEMPTS) {
          await ysLocalSet({ ys_pending_address_task: Object.assign({}, pendingTask, { attempts: attempts }) });
          setTimeout(function() { window.location.reload(); }, 1500 * attempts);
          return;
        }
        await ysLocalRemove(['ys_pending_address_task', 'ys_pending_location_model']);
        window.location.href = 'https://www.yemeksepeti.com';
        return;
      }
      await ysLocalRemove('ys_pending_address_task');
    }

    const data = await ysLocalGet(['ys_pending_location_model']);
    var addressData = data.ys_pending_location_model;

    if (!addressData) {
      window.location.href = customRedirectUrl || 'https://www.yemeksepeti.com';
      return;
    }

    try {
      var locationModel1 = Object.assign({}, addressData, {
        address: addressData.formatted_customer_address,
        addressId: addressData.id,
        formattedAddress: addressData.formatted_customer_address,
        street: addressData.address_line1,
        countryCode: addressData.country_code || 'TR'
      });
      var locationModelV2 = Object.assign({}, addressData);

      localStorage.setItem('location-model-1', JSON.stringify(locationModel1));
      localStorage.setItem('location-model-v2', JSON.stringify(locationModelV2));

      // Site adres seçiminde localStorage ile birlikte bu iki çerezi de günceller; sunucu konumu çerezden okur.
      if (addressData.latitude && addressData.longitude) {
        document.cookie = 'user-address-model=' + encodeURIComponent(JSON.stringify({
          longitude: addressData.longitude,
          latitude: addressData.latitude,
          countryCode: addressData.country_code || 'TR'
        })) + '; path=/; secure; max-age=2592000';
      }
      document.cookie = 'is-generic-address=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT';
      document.cookie = 'is-generic-address=; path=/; domain=.yemeksepeti.com; expires=Thu, 01 Jan 1970 00:00:00 GMT';

      await ysLocalRemove('ys_pending_location_model');

      var lat = addressData.latitude;
      var lng = addressData.longitude;

      if (customRedirectUrl) {
        window.location.href = customRedirectUrl;
        return;
      }

      if (postLoginRedirect === 'market') {
        window.location.href = 'https://www.yemeksepeti.com/?expedition=delivery&vertical=shop';
        return;
      }

      if (postLoginRedirect === 'doyasiya') {
        var campaignUrl = 'https://www.yemeksepeti.com/campaigns?url_key=ilk5siparis_doyasiya'
          + (lat && lng ? '&lat=' + lat + '&lng=' + lng : '');
        // Güncel restoran listesi /vouchers/use-now sayfasında. O sayfa kuponu URL'den değil
        // sessionStorage['use-now-voucher'] içinden okur; nesneyi önceden yazıp doğrudan oraya gidiyoruz.
        // Sayfa nesneyi bulamazsa /vouchers'a atar; oradaki otomatik "Kullan" tıklaması yedek olarak çalışır.
        await ysLocalSet({ ys_doyasiya_use_now: { fallbackUrl: campaignUrl, createdAt: Date.now() } });
        try {
          sessionStorage.setItem('use-now-voucher', JSON.stringify(YS_DOYASIYA_USE_NOW_VOUCHER));
          window.location.href = 'https://www.yemeksepeti.com/vouchers/use-now';
        } catch (_) {
          window.location.href = 'https://www.yemeksepeti.com/vouchers';
        }
        return;
      }

      var targetUrl = (lat && lng)
        ? 'https://www.yemeksepeti.com/restaurants/new/?lat=' + lat + '&lng=' + lng + '&vertical=restaurants'
        : 'https://www.yemeksepeti.com';

      await ysLocalSet({ '_needReload': true });
      window.location.href = targetUrl;
    } catch (e) {
      await ysLocalRemove('ys_pending_location_model');
      window.location.href = 'https://www.yemeksepeti.com';
    }
  })();
})();


function injectScript(file) {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.setAttribute('type', 'text/javascript');
    const api = typeof chrome !== 'undefined' ? chrome : (typeof browser !== 'undefined' ? browser : null);
    script.setAttribute('src', api.runtime.getURL(file));
    script.onload = () => {
      script.remove(); 
      resolve();
    };
    script.onerror = (e) => {
      reject(new Error(`Script yüklenemedi: ${file}`));
    };
    (document.head || document.documentElement).appendChild(script);
  });
}

var KP_ICONS = {
  close: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M18.3 5.71a1 1 0 0 0-1.41 0L12 10.59 7.11 5.7A1 1 0 0 0 5.7 7.11L10.59 12 5.7 16.89a1 1 0 1 0 1.41 1.41L12 13.41l4.89 4.89a1 1 0 0 0 1.41-1.41L13.41 12l4.89-4.89a1 1 0 0 0 0-1.4z"/></svg>',
  check: '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" d="M5 12.5l4.2 4.2L19 7"/></svg>',
  alert: '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" d="M12 7v6m0 4h.01"/></svg>',
  copy: '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path fill="currentColor" d="M16 1H4a2 2 0 0 0-2 2v14h2V3h12V1zm3 4H8a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2zm0 16H8V7h11v14z"/></svg>',
  update: '<svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true"><path fill="currentColor" d="M12 4V1L8 5l4 4V6a6 6 0 1 1-6 6H4a8 8 0 1 0 8-8z"/></svg>'
};

var KP_STYLE_CSS = `
  @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap');

  #ys-process-overlay { isolation: isolate; }

  .kp-overlay {
    --kp-bg: #111114;
    --kp-surface: #18181c;
    --kp-surface-2: rgba(255,255,255,0.035);
    --kp-border: rgba(255,255,255,0.08);
    --kp-text: #f4f4f5;
    --kp-muted: #a1a1aa;
    --kp-accent: #818cf8;
    --kp-accent-2: #a78bfa;
    --kp-success: #4ade80;
    --kp-error: #f87171;
    --kp-warning: #fbbf24;
    position: fixed;
    inset: 0;
    z-index: 2147483647;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: max(20px, env(safe-area-inset-top)) max(20px, env(safe-area-inset-right)) max(20px, env(safe-area-inset-bottom)) max(20px, env(safe-area-inset-left));
    background: rgba(9, 9, 11, 0.72);
    backdrop-filter: blur(14px) saturate(1.2);
    -webkit-backdrop-filter: blur(14px) saturate(1.2);
    font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
    color: var(--kp-text);
    -webkit-font-smoothing: antialiased;
    -webkit-text-size-adjust: 100%;
    line-height: 1.45;
    opacity: 0;
    visibility: hidden;
    pointer-events: none;
    transition: opacity .3s cubic-bezier(.4,0,.2,1), visibility .3s;
    box-sizing: border-box;
    text-align: left;
    letter-spacing: normal;
  }
  .kp-overlay *, .kp-overlay *::before, .kp-overlay *::after { box-sizing: border-box; }
  .kp-overlay.active { opacity: 1; visibility: visible; pointer-events: auto; }

  .kp-card {
    position: relative;
    width: 100%;
    max-width: 460px;
    max-height: calc(100vh - 40px);
    max-height: calc(100dvh - 40px);
    display: flex;
    flex-direction: column;
    background: linear-gradient(180deg, #1c1c22 0%, var(--kp-surface) 100%);
    border-radius: 22px;
    box-shadow: 0 0 0 1px var(--kp-border), 0 30px 60px -15px rgba(0,0,0,.7), 0 0 80px -20px rgba(129,140,248,.25);
    overflow: hidden;
    transform: translateY(14px) scale(.97);
    transition: transform .38s cubic-bezier(.2,.9,.25,1.05);
  }
  .kp-overlay.active .kp-card { transform: none; }

  .kp-overlay button, .kp-overlay a { margin: 0; font-family: inherit; text-transform: none; letter-spacing: normal; line-height: 1; -webkit-appearance: none; appearance: none; outline: none !important; }
  .kp-overlay button:focus:not(:focus-visible) { outline: none !important; box-shadow: none; }
  .kp-overlay h2 { margin: 0; padding: 0; border: 0; text-transform: none; }

  .kp-prog { margin: 0 16px 14px; padding: 14px 16px 12px; border-radius: 16px; background: rgba(255,255,255,.025); border: 1px solid rgba(255,255,255,.06); }
  .kp-prog-top { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; margin-bottom: 10px; }
  .kp-prog-label { min-width: 0; font-size: 13px; font-weight: 500; color: #e4e4e7; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .kp-prog-label b { font-weight: 600; color: var(--kp-muted); margin-right: 6px; font-size: 11.5px; letter-spacing: .2px; text-transform: uppercase; }
  .kp-prog-meta { display: flex; align-items: baseline; gap: 10px; flex-shrink: 0; font-variant-numeric: tabular-nums; }
  .kp-prog-eta { font-size: 12px; color: var(--kp-muted); transition: opacity .3s ease; }
  .kp-prog-eta:empty { opacity: 0; }
  .kp-prog-pct { font-size: 15px; font-weight: 700; color: var(--kp-text); letter-spacing: -.2px; min-width: 40px; text-align: right; }

  .kp-progress { position: relative; height: 8px; border-radius: 999px; background: rgba(255,255,255,.06); overflow: hidden; box-shadow: inset 0 1px 2px rgba(0,0,0,.25); }
  .kp-progress-fill {
    position: absolute; top: 0; bottom: 0; left: 0; width: 0%; border-radius: inherit; overflow: hidden;
    background: linear-gradient(90deg, #6366f1, var(--kp-accent) 55%, var(--kp-accent-2));
    box-shadow: 0 0 14px rgba(129,140,248,.45);
    transition: width .9s cubic-bezier(.22,1,.36,1), background .4s ease, box-shadow .4s ease;
  }
  .kp-progress-fill::after {
    content: ''; position: absolute; inset: 0;
    background: linear-gradient(90deg, transparent, rgba(255,255,255,.28), transparent);
    transform: translateX(-100%); animation: kpShimmer 1.8s ease-in-out infinite;
  }
  .kp-overlay[data-state="success"] .kp-progress-fill { background: linear-gradient(90deg, #22c55e, var(--kp-success)); box-shadow: 0 0 14px rgba(74,222,128,.4); }
  .kp-overlay[data-state="error"] .kp-progress-fill { background: linear-gradient(90deg, #ef4444, var(--kp-error)); box-shadow: 0 0 12px rgba(248,113,113,.35); }
  .kp-overlay[data-state="success"] .kp-progress-fill::after,
  .kp-overlay[data-state="error"] .kp-progress-fill::after { animation: none; opacity: 0; }

  .kp-steps { position: relative; display: flex; justify-content: space-between; margin: 14px 0 0; padding: 0; list-style: none; }
  .kp-steps::before { content: ''; position: absolute; top: 7px; left: 8px; right: 8px; height: 2px; border-radius: 2px; background: rgba(255,255,255,.07); }
  .kp-step { position: relative; z-index: 1; flex: 1; display: flex; flex-direction: column; align-items: center; gap: 6px; min-width: 0; font-size: 11px; color: rgba(255,255,255,.38); transition: color .35s ease; }
  .kp-step:first-child { align-items: flex-start; }
  .kp-step:last-child { align-items: flex-end; }
  .kp-step span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 100%; }
  .kp-step i {
    display: grid; place-items: center; width: 16px; height: 16px; border-radius: 50%;
    background: #232329; box-shadow: 0 0 0 2px #232329, inset 0 0 0 1.5px rgba(255,255,255,.16);
    transition: background .35s ease, box-shadow .35s ease, transform .35s cubic-bezier(.2,.9,.3,1.4);
  }
  .kp-step i svg { width: 10px; height: 10px; opacity: 0; transform: scale(.4); transition: opacity .25s ease, transform .3s cubic-bezier(.2,.9,.3,1.4); }
  .kp-step.done { color: #c7d2fe; }
  .kp-step.done i { background: var(--kp-accent); box-shadow: 0 0 0 2px #232329; color: #111114; }
  .kp-step.done i svg { opacity: 1; transform: none; }
  .kp-step.current { color: var(--kp-text); font-weight: 600; }
  .kp-step.current i { background: #232329; box-shadow: 0 0 0 2px #232329, inset 0 0 0 2px var(--kp-accent), 0 0 0 6px rgba(129,140,248,.14); transform: scale(1.08); animation: kpStepPulse 1.8s ease-in-out infinite; }
  .kp-overlay[data-state="success"] .kp-step { color: #bbf7d0; }
  .kp-overlay[data-state="success"] .kp-step i { background: var(--kp-success); box-shadow: 0 0 0 2px #232329; color: #0b1a10; animation: none; transform: none; }
  .kp-overlay[data-state="success"] .kp-step i svg { opacity: 1; transform: none; }
  .kp-overlay[data-state="error"] .kp-step.current { color: #fecaca; }
  .kp-overlay[data-state="error"] .kp-step.current i { animation: none; box-shadow: 0 0 0 2px #232329, inset 0 0 0 2px var(--kp-error), 0 0 0 6px rgba(248,113,113,.14); }

  .kp-header { display: flex; align-items: center; gap: 14px; padding: 22px 20px 14px 22px; }

  .kp-state {
    position: relative; flex-shrink: 0; width: 44px; height: 44px; border-radius: 14px;
    display: grid; place-items: center;
    background: rgba(129,140,248,.12); color: var(--kp-accent);
    box-shadow: inset 0 0 0 1px rgba(129,140,248,.22);
    transition: background .25s ease, color .25s ease, box-shadow .25s ease;
  }
  .kp-state > * { grid-area: 1 / 1; }
  .kp-state .kp-ico-check, .kp-state .kp-ico-alert { display: none; line-height: 0; }
  .kp-state svg { display: block; }
  .kp-spinner { display: block; box-sizing: border-box; width: 20px; height: 20px; border-radius: 50%; border: 2.5px solid rgba(129,140,248,.25); border-top-color: var(--kp-accent); animation: kpSpin .75s linear infinite; }
  .kp-overlay[data-state="success"] .kp-state { background: rgba(74,222,128,.12); color: var(--kp-success); box-shadow: inset 0 0 0 1px rgba(74,222,128,.28); }
  .kp-overlay[data-state="error"] .kp-state { background: rgba(248,113,113,.12); color: var(--kp-error); box-shadow: inset 0 0 0 1px rgba(248,113,113,.3); }
  .kp-overlay[data-state="success"] .kp-spinner, .kp-overlay[data-state="error"] .kp-spinner { display: none; }
  .kp-overlay[data-state="success"] .kp-ico-check { display: block; animation: kpPop .35s cubic-bezier(.2,.9,.3,1.4); }
  .kp-overlay[data-state="error"] .kp-ico-alert { display: block; animation: kpPop .35s cubic-bezier(.2,.9,.3,1.4); }

  .kp-heading { flex: 1; min-width: 0; }
  .kp-title { margin: 0; font-size: 16.5px; font-weight: 600; letter-spacing: -.2px; color: var(--kp-text); line-height: 1.3; }
  .kp-subtitle { display: flex; align-items: center; flex-wrap: wrap; gap: 6px 8px; margin-top: 4px; font-size: 12.5px; color: var(--kp-muted); }
  .kp-chip { display: inline-flex; align-items: center; height: 20px; padding: 0 8px; border-radius: 999px; font-size: 11px; font-weight: 600; color: #c7d2fe; background: rgba(129,140,248,.14); border: 1px solid rgba(129,140,248,.25); white-space: nowrap; }
  .kp-chip:empty { display: none; }
  .kp-elapsed { font-variant-numeric: tabular-nums; }

  .kp-close {
    flex-shrink: 0; align-self: flex-start; width: 36px; height: 36px; margin: -4px -2px 0 0; padding: 0;
    display: grid; place-items: center; border-radius: 12px; cursor: pointer;
    background: rgba(255,255,255,.04); border: 1px solid var(--kp-border); color: var(--kp-muted);
    transition: background .15s ease, color .15s ease, border-color .15s ease;
  }
  .kp-close:hover { background: rgba(255,255,255,.09); color: #fff; border-color: rgba(255,255,255,.16); }
  .kp-overlay .kp-close:focus-visible, .kp-overlay .kp-btn:focus-visible { outline: none !important; box-shadow: 0 0 0 3px rgba(129,140,248,.55); }

  .kp-logs {
    flex: 0 0 auto; height: min(46vh, 340px); min-height: 160px;
    margin: 0 16px; padding: 8px; overflow-y: auto; overscroll-behavior: contain;
    background: var(--kp-surface-2); border: 1px solid rgba(255,255,255,.06); border-radius: 16px;

  }
  .kp-logs::-webkit-scrollbar { width: 10px; }
  .kp-logs::-webkit-scrollbar-button { display: none; width: 0; height: 0; }
  .kp-logs::-webkit-scrollbar-track { background: transparent; margin: 6px 0; }
  .kp-logs::-webkit-scrollbar-thumb { background: rgba(255,255,255,.14); border-radius: 10px; border: 3px solid transparent; background-clip: padding-box; }
  .kp-logs::-webkit-scrollbar-thumb:hover { background-color: rgba(255,255,255,.24); }
  @supports not selector(::-webkit-scrollbar) {
    .kp-logs { scrollbar-width: thin; scrollbar-color: rgba(255,255,255,.15) transparent; }
  }
  .kp-logs:empty::after { content: 'İşlem başlatılıyor…'; display: block; padding: 40px 0; text-align: center; font-size: 13px; color: rgba(255,255,255,.35); }

  .kp-log {
    position: relative; display: flex; align-items: flex-start; gap: 10px;
    padding: 9px 10px 9px 12px; border-radius: 11px;
    font-size: 13px; line-height: 1.45; color: #d4d4d8; word-break: break-word;
    animation: kpSlideIn .25s ease both;
  }
  .kp-log + .kp-log { margin-top: 2px; }
  .kp-log-dot { flex-shrink: 0; width: 8px; height: 8px; margin-top: 6px; border-radius: 50%; background: var(--kp-accent); box-shadow: 0 0 0 3px rgba(129,140,248,.15); }
  .kp-log-text { flex: 1; min-width: 0; }
  .kp-log-time { flex-shrink: 0; margin-top: 1px; font-size: 11px; color: rgba(255,255,255,.32); font-variant-numeric: tabular-nums; font-family: ui-monospace, 'SF Mono', 'Cascadia Code', Consolas, monospace; }
  .kp-log.success { color: #bbf7d0; }
  .kp-log.success .kp-log-dot { background: var(--kp-success); box-shadow: 0 0 0 3px rgba(74,222,128,.15); }
  .kp-log.error { color: #fecaca; background: rgba(248,113,113,.08); }
  .kp-log.error .kp-log-dot { background: var(--kp-error); box-shadow: 0 0 0 3px rgba(248,113,113,.18); }
  .kp-log.warning { color: #fde68a; background: rgba(251,191,36,.06); }
  .kp-log.warning .kp-log-dot { background: var(--kp-warning); box-shadow: 0 0 0 3px rgba(251,191,36,.16); }
  .kp-log:last-child:not(.error):not(.success) .kp-log-dot { animation: kpDotPulse 1.4s ease-in-out infinite; }

  .kp-footer { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 14px 18px 18px 22px; }
  .kp-hint { font-size: 12px; color: var(--kp-muted); min-width: 0; }
  .kp-btn {
    flex-shrink: 0; display: inline-flex; align-items: center; justify-content: center; gap: 6px;
    height: 34px; padding: 0 12px; border-radius: 10px; cursor: pointer;
    font: inherit; font-size: 12.5px; font-weight: 600; color: #e4e4e7;
    background: rgba(255,255,255,.05); border: 1px solid var(--kp-border);
    transition: background .15s ease, border-color .15s ease, color .15s ease; text-decoration: none; white-space: nowrap;
  }
  .kp-btn:hover { background: rgba(255,255,255,.1); border-color: rgba(255,255,255,.16); }
  .kp-btn.copied { color: var(--kp-success); border-color: rgba(74,222,128,.35); }
  .kp-btn-primary { height: 44px; padding: 0 18px; font-size: 14px; border: none; color: #fff; background: linear-gradient(135deg, #6366f1, #8b5cf6); box-shadow: 0 8px 20px -8px rgba(99,102,241,.7); }
  .kp-btn-primary:hover { background: linear-gradient(135deg, #5458e8, #7c4ff0); }
  .kp-btn-ghost { height: 44px; padding: 0 18px; font-size: 14px; }

  .kp-update { padding: 30px 24px 24px; text-align: center; }
  .kp-update-icon { width: 56px; height: 56px; margin: 0 auto 16px; border-radius: 18px; display: grid; place-items: center; color: #c7d2fe; background: rgba(129,140,248,.14); box-shadow: inset 0 0 0 1px rgba(129,140,248,.28); }
  .kp-update h2 { margin: 0; font-size: 20px; font-weight: 700; letter-spacing: -.3px; color: var(--kp-text); }
  .kp-update-version { display: inline-flex; margin-top: 10px; }
  .kp-update-desc { margin: 14px 0 0; font-size: 14px; line-height: 1.6; color: #d4d4d8; }
  .kp-update-actions { display: flex; gap: 10px; margin-top: 22px; }
  .kp-update-actions > * { flex: 1; }
  .kp-update-note { margin-top: 12px; font-size: 12px; color: var(--kp-muted); }

  @keyframes kpSpin { to { transform: rotate(360deg); } }
  @keyframes kpIndeterminate { 0% { transform: translateX(-110%); } 100% { transform: translateX(300%); } }
  @keyframes kpSlideIn { from { opacity: 0; transform: translateY(5px); } to { opacity: 1; transform: none; } }
  @keyframes kpPop { from { transform: scale(.4); opacity: 0; } to { transform: scale(1); opacity: 1; } }
  @keyframes kpDotPulse { 0%,100% { opacity: 1; } 50% { opacity: .35; } }
  @keyframes kpShimmer { 0% { transform: translateX(-100%); } 60%, 100% { transform: translateX(100%); } }
  @keyframes kpStepPulse { 0%,100% { box-shadow: 0 0 0 2px #232329, inset 0 0 0 2px var(--kp-accent), 0 0 0 4px rgba(129,140,248,.18); } 50% { box-shadow: 0 0 0 2px #232329, inset 0 0 0 2px var(--kp-accent), 0 0 0 8px rgba(129,140,248,.06); } }

  @media (max-width: 520px) {
    .kp-overlay { align-items: flex-end; padding: 0; }
    .kp-card {
      max-width: none; max-height: 88vh; max-height: 88dvh;
      border-radius: 22px 22px 0 0;
      padding-bottom: env(safe-area-inset-bottom, 0px);
      transform: translateY(100%);
      transition: transform .42s cubic-bezier(.16,1,.3,1);
    }
    .kp-card::before { content: ''; position: absolute; top: 8px; left: 50%; width: 38px; height: 4px; margin-left: -19px; border-radius: 4px; background: rgba(255,255,255,.14); }
    .kp-header { padding: 26px 16px 14px 18px; }
    .kp-state { width: 40px; height: 40px; border-radius: 12px; }
    .kp-title { font-size: 16px; }
    .kp-logs { margin: 0 12px; height: 46vh; height: min(46dvh, 360px); min-height: 140px; }
    .kp-prog { margin: 0 12px 10px; padding: 12px 14px 10px; }
    .kp-step { font-size: 10.5px; }
    .kp-logs { height: 38vh; height: min(38dvh, 300px); min-height: 120px; }
    .kp-log { font-size: 13.5px; }
    .kp-footer { padding: 12px 14px 16px 18px; }
    .kp-close { width: 40px; height: 40px; }
    .kp-update { padding: 30px 18px 22px; }
    .kp-update-actions { flex-direction: column-reverse; }
  }

  @media (prefers-reduced-motion: reduce) {
    .kp-overlay, .kp-card, .kp-log, .kp-step i { transition: none !important; animation: none !important; }
    .kp-progress-fill { transition: width .2s linear !important; }
    .kp-progress-fill::after { animation: none !important; opacity: 0; }
  }
`;

function kuppoEnsureOverlayStyles() {
  var style = document.getElementById('kp-overlay-styles');
  if (!style) {
    style = document.createElement('style');
    style.id = 'kp-overlay-styles';
    style.textContent = KP_STYLE_CSS;
  }
  if (document.head) {
    if (style.parentNode !== document.head) document.head.appendChild(style);
  } else if (!style.parentNode) {
    document.documentElement.appendChild(style);
    document.addEventListener('DOMContentLoaded', kuppoEnsureOverlayStyles, { once: true });
  }
}

function injectStyles() {
  kuppoEnsureOverlayStyles();
}

function kuppoDetectService(token, mgServiceType) {
  var base = typeof bkSplitLoginRedirect === 'function' ? bkSplitLoginRedirect(String(token || '')).base : String(token || '');
  var t = base.toLowerCase();
  if (t.indexOf('yx-') === 0) return /-m$/.test(t) ? 'Yemeksepeti Market' : 'Yemeksepeti';
  if (t.indexOf('ty-') === 0) return 'Trendyol';
  if (t.indexOf('uber-') === 0) return 'Uber Eats';
  if (t.indexOf('coffy-') === 0) return 'Coffy';
  if (mgServiceType === 'hemen') return 'Migros Hemen';
  if (mgServiceType === 'yemek') return 'Migros Yemek';
  if (mgServiceType === 'sanalmarket') return 'Migros Sanal Market';
  if (base.split('-').length === 5) return 'Migros';
  return '';
}

function kuppoCreateProcessOverlay(opts) {
  kuppoEnsureOverlayStyles();
  var overlay = document.createElement('div');
  overlay.id = opts.id;
  overlay.className = 'kp-overlay';
  overlay.setAttribute('data-state', 'running');
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-labelledby', opts.id + '-title');
  overlay.innerHTML =
    '<div class="kp-card">' +
      '<div class="kp-header">' +
        '<div class="kp-state" aria-hidden="true"><span class="kp-spinner"></span>' +
          '<span class="kp-ico-check">' + KP_ICONS.check + '</span><span class="kp-ico-alert">' + KP_ICONS.alert + '</span></div>' +
        '<div class="kp-heading">' +
          '<h2 class="kp-title" id="' + opts.id + '-title">Giriş yapılıyor</h2>' +
          '<div class="kp-subtitle"><span class="kp-chip"></span><span class="kp-elapsed">0 sn</span></div>' +
        '</div>' +
        '<button type="button" class="kp-close" aria-label="Kapat">' + KP_ICONS.close + '</button>' +
      '</div>' +
      kuppoProgressMarkup() +
      '<div id="' + opts.logsId + '" class="kp-logs" role="log" aria-live="polite"></div>' +
      '<div class="kp-footer">' +
        '<span class="kp-hint">Lütfen bu sekmeyi kapatmayın.</span>' +
        '<button type="button" class="kp-btn kp-copy">' + KP_ICONS.copy + '<span>Kopyala</span></button>' +
      '</div>' +
    '</div>';

  overlay.querySelector('.kp-chip').textContent = opts.service || '';
  (document.body || document.documentElement).appendChild(overlay);

  var prevOverflow = document.documentElement.style.overflow;
  document.documentElement.style.overflow = 'hidden';

  var started = Date.now();
  var elapsedEl = overlay.querySelector('.kp-elapsed');
  function tick() {
    var s = Math.floor((Date.now() - started) / 1000);
    elapsedEl.textContent = s < 60 ? s + ' sn' : Math.floor(s / 60) + ' dk ' + (s % 60) + ' sn';
  }
  kuppoProgressInit(overlay);
  var timer = setInterval(function () {
    if (!overlay.isConnected) { clearInterval(timer); return; }
    if (overlay.getAttribute('data-state') !== 'running') return;
    tick();
    kuppoProgressTick(overlay);
  }, 500);

  function onKey(e) { if (e.key === 'Escape') close(); }
  function close() {
    clearInterval(timer);
    document.removeEventListener('keydown', onKey, true);
    document.documentElement.style.overflow = prevOverflow;
    overlay.classList.remove('active');
    setTimeout(function () { if (overlay.parentNode) overlay.remove(); }, 320);
  }
  overlay._kpClose = close;
  document.addEventListener('keydown', onKey, true);

  overlay.querySelector('.kp-close').addEventListener('click', close);

  var copyBtn = overlay.querySelector('.kp-copy');
  copyBtn.addEventListener('click', function () {
    var lines = Array.prototype.map.call(overlay.querySelectorAll('.kp-log'), function (el) {
      var t = el.querySelector('.kp-log-time');
      var m = el.querySelector('.kp-log-text');
      return (t ? '[' + t.textContent + '] ' : '') + (m ? m.textContent : '');
    }).join('\n');
    var done = function () {
      copyBtn.classList.add('copied');
      copyBtn.querySelector('span').textContent = 'Kopyalandı';
      setTimeout(function () { copyBtn.classList.remove('copied'); copyBtn.querySelector('span').textContent = 'Kopyala'; }, 1600);
    };
    try {
      navigator.clipboard.writeText(lines).then(done, function () {});
    } catch (_) {}
  });

  requestAnimationFrame(function () {
    requestAnimationFrame(function () { overlay.classList.add('active'); });
  });
  var card = overlay.querySelector('.kp-card');
  card.setAttribute('tabindex', '-1');
  card.style.outline = 'none';
  setTimeout(function () { try { card.focus({ preventScroll: true }); } catch (_) {} }, 60);
  return overlay;
}

var KP_STEPS = [
  { name: 'Doğrulama', label: 'Token doğrulanıyor', from: 0, to: 24 },
  { name: 'Bağlantı', label: 'Hesabınıza bağlanılıyor', from: 24, to: 56 },
  { name: 'Hazırlık', label: 'Hesabınız hazırlanıyor', from: 56, to: 88 },
  { name: 'Yönlendirme', label: 'Yönlendiriliyorsunuz', from: 88, to: 100 }
];
var KP_STEP_CHECK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round" d="M5 12.5l4.2 4.2L19 7"/></svg>';

function kuppoProgressMarkup() {
  var steps = KP_STEPS.map(function (s) {
    return '<li class="kp-step"><i>' + KP_STEP_CHECK + '</i><span>' + s.name + '</span></li>';
  }).join('');
  return '<div class="kp-prog">' +
      '<div class="kp-prog-top">' +
        '<span class="kp-prog-label"></span>' +
        '<span class="kp-prog-meta"><span class="kp-prog-eta"></span><span class="kp-prog-pct">0%</span></span>' +
      '</div>' +
      '<div class="kp-progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><div class="kp-progress-fill"></div></div>' +
      '<ol class="kp-steps">' + steps + '</ol>' +
    '</div>';
}

function kuppoStepFromMessage(message) {
  var m = String(message || '').toLocaleLowerCase('tr-TR');
  if (/yönlendir|giriş tamamlandı|işlem başarıyla tamamlandı|sipariş verebilirsiniz/.test(m)) return 3;
  if (/adres|isim|müşteri adı|hesap bilgileri|token'lar ayarlandı|header'lar güncellendi|localstorage/.test(m)) return 2;
  if (/giriş başarılı|mail alındı/.test(m)) return 2;
  if (/giriş|bağlan|oturum|mail|login/.test(m)) return 1;
  if (/başlatılıyor|doğrula|token|temizl|cihaz|kontrol/.test(m)) return 0;
  return -1;
}

function kuppoProgressInit(overlay) {
  overlay._kpProg = { step: 0, stepAt: Date.now(), bonus: 0, pct: 2, startedAt: Date.now(), eta: null };
  kuppoProgressRender(overlay);
}

function kuppoProgressOnLog(overlay, message, type) {
  var p = overlay && overlay._kpProg;
  if (!p || overlay._kpFinishing) return;
  if (type === 'error') { kuppoProgressRender(overlay); return; }
  var step = kuppoStepFromMessage(message);
  if (step > p.step) {
    p.step = step;
    p.stepAt = Date.now();
    p.bonus = 0;
  } else {
    p.bonus += 3500;
  }
  kuppoProgressTick(overlay);
}

function kuppoProgressTick(overlay) {
  var p = overlay && overlay._kpProg;
  if (!p) return;
  var s = KP_STEPS[p.step];
  var t = Date.now() - p.stepAt + p.bonus;
  var frac = 0.92 * (1 - Math.exp(-t / 7000));
  var target = s.from + (s.to - s.from) * frac;
  if (target > p.pct) p.pct = target;

  var elapsed = (Date.now() - p.startedAt) / 1000;
  if (p.pct > 8 && elapsed > 2) {
    var raw = elapsed * (100 - p.pct) / p.pct;
    p.eta = p.eta == null ? raw : p.eta * 0.8 + raw * 0.2;
  }
  kuppoProgressRender(overlay);
}

function kuppoFormatEta(sec) {
  if (sec == null) return 'Hesaplanıyor…';
  if (sec < 3) return 'Neredeyse bitti';
  if (sec < 20) return '~' + Math.ceil(sec) + ' sn kaldı';
  if (sec < 60) return '~' + Math.ceil(sec / 5) * 5 + ' sn kaldı';
  return '~' + Math.ceil(sec / 60) + ' dk kaldı';
}

function kuppoProgressRender(overlay) {
  var p = overlay._kpProg;
  if (!p) return;
  var state = overlay.getAttribute('data-state');
  var pct = state === 'success' ? 100 : Math.max(0, Math.min(99, p.pct));
  var shown = Math.round(pct);

  var fill = overlay.querySelector('.kp-progress-fill');
  var bar = overlay.querySelector('.kp-progress');
  var pctEl = overlay.querySelector('.kp-prog-pct');
  var etaEl = overlay.querySelector('.kp-prog-eta');
  var labelEl = overlay.querySelector('.kp-prog-label');
  if (fill) fill.style.width = pct + '%';
  if (bar) bar.setAttribute('aria-valuenow', String(shown));
  if (pctEl) pctEl.textContent = shown + '%';

  var stepNo = p.step + 1;
  if (labelEl) {
    var text;
    if (state === 'success') text = '<b>Tamamlandı</b>Giriş başarıyla tamamlandı';
    else if (state === 'error') text = '<b>Adım ' + stepNo + '/' + KP_STEPS.length + '</b>Bu adımda bir sorun oluştu';
    else text = '<b>Adım ' + stepNo + '/' + KP_STEPS.length + '</b>' + KP_STEPS[p.step].label;
    labelEl.innerHTML = text;
  }
  if (etaEl) etaEl.textContent = state === 'running' ? kuppoFormatEta(p.eta) : '';

  var items = overlay.querySelectorAll('.kp-step');
  for (var i = 0; i < items.length; i++) {
    items[i].classList.toggle('done', state === 'success' || i < p.step);
    items[i].classList.toggle('current', state !== 'success' && i === p.step);
  }
}

var KP_LOG_DEDUPE_MS = 20000;
function kuppoNormalizeLogText(message) {
  return String(message || '')
    .toLocaleLowerCase('tr-TR')
    .replace(/^(\s*(hata oluştu|hata|error)\s*[:.!-]?\s*)+/g, '')
    .replace(/[\s.!:]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}
function kuppoIsDuplicateLog(store, message, type) {
  if (type !== 'error' && type !== 'warning') return false;
  var key = kuppoNormalizeLogText(message);
  if (!key) return false;
  var now = Date.now();
  var last = store[key];
  store[key] = now;
  return Boolean(last && now - last < KP_LOG_DEDUPE_MS);
}

function kuppoAppendProcessLog(container, message, type) {
  if (!container) return;
  type = type || 'info';
  if (!container._kpRecentLogs) container._kpRecentLogs = {};
  if (kuppoIsDuplicateLog(container._kpRecentLogs, message, type)) return;
  var entry = document.createElement('div');
  entry.className = 'kp-log ' + type;
  var now = new Date();
  var hh = String(now.getHours()).padStart(2, '0');
  var mm = String(now.getMinutes()).padStart(2, '0');
  var ss = String(now.getSeconds()).padStart(2, '0');
  entry.innerHTML = '<span class="kp-log-dot"></span><span class="kp-log-text"></span><span class="kp-log-time"></span>';
  entry.querySelector('.kp-log-text').textContent = message;
  entry.querySelector('.kp-log-time').textContent = hh + ':' + mm + ':' + ss;
  var nearBottom = container.scrollHeight - container.scrollTop - container.clientHeight < 48;
  container.appendChild(entry);
  if (nearBottom) container.scrollTop = container.scrollHeight;

  var overlay = container.closest('.kp-overlay');
  if (!overlay) return;
  var title = overlay.querySelector('.kp-title');
  var hint = overlay.querySelector('.kp-hint');
  if (type === 'error') {
    overlay.setAttribute('data-state', 'error');
    if (title) title.textContent = 'Bir sorun oluştu';
    if (hint) hint.textContent = 'Kayıtları kopyalayıp destek ekibine iletebilirsiniz.';
  } else if (overlay.getAttribute('data-state') === 'error') {
    overlay.setAttribute('data-state', 'running');
    if (title) title.textContent = 'Giriş yapılıyor';
    if (hint) hint.textContent = 'Lütfen bu sekmeyi kapatmayın.';
  }
  kuppoProgressOnLog(overlay, message, type);
}

function kuppoAnimatePct(overlay, from, to, duration) {
  var pctEl = overlay.querySelector('.kp-prog-pct');
  if (!pctEl || from >= to) return;
  var start = null;
  function frame(ts) {
    if (start == null) start = ts;
    var k = Math.min(1, (ts - start) / duration);
    var eased = 1 - Math.pow(1 - k, 3);
    pctEl.textContent = Math.round(from + (to - from) * eased) + '%';
    if (k < 1) requestAnimationFrame(frame);
  }
  pctEl.textContent = from + '%';
  requestAnimationFrame(frame);
}

function kuppoFinishProcessOverlay(overlay, delay) {
  if (!overlay || overlay._kpFinishing) return;
  overlay._kpFinishing = true;
  overlay.setAttribute('data-state', 'success');
  var title = overlay.querySelector('.kp-title');
  var hint = overlay.querySelector('.kp-hint');
  if (title) title.textContent = 'Giriş tamamlandı';
  if (hint) hint.textContent = 'Yönlendiriliyorsunuz…';
  if (overlay._kpProg) {
    var fromPct = Math.round(Math.max(0, Math.min(99, overlay._kpProg.pct)));
    overlay._kpProg.step = KP_STEPS.length - 1;
    kuppoProgressRender(overlay);
    kuppoAnimatePct(overlay, fromPct, 100, 900);
  }
  setTimeout(function () {
    if (typeof overlay._kpClose === 'function') overlay._kpClose();
    else if (overlay.parentNode) overlay.remove();
  }, delay);
}

window.addEventListener('message', async function(event) {
  const trustedDomains = ['bikupon.co', 'localhost'];
  const eventOrigin = new URL(event.origin).hostname;
  if (!trustedDomains.some(domain => eventOrigin.endsWith(domain))) {
    return;
  }

  if (event.data.type === 'startTokenProcess') {
    const updateCheck = await checkForExtensionUpdates();
    
    if (updateCheck.needsUpdate) {
      showUpdatePopupOverlay(updateCheck.updateData);
      if (!updateCheck.updateData.is_mandatory) {
        const laterButton = document.querySelector('#update-later-button');
        if (laterButton) {
          laterButton.addEventListener('click', () => {
            proceedWithYsProcessOverlay(event.data.token);
          });
        }
      }
    } else {
      proceedWithYsProcessOverlay(event.data.token);
    }
  }
});

function proceedWithYsProcessOverlay(token) {
  if (document.getElementById('ys-process-overlay')) {
    return;
  }

  const rdrSplit = bkSplitLoginRedirect(token);

  const tokenParts = rdrSplit.base.split('-');
  let actualToken = rdrSplit.base;
  let mgServiceType = null;

  if (tokenParts.length === 5) {
    const lastPart = tokenParts[4];
    
    if (lastPart.length === 13) {
      const lastChar = lastPart.charAt(12).toLowerCase();
      
      if (lastChar === 'i') {
        mgServiceType = 'hemen';
      } else if (lastChar === 'l') {
        mgServiceType = 'yemek';
      } else if (lastChar === 'h') {
        mgServiceType = 'sanalmarket';
      }
      
      tokenParts[4] = lastPart.substring(0, 12);
      actualToken = tokenParts.join('-');
      
    }
  }
  
  kuppoCreateProcessOverlay({
    id: 'ys-process-overlay',
    logsId: 'ys-process-logs',
    service: kuppoDetectService(token, mgServiceType)
  });

  chrome.runtime.sendMessage({
    action: 'startExternalTokenProcess',
    token: actualToken + rdrSplit.suffix,
    originalToken: token,
    mgServiceType: mgServiceType
  });
}

function kuppoUberOverlayShow() {
  if (document.getElementById('uber-kuppo-overlay')) return;

  var style = document.createElement('style');
  style.id = 'uber-kuppo-overlay-style';
  style.textContent =
    '#uber-kuppo-overlay{position:fixed;inset:0;background:#fff;' +
    'display:flex;flex-direction:column;justify-content:center;align-items:center;' +
    'z-index:2147483647;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;}' +
    '#uber-kuppo-overlay::before{content:"";position:absolute;top:0;left:0;right:0;height:3px;' +
    'background:#000;transform-origin:left;animation:uberKuppoBar 1.8s ease-in-out infinite;}' +
    '.uber-kuppo-spinner{width:28px;height:28px;border:2.5px solid #f0f0f0;' +
    'border-top-color:#000;border-radius:50%;animation:uberKuppoSpin .7s linear infinite;margin-bottom:14px;}' +
    '.uber-kuppo-title{font-size:14px;font-weight:500;color:#1a1a1a;margin-bottom:5px;letter-spacing:-.1px;}' +
    '.uber-kuppo-sub{font-size:12px;color:#aaa;line-height:1.5;text-align:center;max-width:200px;}' +
    '@keyframes uberKuppoSpin{to{transform:rotate(360deg);}}' +
    '@keyframes uberKuppoBar{0%{transform:scaleX(0);opacity:1;}65%{transform:scaleX(1);opacity:1;}100%{transform:scaleX(1);opacity:0;}}';

  var overlay = document.createElement('div');
  overlay.id = 'uber-kuppo-overlay';
  overlay.innerHTML =
    '<div class="uber-kuppo-spinner"></div>' +
    '<div class="uber-kuppo-title">Uber\'e giriş yapılıyor</div>' +
    '<div class="uber-kuppo-sub">Lütfen bekleyin...</div>';

  document.documentElement.appendChild(style);
  document.documentElement.appendChild(overlay);
}

function kuppoUberOverlayRemove() {
  var overlay = document.getElementById('uber-kuppo-overlay');
  if (overlay) {
    overlay.style.transition = 'opacity 0.3s ease';
    overlay.style.opacity = '0';
    setTimeout(function() {
      overlay.remove();
      var s = document.getElementById('uber-kuppo-overlay-style');
      if (s) s.remove();
    }, 300);
  }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === 'updateLog') {
    kuppoAppendProcessLog(document.getElementById('ys-process-logs'), message.message, message.type);
    if (document.getElementById('log-container')) {
      updateLogInOverlay(message.message, message.type);
    }
  } else if (message.action === 'finishOverlayBeforeRedirect') {
    var finishing = document.getElementById('ys-process-overlay') || document.getElementById('token-processing-overlay');
    kuppoFinishProcessOverlay(finishing, Number(message.closeDelay) > 0 ? Number(message.closeDelay) : 5000);
    sendResponse({ shown: !!finishing });
  } else if (message.action === 'closeOverlay') {
    kuppoFinishProcessOverlay(document.getElementById('ys-process-overlay'), 700);
    closeTokenProcessingOverlay();
  } else if (message.action === 'showCustomToast') {
    kuppoShowCustomToast(message.message, message.type);
  }
});

function kuppoShowCustomToast(msg, type) {
  const existing = document.getElementById('kuppo-custom-toast');
  if (existing) existing.remove();

  const style = document.createElement('style');
  style.id = 'kuppo-custom-toast-style';
  const old = document.getElementById('kuppo-custom-toast-style');
  if (old) old.remove();
  style.textContent =
    '#kuppo-custom-toast{' +
    'position:fixed;bottom:28px;left:50%;transform:translateX(-50%) translateY(20px);' +
    'background:#1a1a1a;color:#fff;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;' +
    'font-size:13px;font-weight:500;line-height:1.45;padding:12px 18px;border-radius:10px;' +
    'box-shadow:0 6px 24px rgba(0,0,0,.35);z-index:2147483647;max-width:320px;text-align:center;' +
    'opacity:0;transition:opacity .25s ease,transform .25s ease;pointer-events:none;}' +
    '#kuppo-custom-toast.kuppo-toast-error{border-left:4px solid #ff4646;}' +
    '#kuppo-custom-toast.kuppo-toast-show{opacity:1;transform:translateX(-50%) translateY(0);}';
  document.documentElement.appendChild(style);

  const toast = document.createElement('div');
  toast.id = 'kuppo-custom-toast';
  if (type === 'error') toast.classList.add('kuppo-toast-error');
  toast.textContent = msg;
  document.documentElement.appendChild(toast);

  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      toast.classList.add('kuppo-toast-show');
    });
  });

  setTimeout(() => {
    toast.classList.remove('kuppo-toast-show');
    setTimeout(() => {
      toast.remove();
      style.remove();
    }, 300);
  }, 5000);
}

function isAllowedDomain() {
  const allowedDomains = [
    'yemeksepeti.com', 'www.yemeksepeti.com',
    'migros.com.tr', 'www.migros.com.tr', 
    'tgoyemek.com','www.tgoyemek.com',
    'bikupon.co', 'www.bikupon.co',
  ];
  const currentDomain = window.location.hostname;
  return allowedDomains.some(domain => currentDomain === domain || currentDomain.endsWith('.' + domain));
}

async function injectAllScripts() {
  let _isTopFrame = true;
  try { _isTopFrame = window.self === window.top; } catch (_) { _isTopFrame = false; }
  if (!_isTopFrame) return;
  if (isAllowedDomain()) {
    injectStyles();
    
    const hostname     = window.location.hostname;
    const isYemekSepeti = hostname.includes('yemeksepeti.com');
    const isTrendyol    = hostname.includes('tgoyemek.com') || hostname.includes('trendyol.com');
    const isMigros      = hostname.includes('migros.com.tr');

    const scriptsToInject = [
      ...(isMigros || isYemekSepeti ? ['crypto-js.min.js']        : []),
      ...(isYemekSepeti             ? ['generate-rsig.js']         : []),
      ...((isMigros || isTrendyol)   ? ['src/core/endpoints.js']    : []),
      ...((isMigros || isTrendyol)   ? ['src/core/helpers.js']      : []),
      ...(isMigros                  ? ['src/migros/mgInterceptor.js'] : []),
      ...(isTrendyol                ? ['src/trendyol/tyInterceptor.js'] : []),
      ...(isMigros                  ? ['src/ui/styles.js']         : []),
      ...(isMigros                  ? ['src/ui/ui.js']             : []),
      ...(isMigros                  ? ['src/api/migros.js']        : []),
      ...(isMigros                  ? ['inject.js']                : []),
    ];

    try {
      for (const scriptFile of scriptsToInject) {
        await injectScript(scriptFile);
      }
    } catch (error) {
      console.error('Script enjeksiyonu sırasında hata oluştu:', error);
    }
  }
}

(function() {
  var currentDomain = window.location.hostname;
  var isKuppoPage = currentDomain === 'bikupon.co' || currentDomain === 'www.bikupon.co';
  if (!isKuppoPage) return;
  var sw = Math.min(screen.width, screen.height);
  var isMobile = sw > 0 && sw < 768 && navigator.maxTouchPoints > 1;
  if (!isMobile) return;
  chrome.storage.local.get('ysMobileVP', function(data) {
    if (!data.ysMobileVP) {
      chrome.storage.local.set({ ysMobileVP: String(sw) });
    }
  });
})();

injectAllScripts();

chrome.storage.local.get('ysMobileVP', function(data) {
  if (data.ysMobileVP) {
    document.documentElement.setAttribute('data-ys-mobile-vp', data.ysMobileVP);
  }
});

window.addEventListener('message', function (event) {
  if (event.source !== window || !event.data || event.data.type !== 'BK_TY_GET_WEB_TOKEN') return;
  if (!/(^|\.)tgoyemek\.com$/i.test(location.hostname)) return;
  var reqId = event.data.requestId;
  try {
    Promise.resolve(chrome.storage.local.get(['tyScopedSession', 'tyWebToken'])).then(function (s) {
      var tok = s && s.tyScopedSession && s.tyWebToken ? String(s.tyWebToken) : '';
      window.postMessage({ type: 'BK_TY_WEB_TOKEN', requestId: reqId, token: tok }, location.origin);
    }).catch(function () {
      window.postMessage({ type: 'BK_TY_WEB_TOKEN', requestId: reqId, token: '' }, location.origin);
    });
  } catch (_) {
    window.postMessage({ type: 'BK_TY_WEB_TOKEN', requestId: reqId, token: '' }, location.origin);
  }
});

window.addEventListener('message', function(event) {

  if (event.data && event.data.type === 'YS_SET_MOBILE_VP') {
    var vpWidth = String(event.data.width || 390);
    chrome.storage.local.set({ ysMobileVP: vpWidth });
    document.documentElement.setAttribute('data-ys-mobile-vp', vpWidth);
    return;
  }

  if (event.data && event.data.type === 'payment_success') {
    setTimeout(() => {
      window.location.href = '/hesabim/siparislerim';
    }, 3000);
  } else if (event.data && event.data.type === 'payment_error') {
  }

  if (event.data && event.data.type === 'GET_SAVED_ADDRESSES_REQUEST_FROM_PAGE') {
    if (chrome.runtime && chrome.runtime.sendMessage) {
        chrome.runtime.sendMessage({ action: 'GET_ADDRESS_LIST_FROM_CONTENT' }, (response) => {
            if (chrome.runtime.lastError) {
                console.error('Content.js: Background.js\'den adres alınırken hata:', chrome.runtime.lastError.message);
                window.postMessage({ type: 'SAVED_ADDRESSES_RESPONSE_FROM_EXTENSION', payload: [], error: chrome.runtime.lastError.message }, '*');
                return;
            }
            window.postMessage({ type: 'SAVED_ADDRESSES_RESPONSE_FROM_EXTENSION', payload: response && response.success ? response.addresses : [], error: response && !response.success ? response.error : null }, '*');
        });
    } else {
         window.postMessage({ type: 'SAVED_ADDRESSES_RESPONSE_FROM_EXTENSION', payload: [], error: "chrome.runtime.sendMessage not available" }, '*');
    }
    return;
  }

  if (event.data && event.data.source === 'MIGROS_KUPON_EXTENSION' && event.data.action === 'ysVoucherMapUpdate') {
    if (chrome.runtime && chrome.runtime.sendMessage) {
      chrome.runtime.sendMessage({ action: 'ysVoucherMapUpdate', voucherMap: event.data.voucherMap });
    }
    return;
  }

  if (event.data && event.data.source === 'MIGROS_KUPON_EXTENSION' && event.data.action === 'ysVendorDeliveryFeeUpdate') {
    if (chrome.runtime && chrome.runtime.sendMessage) {
      chrome.runtime.sendMessage({ action: 'ysVendorDeliveryFeeUpdate', vendorCode: event.data.vendorCode, deliveryFee: event.data.deliveryFee });
    }
    return;
  }

  if (event.data && event.data.source === 'MIGROS_KUPON_EXTENSION' && event.data.action === 'showKuppoToast') {
    kuppoShowCustomToast(event.data.message, event.data.type);
    return;
  }

  if (event.data && event.data.source === 'MIGROS_KUPON_EXTENSION' && (event.data.action === 'proxyRequest' || event.data.action === 'ysProxyRequest' || event.data.action === 'mgProxyRequest' || event.data.action === 'tyProxyRequest' || event.data.action === 'tyCartItemsRequest' || event.data.action === 'uberProxyRequest')) {
    const { requestId, url, method, headers, body, action } = event.data;

    if (!url) {
      console.error(`Content: URL eksik! Eylem: ${action}, RequestID: ${requestId}`);
      return;
    }

    chrome.runtime.sendMessage({
      action: action,
      url: url,
      method: method,
      headers: headers,
      body: body
    }, (response) => {
      if (chrome.runtime.lastError) {
        console.error(`Content: Mesaj gönderilirken hata oluştu (${action}).`, chrome.runtime.lastError.message);
        response = { success: false, error: chrome.runtime.lastError.message, headers: {} };
      }
      
      if (!response) {
        console.error(`Content: Background'den boş yanıt alındı! Eylem: ${action}, RequestID: ${requestId}`);
        response = { success: false, error: 'Background scriptinden yanıt alınamadı.', headers: {} };
      }
      
      window.postMessage({
        source: 'MIGROS_KUPON_EXTENSION_CONTENT',
        action: 'proxyResponse',
        requestId: requestId,
        response: response
      }, '*');
    });
  }


});

async function checkForExtensionUpdates() {
  try {
    const response = await fetch('https://sunucu.bikupon.co/extension.php');
    const data = await response.json();
    
    if (data.status === 'success') {
      const manifest = chrome.runtime.getManifest();
      const currentVersion = manifest.version;
      
      if (currentVersion !== data.data.version) {
        return {
          needsUpdate: true,
          updateData: data.data
        };
      }
    }
    return { needsUpdate: false };
  } catch (error) {
    console.error('Güncelleme kontrolü başarısız:', error);
    return { needsUpdate: false };
  }
}

function showUpdatePopupOverlay(updateData) {
  if (document.getElementById('update-overlay')) {
    return;
  }
  kuppoEnsureOverlayStyles();

  const overlay = document.createElement('div');
  overlay.id = 'update-overlay';
  overlay.className = 'kp-overlay';
  overlay.setAttribute('role', 'alertdialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-labelledby', 'kp-update-title');

  overlay.innerHTML = `
    <div class="kp-card">
      <div class="kp-update">
        <div class="kp-update-icon">${KP_ICONS.update}</div>
        <h2 id="kp-update-title">Yeni güncelleme mevcut</h2>
        <span class="kp-chip kp-update-version"></span>
        <p class="kp-update-desc">${updateData.description || ''}</p>
        <div class="kp-update-actions">
          ${!updateData.is_mandatory ? `<button type="button" id="update-later-button" class="kp-btn kp-btn-ghost">Daha sonra</button>` : ''}
          ${updateData.update_url ? `<a class="kp-btn kp-btn-primary" id="update-now-button">${KP_ICONS.update.replace(/width="26" height="26"/, 'width="18" height="18"')}<span>Şimdi güncelle</span></a>` : ''}
        </div>
        ${updateData.is_mandatory ? `<div class="kp-update-note">Devam etmek için bu güncelleme gereklidir.</div>` : ''}
      </div>
    </div>
  `;
  overlay.querySelector('.kp-update-version').textContent = 'Sürüm ' + (updateData.version || '');
  const updateLink = overlay.querySelector('#update-now-button');
  if (updateLink) updateLink.setAttribute('href', updateData.update_url);

  (document.body || document.documentElement).appendChild(overlay);
  requestAnimationFrame(() => requestAnimationFrame(() => overlay.classList.add('active')));

  if (!updateData.is_mandatory) {
    const laterButton = overlay.querySelector('#update-later-button');
    laterButton.addEventListener('click', () => {
      overlay.remove();
      proceedWithTokenProcessing();
    });
  }
}

function proceedWithTokenProcessing() {
  const urlParams = new URLSearchParams(window.location.search);
  const token = urlParams.get('token');
  
  if (token && token.length > 5) {
    chrome.runtime.sendMessage({
      action: 'startExternalTokenProcess',
      token: token
    });
    
    showTokenProcessingOverlay();
  }
}

async function checkForTokenInUrl() {
  const url = window.location.href;
  const urlParams = new URLSearchParams(window.location.search);
  const token = urlParams.get('token');
  
  const allowedDomains = ['bikupon.co', 'localhost'];
  const currentDomain = window.location.hostname;
  const isDomainAllowed = allowedDomains.some(domain => currentDomain.endsWith(domain));
  
  if (token && token.length > 5 && isDomainAllowed) {
    showTokenProcessingOverlay();

    const updateCheck = await checkForExtensionUpdates();
    
    if (updateCheck.needsUpdate) {
      showUpdatePopupOverlay(updateCheck.updateData);
    } else {
      proceedWithTokenProcessing();
    }
  }
}

function showTokenProcessingOverlay() {
  if (document.getElementById('token-processing-overlay')) {
    return;
  }
  const urlToken = new URLSearchParams(window.location.search).get('token') || '';
  const overlay = kuppoCreateProcessOverlay({
    id: 'token-processing-overlay',
    logsId: 'log-container',
    service: kuppoDetectService(urlToken, null)
  });
  updateLogInOverlay('İşlem başlatılıyor...', 'info');
  return overlay;
}


function updateLogInOverlay(message, type = 'info') {
  kuppoAppendProcessLog(document.getElementById('log-container'), message, type);
}

function closeTokenProcessingOverlay() {
  kuppoFinishProcessOverlay(document.getElementById('token-processing-overlay'), 900);
}

function showMigrosLoginWarning() {
  if (document.getElementById('migros-login-warning-overlay')) {
    return;
  }

  const overlay = document.createElement('div');
  overlay.id = 'migros-login-warning-overlay';
  
  const warningStyles = `
    #migros-login-warning-overlay {
      position: fixed;
      top: 0;
      left: 0;
      width: 100%;
      height: 100%;
      background: rgba(17, 17, 17, 0.95);
      backdrop-filter: blur(15px);
      -webkit-backdrop-filter: blur(15px);
      z-index: 2147483647;
      display: flex;
      justify-content: center;
      align-items: center;
      opacity: 0;
      transition: all 0.4s cubic-bezier(0.4, 0, 0.2, 1);
      pointer-events: all;
      padding: 16px;
      font-family: 'Inter', -apple-system, BlinkMacSystemFont, sans-serif;
      animation: fadeIn 0.5s ease forwards;
    }

    .migros-warning-container {
      background: linear-gradient(145deg, #dc2626, #b91c1c);
      border-radius: 24px;
      padding: 32px;
      width: 100%;
      max-width: 600px;
      box-shadow: 0 24px 48px rgba(220, 38, 38, 0.4);
      transform: translateY(20px) scale(0.98);
      transition: all 0.4s cubic-bezier(0.4, 0, 0.2, 1);
      border: 2px solid rgba(255, 255, 255, 0.2);
      position: relative;
      overflow: hidden;
      margin: 0 auto;
      text-align: center;
      animation: slideUp 0.6s ease forwards;
    }

    .migros-warning-icon {
      width: 80px;
      height: 80px;
      background: rgba(255, 255, 255, 0.2);
      border-radius: 50%;
      margin: 0 auto 24px;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 40px;
      animation: pulse 2s infinite;
    }

    .migros-warning-title {
      color: #ffffff;
      font-size: 28px;
      font-weight: 700;
      margin-bottom: 20px;
      letter-spacing: -0.5px;
      text-shadow: 0 2px 4px rgba(0, 0, 0, 0.3);
    }

    .migros-warning-message {
      color: #fee2e2;
      font-size: 18px;
      line-height: 1.6;
      margin-bottom: 24px;
      font-weight: 500;
      text-shadow: 0 1px 2px rgba(0, 0, 0, 0.2);
    }

         .migros-warning-note {
       background: rgba(255, 255, 255, 0.1);
       border-radius: 16px;
       padding: 20px;
       margin-top: 20px;
       border: 1px solid rgba(255, 255, 255, 0.2);
       backdrop-filter: blur(4px);
       -webkit-backdrop-filter: blur(4px);
       display: flex;
       align-items: center;
       justify-content: center;
     }

    .migros-warning-note-text {
      color: #fecaca;
      font-size: 16px;
      font-weight: 600;
      margin: 0;
    }

    @keyframes fadeIn {
      from { opacity: 0; }
      to { opacity: 1; }
    }

    @keyframes slideUp {
      from {
        transform: translateY(40px) scale(0.95);
        opacity: 0;
      }
      to {
        transform: translateY(0) scale(1);
        opacity: 1;
      }
    }

    @keyframes pulse {
      0% {
        transform: scale(0.95);
        box-shadow: 0 0 0 0 rgba(255, 255, 255, 0.7);
      }
      70% {
        transform: scale(1);
        box-shadow: 0 0 0 10px rgba(255, 255, 255, 0);
      }
      100% {
        transform: scale(0.95);
        box-shadow: 0 0 0 0 rgba(255, 255, 255, 0);
      }
    }

    @media (max-width: 768px) {
      #migros-login-warning-overlay {
        padding: 12px;
      }

      .migros-warning-container {
        border-radius: 20px;
        padding: 24px;
        max-width: 95%;
      }

      .migros-warning-icon {
        width: 60px;
        height: 60px;
        font-size: 30px;
        margin-bottom: 20px;
      }

      .migros-warning-title {
        font-size: 22px;
        margin-bottom: 16px;
      }

      .migros-warning-message {
        font-size: 16px;
        margin-bottom: 20px;
      }

      .migros-warning-note {
        padding: 16px;
        margin-top: 16px;
      }

      .migros-warning-note-text {
        font-size: 14px;
      }
    }

    @media (max-width: 480px) {
      .migros-warning-container {
        padding: 20px;
      }

      .migros-warning-title {
        font-size: 20px;
      }

      .migros-warning-message {
        font-size: 15px;
      }

      .migros-warning-note-text {
        font-size: 13px;
      }
    }
  `;

  const style = document.createElement('style');
  style.textContent = warningStyles;
  document.head.appendChild(style);

  overlay.innerHTML = `
    <div class="migros-warning-container">
      <div class="migros-warning-icon">⚠️</div>
      <h2 class="migros-warning-title">ÖNEMLİ UYARI</h2>
      <p class="migros-warning-message">
        Kendi hesabınıza girmek istiyorsanız eklentinin yüklü olmadığı bir tarayıcıdan giriniz veya gizli sekmeden eklenti aktif değilken giriniz, eklentinin yüklü olduğu tarayıcıdan girerseniz hesabınız kapanabilir.
      </p>
      <div class="migros-warning-note">
        <p class="migros-warning-note-text">
          Bu uyarı güvenliğiniz için gösterilmektedir
        </p>
      </div>
    </div>
  `;

  document.body.appendChild(overlay);
}

function checkMigrosLoginPage() {
  const currentUrl = window.location.href;
  const currentDomain = window.location.hostname;
  
  if ((currentDomain === 'www.migros.com.tr' || currentDomain === 'migros.com.tr') && 
      currentUrl.includes('/giris')) {
    showMigrosLoginWarning();
  }
}

async function checkMigrosUrlRedirect() {
  const currentUrl = window.location.href;
  const currentDomain = window.location.hostname;
  
  if (currentDomain !== 'www.migros.com.tr' && currentDomain !== 'migros.com.tr') {
    return;
  }
  
  chrome.storage.local.get('mgServiceType', function(data) {
    const mgServiceType = data.mgServiceType;
    
    if (!mgServiceType) {
      return;
    }
    
    const currentPath = window.location.pathname;
    
    
    const isInHemen = currentPath.startsWith('/hemen');
    const isInYemek = currentPath.startsWith('/yemek');
    const isInSanalmarket = !isInHemen && !isInYemek;
    
    let isInCorrectService = false;
    if (mgServiceType === 'hemen' && isInHemen) {
      isInCorrectService = true;
    } else if (mgServiceType === 'yemek' && isInYemek) {
      isInCorrectService = true;
    } else if (mgServiceType === 'sanalmarket' && isInSanalmarket) {
      isInCorrectService = true;
    }
    
    if (isInCorrectService) {
      return;
    }
    
    if (mgServiceType === 'sanalmarket' && (isInYemek || isInHemen)) {
      document.documentElement.style.display = 'none';
    }
    
    let correctUrl = 'https://www.migros.com.tr/';
    if (mgServiceType === 'hemen') {
      correctUrl = 'https://www.migros.com.tr/hemen';
    } else if (mgServiceType === 'yemek') {
      correctUrl = 'https://www.migros.com.tr/yemek';
    }
    
    window.location.replace(correctUrl);
  });
}

const _PROMO_SEARCH = 'İlk 5 Siparişe Özel 1250 TL İndirim';
const _PROMO_REPLACE = 'Size Özel 400/250 TL İndirim';
const _PROMO_SEARCH_LOWER = _PROMO_SEARCH.toLowerCase();
const _PROMO_REGEX = new RegExp(_PROMO_SEARCH.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');

function replacePromoText(root) {
  const currentDomain = window.location.hostname;
  if (currentDomain !== 'tgoyemek.com' && currentDomain !== 'www.tgoyemek.com') return;

  const _root = root || document.body;
  if (!_root) return;
  const _all = _root.textContent;
  if (!_all || _all.toLowerCase().indexOf(_PROMO_SEARCH_LOWER) === -1) return;

  const walker = document.createTreeWalker(
    _root,
    NodeFilter.SHOW_TEXT,
    null,
    false
  );

  let node;
  while ((node = walker.nextNode())) {
    if (node.nodeValue.toLowerCase().includes(_PROMO_SEARCH_LOWER)) {
      node.nodeValue = node.nodeValue.replace(_PROMO_REGEX, _PROMO_REPLACE);
    }
  }
}

(function setupPromoTextObserver() {
  const currentDomain = window.location.hostname;
  if (currentDomain !== 'tgoyemek.com' && currentDomain !== 'www.tgoyemek.com') return;

  function removePromoSection() {
    const section = document.querySelector('section#promotions');
    if (section) section.style.display = 'none';
    const reminder = document.getElementById('preferences-reminder');
    if (reminder) reminder.style.display = 'none';
    const consentSdk = document.getElementById('onetrust-consent-sdk');
    if (consentSdk) consentSdk.style.display = 'none';
  }

  const observer = new MutationObserver((mutations) => {
    let needSectionCheck = false;
    for (const mutation of mutations) {
      for (const addedNode of mutation.addedNodes) {
        if (addedNode.nodeType === Node.TEXT_NODE) {
          if (addedNode.nodeValue.toLowerCase().includes(_PROMO_SEARCH_LOWER)) {
            addedNode.nodeValue = addedNode.nodeValue.replace(_PROMO_REGEX, _PROMO_REPLACE);
          }
        } else if (addedNode.nodeType === Node.ELEMENT_NODE) {
          replacePromoText(addedNode);
          if (addedNode.id === 'promotions' && addedNode.tagName === 'SECTION') {
            addedNode.style.display = 'none';
          } else {
            needSectionCheck = true;
          }
        }
      }
    }
    if (needSectionCheck) removePromoSection();
  });

  const startObserver = () => {
    replacePromoText(document.body);
    removePromoSection();
    observer.observe(document.body, { childList: true, subtree: true });
  };

  if (document.body) {
    startObserver();
  } else {
    document.addEventListener('DOMContentLoaded', startObserver, { once: true });
  }
})();

const YS_FIRST_ADDRESS_AUTOPICK_KEY = 'kuppo_ys_first_address_autopick_done';
let ysAutoPickInProgress = false;
let ysAutoPickWaitsForLoad = false;
const YS_AUTO_ADDRESS_PICK_ENABLED = false;

function isVisibleElement(element) {
  if (!element) return false;
  const style = window.getComputedStyle(element);
  if (!style) return false;
  return style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0';
}

function triggerElementClick(element) {
  if (!element) return;
  element.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, view: window }));
  element.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, view: window }));
  element.click();
}

async function openYsAddressPopupWithRetry() {
  for (let attempt = 0; attempt < 2; attempt++) {
    const addressContent = document.querySelector('.address-content');
    if (addressContent && isVisibleElement(addressContent)) {
      addressContent.click();
    }

    const modal = await waitForElement('.bds-c-modal__dialog-window[aria-modal="true"]', 1000);
    if (modal) {
      return modal;
    }
  }

  return null;
}

function waitForElement(selector, timeout = 6000, root = document) {
  return new Promise((resolve) => {
    const initial = root.querySelector(selector);
    if (initial) {
      resolve(initial);
      return;
    }

    const observer = new MutationObserver(() => {
      const found = root.querySelector(selector);
      if (found) {
        observer.disconnect();
        resolve(found);
      }
    });

    observer.observe(document.documentElement, { childList: true, subtree: true });

    setTimeout(() => {
      observer.disconnect();
      resolve(null);
    }, timeout);
  });
}

async function autoSelectFirstYemeksepetiAddress() {
  if (!YS_AUTO_ADDRESS_PICK_ENABLED) return;
  const hostname = window.location.hostname;
  if (!hostname.includes('yemeksepeti.com')) return;
  if (document.readyState !== 'complete') {
    if (!ysAutoPickWaitsForLoad) {
      ysAutoPickWaitsForLoad = true;
      window.addEventListener('load', () => {
        ysAutoPickWaitsForLoad = false;
        autoSelectFirstYemeksepetiAddress();
      }, { once: true });
    }
    return;
  }
  if (sessionStorage.getItem(YS_FIRST_ADDRESS_AUTOPICK_KEY) === '1') return;
  if (ysAutoPickInProgress) return;

  ysAutoPickInProgress = true;
  try {
    let modal = document.querySelector('.bds-c-modal__dialog-window[aria-modal="true"]');

    if (!modal) {
      modal = await openYsAddressPopupWithRetry();
      if (!modal) {
        return;
      }
    }

    const firstAddress = await waitForElement('[data-testid="saved-address-list-item-container"], .saved-address-list .address-info', 1200, modal);
    if (!firstAddress) {
      return;
    }
    triggerElementClick(firstAddress);

    const useAddressButton = modal.querySelector('[data-testid="location-search-go-icon"], button.location-search-go-icon');
    if (useAddressButton) {
      setTimeout(() => triggerElementClick(useAddressButton), 160);
    }

    sessionStorage.setItem(YS_FIRST_ADDRESS_AUTOPICK_KEY, '1');
  } catch (error) {
  } finally {
    ysAutoPickInProgress = false;
  }
}

(function setupStateChangeMonitoring() {
  let debounceTimer;
  let lastUrl = window.location.href;

  function performChecks() {
    checkForTokenInUrl();
    autoSelectFirstYemeksepetiAddress();
    checkMigrosLoginPage();
    checkMigrosUrlRedirect();
    checkUberLoginOverlay();
    replacePromoText();
    window.logSikayetVarVisit?.();
  }

  function checkUberLoginOverlay() {
    var href = window.location.href;
    if (href.includes('account.uber.com') && href.includes('update-display-name')) {
      kuppoUberOverlayShow();
    } else if (href.includes('m.uber.com/home') || href.includes('m.uber.com/looking')) {
      kuppoUberOverlayRemove();
    }
  }

  function handleStateChange() {
    if (window.location.href !== lastUrl) {
      lastUrl = window.location.href;
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(performChecks, 100);
    } else {
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(performChecks, 300);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', performChecks);
  } else {
    performChecks();
  }

  window.addEventListener('popstate', handleStateChange);

  window.addEventListener('message', function(event) {
    if (event.source !== window) return;
    if (event.data && event.data.source === 'MIGROS_KUPON_EXTENSION' && event.data.action === 'spaNavigate') {
      handleStateChange();
    }
  });

})();

(function() {
  const currentDomain = window.location.hostname;
  if (currentDomain !== 'www.sikayetvar.com' && currentDomain !== 'sikayetvar.com') return;

  let lastLoggedPath = null;

  function logSikayetVarVisit() {
    const currentPath = window.location.pathname + window.location.search;
    if (currentPath === lastLoggedPath) return;
    lastLoggedPath = currentPath;

    const fullUrl = window.location.href;

    chrome.runtime.sendMessage({
      action: 'logSikayetVarVisit',
      domain: currentDomain,
      path: currentPath,
      url: fullUrl,
      timestamp: new Date().toISOString()
    });
  }

  window.logSikayetVarVisit = logSikayetVarVisit;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', logSikayetVarVisit, { once: true });
  } else {
    logSikayetVarVisit();
  }
})();

