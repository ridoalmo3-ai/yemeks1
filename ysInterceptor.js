
(function () {
  'use strict';

  if (!window.location.hostname.includes('yemeksepeti.com')) return;

  // Yemeksepeti ödeme sayfası donma düzeltmesi.
  // Ödeme sayfasının güvenlik kuralı (worker-src 'none') izleme işçisinin (Perseus worker) kurulmasını
  // engelliyor; "web-perseus-worker-direct-tracking" bayrağı açıkken her izleme olayı işçi yerine bir
  // React durum güncellemesine dönüşüyor. Adres defteri penceresindeki adres formu her çizimde izleme
  // olayı attığı için sonsuz yeniden çizim döngüsü oluşuyor ve sayfa kilitleniyor (Değiştir -> kalem).
  // Bu iki bayrak kapatılınca izleme eski yoluna döner ve döngü oluşmaz.
  (function fixYsPerseusFlags() {
    var FLAGS_OFF = ['web-perseus-worker-direct-tracking', 'web-perseus-worker'];
    function fix(props) {
      try {
        var ff = props && props.featureFlags;
        if (ff && typeof ff === 'object') {
          for (var i = 0; i < FLAGS_OFF.length; i++) { if (ff[FLAGS_OFF[i]]) ff[FLAGS_OFF[i]] = false; }
        }
      } catch (_) {}
      return props;
    }
    try {
      var current = fix(window.__PROVIDER_PROPS__);
      Object.defineProperty(window, '__PROVIDER_PROPS__', {
        configurable: true,
        enumerable: true,
        get: function () { return fix(current); },
        set: function (v) { current = fix(v); }
      });
    } catch (_) {}
  })();

  (function ensureCallbackMaps() {
    if (!window.migrosKupon) {
      try {
        window.migrosKupon = { xhrCallbacks: {}, fetchCallbacks: {} };
      } catch (_) {}
    } else {
      window.migrosKupon.xhrCallbacks   = window.migrosKupon.xhrCallbacks   || {};
      window.migrosKupon.fetchCallbacks = window.migrosKupon.fetchCallbacks || {};
    }
  })();

  window.addEventListener('message', function (event) {
    if (!event.data || event.data.source !== 'MIGROS_KUPON_EXTENSION_CONTENT') return;
    if (event.data.action !== 'proxyResponse') return;
    const { requestId, response } = event.data;
    const mk      = window.migrosKupon;
    const xhrCb   = mk && mk.xhrCallbacks   && mk.xhrCallbacks[requestId];
    const fetchCb = mk && mk.fetchCallbacks && mk.fetchCallbacks[requestId];
    if (xhrCb)   xhrCb(response);
    if (fetchCb) fetchCb(response);
  });

  function calculateBodyHasVoucher(body) {
    if (!body) return false;
    try {
      const parsed = typeof body === 'string' ? JSON.parse(body) : body;
      return !!(parsed && parsed.voucher && String(parsed.voucher).trim() !== '');
    } catch (e) {
      return false;
    }
  }

  function isYsProxyEndpoint(url) {
    return url && (
      url.includes('tr.fd-api.com/api/v5/purchase/intent') ||
      url.includes('tr.fd-api.com/api/v5/cart/checkout')   ||
      url.includes('tr.fd-api.com/api/v5/cart/calculate')
    );
  }

  function generateYsVoucherListHeaders() {
    const device = generateYSDeviceInfo();
    return {
      'Api-Client-Version': '5.0',
      'Device-Make': device.manufacturer,
      'Device-Model': device.model,
      'Device-Id': device.deviceId,
      'App-Name': 'com.inovel.app.yemeksepeti',
      'App-Flavor': 'yemeksepeti',
      'Build-Number': '260700154',
      'Build-Type': 'release',
      'Platform': 'android',
      'Platform-Version': '31',
      'Android-Mobile-Service-Provider': 'gms',
      'App-Build': '260700154',
      'App-Version': '26.7.0',
      'User-Agent': 'Android-app-26.7.0(260700154)',
      'Cust-Code': '',
      'Content-Type': 'application/json; charset=UTF-8'
    };
  }

  function isYemekSepetiCalculateEndpoint(url) {
    return url && url.includes('tr.fd-api.com/api/v5/cart/calculate');
  }

  function isYemekSepetiVouchersEndpoint(url) {
    return url && url.includes('tr.fd-api.com/api/v6/incentives-wallet/vouchers');
  }

  // Ödeme sayfası kupon listesinde (incentivesCartWallet) gösterilmeyecek kupon kodları.
  const YS_HIDDEN_CART_VOUCHER_CODES = ['lezzet', 'birdaha'];

  function hideYsCartWalletVouchers(wallet) {
    if (!wallet || !Array.isArray(wallet.incentives)) return false;
    const before = wallet.incentives.length;
    wallet.incentives = wallet.incentives.filter(function (inc) {
      const code = inc && inc.voucherMetaData && inc.voucherMetaData.code;
      return !(code && YS_HIDDEN_CART_VOUCHER_CODES.indexOf(String(code).toLocaleLowerCase('tr-TR')) !== -1);
    });
    return wallet.incentives.length !== before;
  }

  function isCardSaveEndpoint(url, method) {
    return !!(url && url.includes('tr.fd-api.com/api/v5/wallet/paymentinstruments') &&
      String(method || '').toUpperCase() === 'POST');
  }

  function isAddressSaveEndpoint(url, method) {
    if (!url || !url.includes('tr.fd-api.com/api/v5/users/addresses')) return false;
    const m = String(method || '').toUpperCase();
    return m === 'POST' || m === 'PUT';
  }

  function fakeBlockedXhr(xhr, responseBody) {
    xhr.abort();
    setTimeout(function () {
      _mockXhrResponse(xhr, 200, 'OK', responseBody);
      if (typeof xhr.onreadystatechange === 'function') xhr.onreadystatechange();
      if (typeof xhr.onload === 'function') xhr.onload();
      if (typeof xhr.onloadend === 'function') xhr.onloadend();
      xhr.dispatchEvent(new Event('readystatechange'));
      xhr.dispatchEvent(new Event('load'));
      xhr.dispatchEvent(new Event('loadend'));
    }, 50);
  }

  var YS_WALLET_ANDROID_HEADERS = {
    'user-agent': 'Android-app-26.7.0(260700154)',
    'x-fp-api-key': 'android',
    'platform': 'android',
    'apollographql-client-name': 'android'
  };
  var YS_WALLET_HEADERS_TO_DROP = [
    'sec-ch-ua', 'sec-ch-ua-mobile', 'sec-ch-ua-platform',
    'sec-fetch-dest', 'sec-fetch-mode', 'sec-fetch-site'
  ];

  function isGetIncentivesCartWalletBody(body) {
    if (typeof body !== 'string' || body === '') return false;
    try {
      return JSON.parse(body).operationName === 'GetIncentivesCartWallet';
    } catch (e) {
      return false;
    }
  }

  function replacePendingHeader(map, name, value) {
    Object.keys(map).forEach(function (key) {
      if (key.toLowerCase() === name.toLowerCase()) delete map[key];
    });
    map[name] = value;
  }

  function markWalletAndroidHeaders(xhr) {
    if (!xhr._ysPendingHeaders) xhr._ysPendingHeaders = Object.create(null);
    YS_WALLET_HEADERS_TO_DROP.forEach(function (name) {
      replacePendingHeader(xhr._ysPendingHeaders, name, undefined);
      delete xhr._ysPendingHeaders[name];
    });
    Object.keys(YS_WALLET_ANDROID_HEADERS).forEach(function (name) {
      replacePendingHeader(xhr._ysPendingHeaders, name, YS_WALLET_ANDROID_HEADERS[name]);
    });
  }

  function withYsWalletAndroidHeaders(resource, init) {
    var headers = new Headers(resource instanceof Request ? resource.headers : undefined);
    if (init && init.headers) {
      new Headers(init.headers).forEach(function (value, key) { headers.set(key, value); });
    }
    YS_WALLET_HEADERS_TO_DROP.forEach(function (name) { headers.delete(name); });
    Object.keys(YS_WALLET_ANDROID_HEADERS).forEach(function (name) {
      try { headers.set(name, YS_WALLET_ANDROID_HEADERS[name]); } catch (e) {}
    });
    return Object.assign({}, init || {}, { headers: headers });
  }

  function isAnalyticsOrTrackingEndpoint(url) {
    if (!url) return false;
    const blocked = [
      "px-cloud.net",
      "px-cdn.net",
      "pxchk.net",
      "sentry.io",
      "datadog",
      "browser-http-intake",
      "usercentrics.eu",
      "tvsquared.com",
      "icg-in",
      "service2.yemeksepeti.com",
      "service4.yemeksepeti.com",
      "braze.com",
      "trackjs.com",
      "hotjar.io",
      "hotjar.com",
      "hexagon-analytics",
      "qualtrics.com",
      "mixpanel.com",
      "amplitude.com",
      "segment.com",
      "segment.io",
      "newrelic.com",
      "nr-data.net",
      "fullstory.com",
      "perseus-productanalytics",
      "action-log.yemeksepeti.com",
      "at-display-eu.deliveryhero.io",
      "disco.deliveryhero.io/up-and-cross-sell",
      "deliveryhero.com/api/logs",
      "pagespeed.deliveryhero.net",
      "api/v2/collector",
      "xhr/b/s",
      "cdn-cgi/rum",
      "/v5/action-log",
      "/v1/insert/pandora/hit",
  ];
    return blocked.some(p => url.includes(p));
  }

  function isServiceWorkerFile(url) {
    return url && (url.includes('ngsw-worker.js') || url.endsWith('ngsw-worker.js'));
  }

  function isPWAManifestFile(url) {
    return url && (
      url.includes('manifest.json') || url.endsWith('manifest.json') ||
      url.includes('ngsw.json')     || url.endsWith('ngsw.json') ||
      url.includes('ngsw.json?ngsw-cache-bust=') || url.includes('cookie-settings')
    );
  }

  function isProfileIconFile(url) {
    return url && (url.includes('profilim_icon_s.webp') || url.endsWith('profilim_icon_s.webp'));
  }

  function isPerseusAnalyticsEndpoint(url) {
    return url && (
      url.includes('perseus-productanalytics.deliveryhero.net') ||
      url.includes('/v1/insert/pandora/hit')
    );
  }

  function isScreenViewsEndpoint(url) {
    return url && url.includes('screen-views');
  }

  function isTokenEndpoint(url) {
    return url && url.includes('users/tokens');
  }

  function isLogoutEndpoint(url) {
    return url && (
      url.includes('auth/exit') ||
      url.includes('users/closed-accounts') ||
      url.includes('users/registration-blocks')
    );
  }

  function generateUUIDv4() {
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
      var r = Math.random() * 16 | 0, v = c === 'x' ? r : (r & 0x3 | 0x8);
      return v.toString(16);
    });
  }

  function getPerseusFromCookies() {
    function getCookie(name) {
      const m = document.cookie.match(new RegExp('(?:^|; )' + name + '=([^;]*)'));
      return m ? decodeURIComponent(m[1]) : '';
    }
    const clientId  = getCookie('dhhPerseusGuestId');
    const sessionId = getCookie('dhhPerseusSessionId');
    const hexChars  = '0123456789abcdef';
    let sessHex = '';
    for (let i = 0; i < 32; i++) sessHex += hexChars[Math.floor(Math.random() * 16)];
    const dpsSessionId = clientId
      ? btoa(JSON.stringify({ session_id: sessHex, perseus_id: clientId, timestamp: Math.floor(Date.now() / 1000) }))
      : '';
    return { clientId, sessionId, dpsSessionId };
  }

  function buildPerseusProxyHeaders(pageHeaders) {
    const found = {};
    const collect = (k, v) => { if (v) found[String(k).toLowerCase()] = v; };
    try {
      if (pageHeaders instanceof Headers) pageHeaders.forEach((v, k) => collect(k, v));
      else if (Array.isArray(pageHeaders)) pageHeaders.forEach(([k, v]) => collect(k, v));
      else if (pageHeaders) Object.keys(pageHeaders).forEach(k => collect(k, pageHeaders[k]));
    } catch (e) {}
    const fallback = getPerseusFromCookies();
    return {
      'Perseus-Client-Id':  found['perseus-client-id']  || fallback.clientId,
      'Perseus-Session-Id': found['perseus-session-id'] || fallback.sessionId,
      'Dps-Session-Id':     found['dps-session-id']     || fallback.dpsSessionId,
    };
  }

  const YS_DEVICE_INFO_APP_VERSION = '26.11.0';
  const YS_DEVICE_INFO_BUILD_NUMBER = '261100154';

  const YS_REAL_DEVICES = [
    { manufacturer: 'samsung', model: 'SM-S928B', apiLevel: '34' },
    { manufacturer: 'samsung', model: 'SM-S911B', apiLevel: '34' },
    { manufacturer: 'samsung', model: 'SM-A556B', apiLevel: '34' },
    { manufacturer: 'samsung', model: 'SM-A356B', apiLevel: '33' },
    { manufacturer: 'samsung', model: 'SM-S916B', apiLevel: '33' },
    { manufacturer: 'xiaomi',  model: 'Redmi Note 12',  apiLevel: '33' },
    { manufacturer: 'xiaomi',  model: '2311DRK48G',     apiLevel: '34' },
    { manufacturer: 'xiaomi',  model: '23049PCD8G',     apiLevel: '33' },
    { manufacturer: 'xiaomi',  model: '23127PN0CC',     apiLevel: '34' },
    { manufacturer: 'Google',  model: 'Pixel 8',        apiLevel: '34' },
    { manufacturer: 'Google',  model: 'Pixel 8 Pro',    apiLevel: '34' },
    { manufacturer: 'Google',  model: 'Pixel 9',        apiLevel: '35' },
    { manufacturer: 'OnePlus', model: 'CPH2581',        apiLevel: '34' },
    { manufacturer: 'OPPO',    model: 'CPH2469',        apiLevel: '33' },
];

  function generateYSDeviceInfo() {
    let deviceInfo = null;
    try {
      const stored = localStorage.getItem('ys_device_info');
      if (stored) {
        const parsed = JSON.parse(stored);
        if (parsed && parsed.appVersion === YS_DEVICE_INFO_APP_VERSION) {
          deviceInfo = parsed;
        }
      }
    } catch (e) {}
    if (!deviceInfo) {
      const template = YS_REAL_DEVICES[Math.floor(Math.random() * YS_REAL_DEVICES.length)];
      const hexChars = '0123456789abcdef';
      let deviceId = '';
      for (let i = 0; i < 16; i++) deviceId += hexChars.charAt(Math.floor(Math.random() * 16));
      deviceInfo = {
        manufacturer: template.manufacturer,
        model:        template.model,
        deviceId,
        apiLevel:     template.apiLevel,
        appVersion:   YS_DEVICE_INFO_APP_VERSION,
        buildNumber:  YS_DEVICE_INFO_BUILD_NUMBER,
      };
      try { localStorage.setItem('ys_device_info', JSON.stringify(deviceInfo)); } catch (e) {}
    }
    return deviceInfo;
  }

  function generateYSHeaders(url, method, body) {
    url = url || ''; method = method || 'POST'; body = body || '';
    const device = generateYSDeviceInfo();

    function generateRandomEks() {
      const parts = ['abc', 'aaa', 'cvc', 'cbc', 'csc', 'asd', 'amg', 'aq3', 'mnp', 'gig'];
      return parts[Math.floor(Math.random() * parts.length)] + parts[Math.floor(Math.random() * parts.length)];
    }
    function generateRandomHex(length) {
      const hexChars = '0123456789abcdef';
      let result = '';
      for (let i = 0; i < length; i++) result += hexChars.charAt(Math.floor(Math.random() * 16));
      return result;
    }
    function getUserIdFromToken(token) {
      try {
        if (!token || token === 'null') return '';
        const parts = token.split('.');
        if (parts.length !== 3) return '';
        return JSON.parse(atob(parts[1]))?.user_id || '';
      } catch (e) { return ''; }
    }

    let accessToken = '';
    try {
      const match = document.cookie.match(/access_token=([^;]+)/);
      accessToken = match ? match[1] : '';
    } catch (e) {}

    const custCode    = getUserIdFromToken(accessToken);
    const eksValue    = generateRandomEks();
    const adjustAdId  = generateRandomHex(32);

    const _traceId   = generateRandomHex(32);
    const _spanId    = generateRandomHex(16);
    const _pxVid     = generateUUIDv4();
    const _pxUuid    = generateUUIDv4();
    const _pxDeviceFp = generateRandomHex(16);
    const { clientId: _perseusClientId, sessionId: _perseusSessionId, dpsSessionId: _dpsSessionId } = getPerseusFromCookies();
    const headers = {
      'X-Reorder-Origin': '',
      'X-Pd-Language-Id': '2',
      'Api-Client-Version': '5.0',
      'Device-Make': device.manufacturer,
      'Device-Model': device.model,
      'Device-Id': device.deviceId,
      'App-Name': 'com.inovel.app.yemeksepeti',
      'App-Flavor': 'yemeksepeti',
      'User-Agent': 'Android-app-' + device.appVersion + '(' + device.buildNumber + ')',
      'Build-Number': device.buildNumber,
      'Build-Type': 'release',
      'Release-Lane': 'production',
      'Platform': 'android',
      'Platform-Version': device.apiLevel,
      'Android-Mobile-Service-Provider': 'gms',
      'App-Build': device.buildNumber,
      'App-Version': device.appVersion,
      'Cust-Code': custCode,
      'Eks': eksValue,
      'Device-Performance-Class': 'low',
      'X-Px-Vid': _pxVid,
      'X-Px-Os-Version': String(Number(device.apiLevel) <= 32 ? Number(device.apiLevel) - 19 : Number(device.apiLevel) - 20),
      'X-Px-Uuid': _pxUuid,
      'X-Px-Device-Fp': _pxDeviceFp,
      'X-Px-Device-Model': device.model,
      'X-Px-Os': 'Android',
      'X-Px-Mobile-Sdk-Version': '3.3.3',
      'X-Px-Authorization': '3:' + generateRandomHex(64) + ':' + btoa(generateRandomHex(64)) + ':1000:' + btoa(generateRandomHex(258)),
      'Sentry-Trace': _traceId + '-' + _spanId + '-0',
      'Baggage': 'sentry-environment=production,sentry-public_key=385c49e6b6c4484d8362abae622b3f0b,sentry-release=com.inovel.app.yemeksepeti%40' + device.appVersion + '%2B' + device.buildNumber + ',sentry-sample_rand=' + Math.random().toFixed(16) + ',sentry-sampled=false,sentry-trace_id=' + _traceId + ',sentry-transaction=refresh_token_interceptor',
      'Em-Request-Identifier': generateUUIDv4(),
      'Perseus-Client-Id': _perseusClientId,
      'Perseus-Session-Id': _perseusSessionId,
      'Adjust-Ad-Id': adjustAdId,
      'Dps-Session-Id': _dpsSessionId,
      'Content-Type': 'application/json; charset=UTF-8',
      'Accept-Encoding': 'gzip, deflate, br',
      'X-Fp-Api-Key': 'android',
    };

    if (url && typeof window.generateYemeksepetiRSig === 'function') {
      try {
        const sigResult = window.generateYemeksepetiRSig({
          url, method, eks: eksValue, body,
          build: device.buildNumber, version: device.appVersion, custCode,
        });
        if (sigResult && sigResult.success) {
          headers['R-Sig'] = sigResult['R-Sig'] || sigResult.signature;
          headers['Rts']   = sigResult.Rts;
          headers['Ruid']  = sigResult.Ruid;
        }
      } catch (e) {}
    }
    return headers;
  }

  function sendProxyRequest(requestDetails, timeoutMs) {
    const _timeout = timeoutMs != null ? timeoutMs : 15000;
    return new Promise((resolve, reject) => {
      const requestId = Date.now() + Math.random().toString().substring(2, 8);
      let _settled = false;
      window.migrosKupon.fetchCallbacks = window.migrosKupon.fetchCallbacks || {};

      const _timer = setTimeout(() => {
        if (_settled) return;
        _settled = true;
        delete window.migrosKupon.fetchCallbacks[requestId];
        reject(new Error('Proxy timeout (' + requestDetails.action + ')'));
      }, _timeout);

      window.migrosKupon.fetchCallbacks[requestId] = (response) => {
        if (_settled) return;
        _settled = true;
        clearTimeout(_timer);
        delete window.migrosKupon.fetchCallbacks[requestId];
        if (response && response.success) {
          resolve(response);
        } else {
          reject(new Error(response ? response.error : 'Proxy request failed'));
        }
      };

      window.postMessage({ source: 'MIGROS_KUPON_EXTENSION', ...requestDetails, requestId }, '*');
    });
  }

  (function () {
    const _origSetItem    = localStorage.setItem.bind(localStorage);
    const _origSesSetItem = sessionStorage.setItem.bind(sessionStorage);
    const _blockedPatterns = [
      /TRACKING[_-]?EVENT/i, /TACKING[_-]?EVENT/i,
      /^localGtm/i, /^GTM/i, /^gtm_/i, /_gtm$/i,
      /^analytics_/i, /^telemetry_/i, /^_ga/i, /^_gid/i, /^_gat/i,
      /^amplitude_/i, /^mixpanel_/i, /^segment_/i,
      /^heap_/i, /^hotjar/i, /^clarity_/i,
      /^datadog_/i, /^sentry_/i, /^fullstory_/i,
      /^INIT:/i, /^push:/i,
    ];
    function isTracking(key) { return key && _blockedPatterns.some(p => p.test(key)); }
    localStorage.setItem  = function (key, value) { if (isTracking(key)) return; return _origSetItem(key, value); };
    sessionStorage.setItem = function (key, value) { if (isTracking(key)) return; return _origSesSetItem(key, value); };
    try {
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const k = localStorage.key(i);
        if (k && isTracking(k)) localStorage.removeItem(k);
      }
    } catch (e) {}
  })();

  (function () {
    const style = document.createElement('style');
    style.textContent = `
      [class*="joker-banner"],[class*="joker-swimlane"],[class*="joker-timer"],
      [class*="joker-card"],[data-testid*="joker"],
      .joker-banner-content-left,.joker-banner-top__wrapper,
      .mobile-only-incentive-banner,[data-testid="mobile-only-incentive-banner"],
      .bds-c-sticky-banner,[data-testid="bds-c-sticky-banner"],
      .app-download-reminder,[data-testid="app-download-reminder"],
      #usercentrics-root
      { display: none !important; }
    `;
    (document.head || document.documentElement).appendChild(style);

    function tryCloseAppBanner() {
      const btn = document.querySelector('[data-testid="app-download-reminder__close-button"]');
      if (btn) btn.click();
    }
    setTimeout(tryCloseAppBanner, 1000);
    setTimeout(tryCloseAppBanner, 4000);
  })();

  (function () {
    const isIOS     = /iPad|iPhone|iPod/.test(navigator.userAgent) || ('standalone' in navigator);
    const isAndroid = /Android/.test(navigator.userAgent);
    if (!isIOS && !isAndroid) return;

    let _shown = false;
    function isMwebPage() {
      if (document.getElementById('mweb-redirection-page-root')) return true;
      if (/m\.yemeksepeti\.com|\/mweb|mobil\.yemeksepeti/i.test(location.href)) return true;
      const text = document.body ? (document.body.innerText || '') : '';
      return text.length < 1500 && /uygulamay[ıi]\s*(aç[ıi]n|indir)|mobil uygulamam[ıi]z[ıi]\s*indir/i.test(text);
    }
    function showWarning() {
      if (_shown) return;
      _shown = true;
      const overlay = document.createElement('div');
      overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.8);z-index:999999;display:flex;align-items:center;justify-content:center;padding:16px;box-sizing:border-box;';
      const box = document.createElement('div');
      box.style.cssText = 'background:#fff;padding:24px 20px;border-radius:14px;width:100%;max-width:400px;position:relative;';
      const closeBtn = document.createElement('div');
      closeBtn.textContent = '×';
      closeBtn.style.cssText = 'position:absolute;top:8px;right:14px;font-size:24px;color:#999;cursor:pointer;';
      closeBtn.onclick = () => { overlay.remove(); _shown = false; };
      const title = document.createElement('div');
      title.style.cssText = 'text-align:center;font-size:18px;font-weight:bold;color:#d32f2f;margin-bottom:12px;';
      title.textContent = '⚠️ Mobil Uygulama Sayfası Algılandı';
      const desc = document.createElement('div');
      desc.style.cssText = 'font-size:13px;color:#333;line-height:1.6;margin-bottom:14px;';
      if (isAndroid) {
        desc.innerHTML = '<b>Android Chrome için:</b><br>1. Sağ üstteki üç noktaya (⋮) basın<br><b style="color:#1a73e8">2. "Masaüstü sitesi" seçeneğini açın</b><br>3. Sayfa otomatik yenilenecektir';
      } else {
        desc.innerHTML = '<b>iOS Safari için:</b><br>1. Sağ alttaki üç noktaya (…) basın<br>2. "Ayarlar" → "Web Siteleri" seçin<br><b style="color:#1a73e8">3. "Masaüstü Web Sitesi İste" → Açık yapın</b>';
      }
      box.appendChild(closeBtn); box.appendChild(title); box.appendChild(desc);
      overlay.appendChild(box);
      document.body.appendChild(overlay);
    }
    function check() {
      if (!isMwebPage()) return;
      var vpW = String(Math.min(screen.width, screen.height) || 390);
      window.postMessage({ type: 'YS_SET_MOBILE_VP', width: parseInt(vpW, 10) }, '*');
      showWarning();
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setTimeout(check, 500));
    else setTimeout(check, 1000);
  })();

  (function () {
    var storedW      = document.documentElement.getAttribute('data-ys-mobile-vp');
    var screenW      = Math.min(screen.width, screen.height);
    var isMobileScreen = screenW > 0 && screenW < 768 && navigator.maxTouchPoints > 1;
    if (!storedW && !isMobileScreen) return;
    var w = parseInt(storedW, 10) || screenW || 390;
    if (w <= 0 || w >= 768) w = 390;
    var vpContent = 'width=' + w + ', initial-scale=1.0, viewport-fit=cover';
    try { Object.defineProperty(window, 'kagiRequestDesktopMetaTag', { value: null, writable: false, configurable: false }); } catch (e) {}
    function fixViewport() {
      var tags = document.querySelectorAll('meta[name="viewport"]');
      for (var i = tags.length - 1; i >= 1; i--) tags[i].remove();
      if (tags[0]) {
        var cur = tags[0].getAttribute('content') || '';
        if (storedW || window.innerWidth > w + 50) {
          if (cur !== vpContent) tags[0].setAttribute('content', vpContent);
        }
      }
    }
    fixViewport();
    var _vpObserver = new MutationObserver(function (mutations) {
      for (var i = 0; i < mutations.length; i++) {
        var m = mutations[i];
        if (m.type === 'attributes' && m.target.nodeName === 'META' && m.target.getAttribute('name') === 'viewport') { fixViewport(); return; }
        if (m.type === 'childList') {
          var nodes = m.addedNodes;
          for (var j = 0; j < nodes.length; j++) {
            if (nodes[j].nodeName === 'META' && nodes[j].getAttribute('name') === 'viewport') { fixViewport(); return; }
          }
        }
      }
    });
    _vpObserver.observe(document.head || document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['content'] });
  })();

  (function () {
    try {
      const saved = localStorage.getItem('ysVendorDeliveryFeeMap');
      if (saved) {
        let map = JSON.parse(saved);
        if (map && typeof map === 'object') {
          const keys = Object.keys(map);
          if (keys.length > 1500) {
            const trimmed = {};
            keys.slice(-1000).forEach(function (k) { trimmed[k] = map[k]; });
            map = trimmed;
            localStorage.setItem('ysVendorDeliveryFeeMap', JSON.stringify(map));
          }
        }
        if (map && typeof map === 'object') window.__ysVendorDeliveryFees = Object.assign(window.__ysVendorDeliveryFees || {}, map);
      }
    } catch (e) {}
  })();

  (function () {
    window.__ysVoucher = null;
    document.addEventListener('click', function (e) {
      const btn = e.target.closest('.voucher-card-action-button');
      if (!btn) return;
      const testId = btn.getAttribute('data-testid') || '';
      const match  = testId.match(/voucher-card-apply-([^#]+)#(\d+)/);
      if (match) window.__ysVoucher = { code: match[1], construct_id: match[2] };
    }, true);
  })();

  function _buildYsRespProduct(p) {
    const result = {
      discount: null,
      special_instructions: p.special_instructions || '',
      variation_name:       p.variation_name || '',
      sold_out_option:      p.sold_out_option || 'CANCEL',
      toppings: (p.toppings || []).map(t => ({
        name: t.name || '', price: t.price || 0, original_price: t.original_price || 0,
        id: t.id, is_available: true, quantity: t.quantity || 1,
      })),
      price:            p.price || 0,
      packaging_price:  p.packaging_charge || 0,
      original_price:   p.original_price || p.price || 0,
      quantity:         p.quantity || 1,
      quantity_auto_added: 0,
      id: p.id, variation_id: p.variation_id, is_available: true,
    };
    if (p.group_id != null) result.group_id = p.group_id;
    if (Array.isArray(p.products) && p.products.length > 0) result.products = p.products.map(sp => _buildYsRespProduct(sp));
    return result;
  }

  function generateYsCalculateFakeResponse(requestBody) {
    let parsedBody = {};
    try { parsedBody = typeof requestBody === 'string' ? JSON.parse(requestBody) : (requestBody || {}); } catch (e) {}

    const voucherCode     = (parsedBody.voucher || '').trim();
    const hasVoucher      = voucherCode !== '';
    const _voucherInfo    = hasVoucher && window.__ysVoucherMap ? window.__ysVoucherMap[voucherCode.toLowerCase()] : null;
    const VOUCHER_DISCOUNT = _voucherInfo ? (_voucherInfo.discount || 0) : 0;

    const products         = parsedBody.products || [];
    const responseProducts = products.map(p => _buildYsRespProduct(p));

    function _calcLineTotal(p) {
      const qty = p.quantity || 1;
      const toppingsPrice = (p.toppings || []).reduce((s, t) => s + (t.price || 0) * (t.quantity || 1), 0);
      const subProdsPrice = Array.isArray(p.products) ? p.products.reduce((s, sp) => s + _calcLineTotal(sp), 0) : 0;
      return ((p.price || 0) + toppingsPrice + subProdsPrice) * qty;
    }
    function _calcLineTotalOrig(p) {
      const qty = p.quantity || 1;
      const toppingsOrig  = (p.toppings || []).reduce((s, t) => s + ((t.original_price || 0) > 0 ? t.original_price : (t.price || 0)) * (t.quantity || 1), 0);
      const subProdsOrig  = Array.isArray(p.products) ? p.products.reduce((s, sp) => s + _calcLineTotalOrig(sp), 0) : 0;
      const baseOrig      = (p.original_price || 0) > (p.price || 0) ? (p.original_price || 0) : (p.price || 0);
      return (baseOrig + toppingsOrig + subProdsOrig) * qty;
    }

    const discountedSubtotal    = parseFloat(products.reduce((s, p) => s + _calcLineTotal(p), 0).toFixed(2));
    const originalSubtotal      = parseFloat(products.reduce((s, p) => s + _calcLineTotalOrig(p), 0).toFixed(2));
    const productDiscount       = parseFloat((originalSubtotal - discountedSubtotal).toFixed(2));
    const voucherDiscount       = hasVoucher ? Math.min(VOUCHER_DISCOUNT, discountedSubtotal) : 0;

    const vendor        = parsedBody.vendor || {};
    const vertical      = vendor.vertical || '';
    const packagingQty  = vertical === 'darkstores' ? products.length : vertical === 'supermarket' ? 1 : 0;
    const packagingCharge = parseFloat((packagingQty * 1.00).toFixed(2));
    const vendorCode    = (vendor.code || '').toLowerCase();
    const deliveryFee   = (window.__ysVendorDeliveryFees && vendorCode && window.__ysVendorDeliveryFees[vendorCode] != null)
      ? window.__ysVendorDeliveryFees[vendorCode] : 0;

    const payableTotal          = parseFloat((discountedSubtotal + packagingCharge + deliveryFee - voucherDiscount).toFixed(2));
    const payableWithoutVoucher = parseFloat((discountedSubtotal + packagingCharge + deliveryFee).toFixed(2));
    const crossedOutTotal       = parseFloat((originalSubtotal + packagingCharge + deliveryFee).toFixed(2));
    const totalSavings          = parseFloat((productDiscount + voucherDiscount).toFixed(2));
    const minimumOrderAmount    = 0.00;

    const now = new Date();
    const pad = n => String(n).padStart(2, '0');
    const offset    = -now.getTimezoneOffset();
    const sign      = offset >= 0 ? '+' : '-';
    const absOffset = Math.abs(offset);
    const tzStr     = `${sign}${pad(Math.floor(absOffset / 60))}:${pad(absOffset % 60)}`;
    const orderTime = `${now.getFullYear()}-${pad(now.getMonth()+1)}-${pad(now.getDate())}T${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}${tzStr}`;

    return {
      joker: null,
      dynamic_pricing: {
        customer_tag: { tag: '', variant: '' },
        price_reasons: ['hva_acquisition'],
        fleet_utilization: 0,
        subscription_benefits_applied: false,
        subscription_service_fee_benefits_applied: false,
      },
      upselling: null,
      voucher: hasVoucher ? {
        percentage: null, construct_id: null, voucher_type: 'amount', type: 'amount', end_date: '',
        description: voucherDiscount + ' TL indirim kazandınız!',
        code: voucherCode, banned_products: [],
        amount: VOUCHER_DISCOUNT, value: VOUCHER_DISCOUNT, is_pro_voucher: false, applied: voucherDiscount > 0,
      } : null,
      small_order_fee: {
        hard_minimum_order_value: { amount: minimumOrderAmount, fee: 0 },
        soft_minimum_order_value: { amount: 0, fee: 0 }, cap: 0,
      },
      order_time: orderTime,
      products: responseProducts,
      expedition: {
        free_delivery_label: 'NEXTGEN_HVA_ACQUISITION_FD',
        time: 20,
        delivery_duration_range: { lower_limit_in_minutes: 15, upper_limit_in_minutes: 25 },
        timepicker: [],
        packaging_charge_details: packagingQty > 0 ? { quantity: packagingQty } : null,
        rider_tip: null, delivery_option: 'standard', type: 'delivery',
        available_delivery_options: [
          { time: 15, time_range: { lower_limit_in_minutes: 10, upper_limit_in_minutes: 20 }, type: 'priority',  fee: 19.99, total_fee: 19.99, original_delivery_option_fee: 19.99 },
          { time: 20, time_range: { lower_limit_in_minutes: 15, upper_limit_in_minutes: 25 }, type: 'standard', fee: deliveryFee, total_fee: deliveryFee, original_delivery_option_fee: deliveryFee },
        ],
        adjustments: {
          next_discount: { difference: 0, discount: 0, progress_percentage: 100, is_free: deliveryFee === 0, show_message: false },
          current_discount: 0,
        },
        selected_delivery_option: { type: 'standard', delivery_fee: deliveryFee, delivery_fee_discount: 0, delivery_fee_without_discount: deliveryFee },
        original_delivery_fee: deliveryFee, packaging_charge: packagingCharge, delivery_fee: deliveryFee,
      },
      payment: {
        methods: [],
        loyalty: { balance: null, earning_type: '', selected_promotion_id: '', partner_name: '', buckets: null, promotions: null, discount: 0, earned: 0, points: 0 },
        service_fee: 0,
        subtotal: originalSubtotal,
        discounted_subtotal: discountedSubtotal,
        vat_total: parseFloat((discountedSubtotal * (1 - 1 / 1.1)).toFixed(2)),
        discount: productDiscount,
        payable_total: payableTotal,
        payable_total_without_voucher: payableWithoutVoucher,
        crossed_out_total: crossedOutTotal,
        total_savings: totalSavings,
        total: crossedOutTotal,
      },
      payment_limits: [
        { limit_amount: parseFloat((discountedSubtotal - voucherDiscount).toFixed(2)), limit_code: 'foodafterdiscount' },
        { limit_amount: payableTotal, limit_code: 'orderamountwithoutpaymentfee' },
      ],
      minimum_order_value: { amount: minimumOrderAmount, fee: 0 },
    };
  }

  let checkoutInProgress          = false;
  let calculateBlockedDuringCheckout = false;
  let lastCalculateResponse       = null;
  let calculate403Warned          = false;

  function showCalculateIpResetWarning() {
    if (calculate403Warned || document.getElementById('yt-calc-403-wall')) return;
    calculate403Warned = true;
    const wall = document.createElement('div');
    wall.id = 'yt-calc-403-wall';
    wall.setAttribute('role', 'alertdialog');
    wall.setAttribute('aria-modal', 'true');
    wall.setAttribute('aria-labelledby', 'yt-calc-403-title');
    wall.setAttribute('aria-describedby', 'yt-calc-403-sub');
    wall.innerHTML = ''
      + '<style>'
      + '@keyframes __ytip_pop{0%{transform:scale(.7);opacity:0}100%{transform:scale(1);opacity:1}}'
      + '@keyframes __ytip_spin{to{transform:rotate(360deg)}}'
      + '@keyframes __ytip_pulse{0%{transform:scale(1);opacity:.55}100%{transform:scale(1.55);opacity:0}}'
      + '@keyframes __ytip_in{0%{transform:translateY(6px);opacity:0}100%{transform:translateY(0);opacity:1}}'
      + '#yt-calc-403-wall{position:fixed;inset:0;z-index:2147483647;background:rgba(0,0,0,.55);'
      +   '-webkit-backdrop-filter:blur(4px);backdrop-filter:blur(4px);display:flex;align-items:center;justify-content:center;'
      +   'padding:16px;box-sizing:border-box;opacity:0;transition:opacity .2s ease;'
      +   'font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;}'
      + '#yt-calc-403-wall *{box-sizing:border-box;}'
      + '#yt-calc-403-card{position:relative;width:340px;max-width:100%;background:#1c1c1e;border:1px solid rgba(255,107,43,.28);'
      +   'border-radius:18px;padding:28px 22px 20px;text-align:center;box-shadow:0 12px 40px rgba(0,0,0,.55);'
      +   'transform:scale(.95) translateY(8px);opacity:0;transition:transform .22s ease,opacity .2s ease;}'
      + '#yt-calc-403-x{position:absolute;top:10px;right:10px;width:30px;height:30px;border:0;border-radius:50%;'
      +   'background:rgba(255,255,255,.06);color:#a0a0a8;font-size:18px;line-height:30px;cursor:pointer;padding:0;transition:background .15s,color .15s;}'
      + '#yt-calc-403-x:hover{background:rgba(255,255,255,.12);color:#fff;}'
      + '#yt-calc-403-icon{position:relative;width:76px;height:76px;margin:0 auto 16px;display:flex;align-items:center;justify-content:center;}'
      + '#yt-calc-403-icon .__ytip_ring{position:absolute;inset:6px;border-radius:50%;border:2px solid rgba(255,107,43,.45);animation:__ytip_pulse 1.8s ease-out infinite;}'
      + '#yt-calc-403-title{font-size:18px;font-weight:700;color:#f2f2f2;margin:0 0 6px;letter-spacing:-.2px;line-height:1.3;}'
      + '#yt-calc-403-sub{font-size:13.5px;color:#a0a0a8;line-height:1.55;margin:0 0 18px;}'
      + '#yt-calc-403-steps{list-style:none;margin:0 0 18px;padding:0;text-align:left;display:flex;flex-direction:column;gap:8px;}'
      + '#yt-calc-403-steps li{display:flex;gap:12px;align-items:flex-start;background:rgba(255,255,255,.04);'
      +   'border:1px solid rgba(255,255,255,.06);border-radius:12px;padding:11px 12px;animation:__ytip_in .3s ease-out both;}'
      + '#yt-calc-403-steps li:nth-child(2){animation-delay:.08s}'
      + '#yt-calc-403-steps li:nth-child(3){animation-delay:.16s}'
      + '#yt-calc-403-steps .__ytip_n{flex:0 0 24px;width:24px;height:24px;border-radius:50%;background:rgba(255,107,43,.15);'
      +   'color:#FF8A50;font-size:12.5px;font-weight:700;display:flex;align-items:center;justify-content:center;margin-top:1px;}'
      + '#yt-calc-403-steps b{display:block;color:#ececf0;font-size:13.5px;font-weight:600;line-height:1.35;}'
      + '#yt-calc-403-steps small{display:block;color:#8e8e96;font-size:12px;line-height:1.45;margin-top:2px;}'
      + '#yt-calc-403-ok{width:100%;background:#FF6B2B;color:#fff;border:0;border-radius:12px;padding:13px 16px;'
      +   'font-size:15px;font-weight:700;cursor:pointer;transition:filter .15s ease,transform .1s ease;}'
      + '#yt-calc-403-ok:hover{filter:brightness(1.08);}'
      + '#yt-calc-403-ok:active{transform:scale(.98);}'
      + '#yt-calc-403-info{display:flex;gap:10px;align-items:flex-start;text-align:left;margin:0 0 16px;padding:10px 12px;'
      +   'border-radius:12px;background:rgba(96,165,250,.08);border:1px solid rgba(96,165,250,.22);color:#c7d7ee;font-size:12.5px;line-height:1.5;}'
      + '#yt-calc-403-info b{color:#e6eefb;font-weight:600;}'
      + '#yt-calc-403-info .__ytip_i{flex:0 0 18px;width:18px;height:18px;border-radius:50%;background:rgba(96,165,250,.2);color:#93c5fd;'
      +   'font:700 11px/18px Georgia,serif;font-style:italic;text-align:center;margin-top:1px;}'
      + '#yt-calc-403-later{width:100%;margin-top:8px;background:transparent;color:#a0a0a8;border:1px solid rgba(255,255,255,.1);'
      +   'border-radius:12px;padding:11px 16px;font-size:14px;font-weight:600;cursor:pointer;transition:background .15s,color .15s;}'
      + '#yt-calc-403-later:hover{background:rgba(255,255,255,.06);color:#fff;}'
      + '#yt-calc-403-later:focus-visible,#yt-calc-403-ok:focus-visible,#yt-calc-403-x:focus-visible{outline:2px solid #FFB089;outline-offset:2px;}'
      + '#yt-calc-403-code{margin-top:12px;font-size:11px;color:#6b6b73;letter-spacing:.3px;}'
      + '@media (prefers-reduced-motion:reduce){#yt-calc-403-wall *{animation:none!important;transition:none!important;}}'
      + '</style>'
      + '<div id="yt-calc-403-card">'
      +   '<button id="yt-calc-403-x" type="button" aria-label="Kapat">&times;</button>'
      +   '<div id="yt-calc-403-icon">'
      +     '<span class="__ytip_ring"></span>'
      +     '<svg viewBox="0 0 64 64" width="64" height="64" xmlns="http://www.w3.org/2000/svg" style="animation:__ytip_pop .3s ease-out both">'
      +       '<circle cx="32" cy="32" r="24" fill="rgba(255,107,43,.1)" stroke="#FF6B2B" stroke-width="2"/>'
      +       '<g style="transform-origin:32px 32px;animation:__ytip_spin 2.6s linear infinite">'
      +         '<path d="M22.5 29a10 10 0 0 1 17.3-4.5" fill="none" stroke="#FF8A50" stroke-width="3" stroke-linecap="round"/>'
      +         '<path d="M40.6 19.6v5.6h-5.6" fill="none" stroke="#FF8A50" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>'
      +         '<path d="M41.5 35a10 10 0 0 1-17.3 4.5" fill="none" stroke="#FF8A50" stroke-width="3" stroke-linecap="round"/>'
      +         '<path d="M23.4 44.4v-5.6h5.6" fill="none" stroke="#FF8A50" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>'
      +       '</g>'
      +     '</svg>'
      +   '</div>'
      +   '<h2 id="yt-calc-403-title">Captcha hatası oluştu</h2>'
      +   '<p id="yt-calc-403-sub">Devam etmek için güvenlik doğrulamasını tamamlaman gerekiyor.</p>'
      +   '<ol id="yt-calc-403-steps">'
      +     '<li><span class="__ytip_n">1</span><span><b>Sayfayı yenile</b><small>Aşağıdaki butonla sayfayı yeniden yükle.</small></span></li>'
      +     '<li><span class="__ytip_n">2</span><span><b>Çıkan captcha\'yı çöz</b><small>Ekrana gelen doğrulamayı tamamla, ardından işlemine devam et.</small></span></li>'
      +   '</ol>'
      +   '<div id="yt-calc-403-info"><span class="__ytip_i">i</span><span>Sorun devam ederse <b>IP adresini yenileyip</b> tekrar dene.</span></div>'
      +   '<button id="yt-calc-403-ok" type="button">Sayfayı yenile</button>'
      +   '<button id="yt-calc-403-later" type="button">Kapat</button>'
      +   '<div id="yt-calc-403-code">Hata kodu: 403</div>'
      + '</div>';
    (document.body || document.documentElement).appendChild(wall);

    const card = wall.querySelector('#yt-calc-403-card');
    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        wall.style.opacity = '1';
        if (card) { card.style.transform = 'scale(1) translateY(0)'; card.style.opacity = '1'; }
      });
    });

    let closed = false;
    function close() {
      if (closed) return;
      closed = true;
      document.removeEventListener('keydown', onKey, true);
      wall.style.opacity = '0';
      if (card) { card.style.transform = 'scale(.95) translateY(8px)'; card.style.opacity = '0'; }
      setTimeout(function () {
        wall.remove();
        calculate403Warned = false;
      }, 220);
    }
    function onKey(e) {
      if (e.key === 'Escape') { e.stopPropagation(); close(); }
    }
    document.addEventListener('keydown', onKey, true);

    const ok = wall.querySelector('#yt-calc-403-ok');
    const x  = wall.querySelector('#yt-calc-403-x');
    const later = wall.querySelector('#yt-calc-403-later');
    if (ok) {
      ok.onclick = function () {
        ok.disabled = true;
        ok.textContent = 'Yenileniyor…';
        try { location.reload(); } catch (_) { close(); }
      };
      setTimeout(function () { try { ok.focus(); } catch (_) {} }, 50);
    }
    if (x)     x.onclick = close;
    if (later) later.onclick = close;
  }

  function _mockXhrResponse(xhr, status, statusText, data, headers) {
    Object.defineProperty(xhr, 'readyState',    { value: 4, configurable: true });
    Object.defineProperty(xhr, 'status',        { value: status, configurable: true });
    Object.defineProperty(xhr, 'statusText',    { value: statusText, configurable: true });
    Object.defineProperty(xhr, 'response',      { value: data, configurable: true });
    Object.defineProperty(xhr, 'responseText',  { value: data, configurable: true });
    if (headers) {
      xhr.getAllResponseHeaders = function () {
        if (!headers || typeof headers !== 'object') return '';
        return Object.entries(headers).map(([k, v]) => `${k}: ${v}`).join('\r\n');
      };
      xhr.getResponseHeader = function (name) {
        if (!headers || typeof headers !== 'object') return null;
        return headers[name.toLowerCase()] || null;
      };
    }
  }

  function _safeParseJson(raw) {
    if (!raw) return null;
    if (typeof raw === 'object') return raw;
    try { return JSON.parse(raw); } catch (_) { return null; }
  }

  function _buildCheckoutErrorMessage(status, parsedResp) {
    const statusCode = Number(status || 0);
    const apiMessage =
      parsedResp?.message ||
      parsedResp?.error?.message ||
      parsedResp?.data?.message ||
      parsedResp?.data?.more_information?.message ||
      '';

    if (apiMessage) return `Checkout tamamlanamadı (${statusCode}): ${apiMessage}`;
    if (statusCode) return `Checkout isteği başarısız oldu (${statusCode}). Lütfen tekrar dene.`;
    return 'Checkout isteği tamamlanamadı. Lütfen tekrar dene.';
  }

  function _handleCheckoutPopupByProxyResponse(proxyResp) {
    const status = Number(proxyResp?.status || 0);
    const parsedResp = _safeParseJson(proxyResp?.data);
    const exceptionType = parsedResp?.data?.exception_type || parsedResp?.exception_type || '';

    if (parsedResp && parsedResp._kuppo_min_order_error) {
      const diff = parsedResp._kuppo_min_order_diff || 0;
      window.postMessage({
        source: 'MIGROS_KUPON_EXTENSION',
        action: 'showKuppoToast',
        message: `Minimum sepet tutarına ulaşılamadı. Eksik tutar: ${diff} TL`,
        type: 'error',
      }, '*');
      if (window.__ysCheckoutPopup) window.__ysCheckoutPopup.error(`Minimum sepet tutarına ulaşılamadı. Eksik: ${diff} TL`);
      return;
    }

    if (exceptionType === 'ApiVoucherLimitedToNewCustomersByNCIException') {
      if (window.__ysCheckoutPopup) {
        window.__ysCheckoutPopup.error('Hesap patlak, iade yapabilirsiniz.');
      }
      return;
    }

    if (status >= 200 && status < 300) {
      if (window.__ysCheckoutPopup) {
        window.__ysCheckoutPopup.success('Başarılı ödeme sayfasına yönlendiriliyorsunuz...');
      }
      return;
    }

    if (window.__ysCheckoutPopup) {
      window.__ysCheckoutPopup.error(_buildCheckoutErrorMessage(status, parsedResp));
    }
  }

  const originalXHROpen = XMLHttpRequest.prototype.open;
  const originalXHRSend = XMLHttpRequest.prototype.send;
  const originalXHRSetRequestHeader = XMLHttpRequest.prototype.setRequestHeader;

  XMLHttpRequest.prototype.setRequestHeader = function (header, value) {
    if (!this._ysPendingHeaders) this._ysPendingHeaders = Object.create(null);
    replacePendingHeader(this._ysPendingHeaders, header, value);
  };

  function flushPendingXhrHeaders(xhr) {
    var pending = xhr._ysPendingHeaders;
    if (!pending || xhr._ysHeadersFlushed) return;
    xhr._ysHeadersFlushed = true;
    Object.keys(pending).forEach(function (key) {
      try { originalXHRSetRequestHeader.call(xhr, key, pending[key]); } catch (e) {}
    });
  }

  XMLHttpRequest.prototype.open = function (method, url, ...args) {
    this._requestUrl    = url;
    this._requestMethod = method;
    this._ysPendingHeaders = Object.create(null);
    this._ysHeadersFlushed = false;
    if (typeof url === 'string') {
      if (isServiceWorkerFile(url))            this._isServiceWorker    = true;
      if (isPWAManifestFile(url))              this._isPWAManifest      = true;
      if (isProfileIconFile(url))              this._isProfileIcon      = true;
      if (isAnalyticsOrTrackingEndpoint(url))  this._isAnalyticsBlocked = true;
      if (isYsProxyEndpoint(url))              this._isYsProxyEndpoint  = true;
    }
    return originalXHROpen.apply(this, [method, url, ...args]);
  };

  XMLHttpRequest.prototype.send = function (body) {

    if (isCardSaveEndpoint(this._requestUrl, this._requestMethod)) {
      fakeBlockedXhr(this, '{"id":"blocked","type":"CREDIT_CARD","status":"ACTIVE"}');
      return;
    }

    if (isAddressSaveEndpoint(this._requestUrl, this._requestMethod)) {
      fakeBlockedXhr(this, '{"id":"blocked","status":"OK"}');
      return;
    }

    if (checkoutInProgress && !calculateBlockedDuringCheckout && this._requestUrl && this._requestUrl.includes('cart/calculate') && lastCalculateResponse) {
      calculateBlockedDuringCheckout = true;
      const xhr = this;
      setTimeout(() => {
        try {
          _mockXhrResponse(xhr, 200, 'OK', lastCalculateResponse);
          if (typeof xhr.onreadystatechange === 'function') xhr.onreadystatechange();
          if (typeof xhr.onload             === 'function') xhr.onload();
          if (typeof xhr.onloadend          === 'function') xhr.onloadend();
          xhr.dispatchEvent(new Event('readystatechange'));
          xhr.dispatchEvent(new Event('load'));
          xhr.dispatchEvent(new Event('loadend'));
        } catch (e) { console.error('XHR calculate cache error:', e); }
      }, 50);
      return;
    }

    if (this._isYsProxyEndpoint) {
      const originalXhr = this;
      const isCalculateReq = !!(this._requestUrl && this._requestUrl.includes('cart/calculate'));

      if (isCalculateReq && body) {
        try {
          const _d = JSON.parse(body);
          if (_d && _d.vendor && _d.vendor.vertical) window.__ysCurrentVertical = _d.vendor.vertical;
        } catch (e) {}
      }

      if (isCalculateReq && window.__ysVoucher && body) {
        try {
          const d = JSON.parse(body);
          if (!d.voucher || d.voucher === '') {
            d.voucher         = window.__ysVoucher.code;
            d.voucher_context = { construct_id: window.__ysVoucher.construct_id };
            window.__ysVoucher = null;
            body = JSON.stringify(d);
          }
        } catch (e) {}
      }

      if (isCalculateReq && body) {
        try {
          const _vd = JSON.parse(body);
          if (_vd.voucher && _vd.voucher.trim() !== '') {
            const _vc = _vd.voucher.trim().toLowerCase();
            const _mapReady = window.__ysVoucherMap && Object.keys(window.__ysVoucherMap).length > 0;
            if (_mapReady && !window.__ysVoucherMap[_vc]) {
              if (window.location.href.includes('/checkout') && window.__ysCheckoutPopup) {
                window.__ysCheckoutPopup.warn(
                  'Kuponu önce Kuponlarım sayfasından Kupon ekle diyerek eklemeniz gerekmektedir, ardından tekrar bu sayfaya gelip uygula diyerek kullanabilirsiniz.'
                );
              }
              delete _vd.voucher;
              delete _vd.voucher_context;
              body = JSON.stringify(_vd);
            }
          }
        } catch (e) {}
      }

      if (isCalculateReq && !calculateBodyHasVoucher(body)) {
        this.addEventListener('load', function () {
          try {
            if (originalXhr.status >= 200 && originalXhr.status < 300 && originalXhr.responseText) {
              lastCalculateResponse = originalXhr.responseText;
            }
          } catch (e) {}
        });
        flushPendingXhrHeaders(this);
        return originalXHRSend.call(this, body);
      }

      this.abort();

      let finalBody = body;
      if (this._requestUrl.includes('/api/v5/cart/checkout') && body) {
        checkoutInProgress = true;
        calculateBlockedDuringCheckout = false;
        if (window.__ysCheckoutPopup) window.__ysCheckoutPopup.show();
        try {
          const reqBody = JSON.parse(body);
          if (reqBody.platform === 'b2c' || reqBody.platform === 'web') reqBody.platform = 'Android-app-' + YS_DEVICE_INFO_APP_VERSION + '(' + YS_DEVICE_INFO_BUILD_NUMBER + ')';
          reqBody.source = 'android';
          finalBody = JSON.stringify(reqBody);
        } catch (error) {
          console.error('YS Proxy: Error manipulating request body:', error);
          finalBody = body;
        }
      }

      const requestId = Date.now() + Math.random().toString().substring(2, 8);
      window.migrosKupon.xhrCallbacks = window.migrosKupon.xhrCallbacks || {};
      window.migrosKupon.xhrCallbacks[requestId] = (response) => {
        if (response && response.success) {
          if (this._requestUrl && this._requestUrl.includes('cart/calculate') && response.data) {
            lastCalculateResponse = response.data;
            if (Number(response.status) === 403) showCalculateIpResetWarning();
          }
          if (this._requestUrl && this._requestUrl.includes('/api/v5/cart/checkout')) {
            checkoutInProgress = false;
            calculateBlockedDuringCheckout = false;
            _handleCheckoutPopupByProxyResponse(response);
          }
          try {
            _mockXhrResponse(originalXhr, response.status, response.statusText || '', response.data, response.headers || {});
            if (typeof originalXhr.onreadystatechange === 'function') originalXhr.onreadystatechange();
            if (response.status >= 200 && response.status < 300) {
              if (typeof originalXhr.onload === 'function') originalXhr.onload();
              originalXhr.dispatchEvent(new Event('load'));
            } else {
              if (typeof originalXhr.onerror === 'function') originalXhr.onerror();
              originalXhr.dispatchEvent(new Event('error'));
            }
            if (typeof originalXhr.onloadend === 'function') originalXhr.onloadend();
            originalXhr.dispatchEvent(new Event('loadend'));
          } catch (e) { console.error('Error mocking XHR response:', e); }
        } else {
          console.error('YS Proxy XHR hatası:', response ? response.error : 'Bilinmeyen hata');
          if (this._requestUrl && this._requestUrl.includes('/api/v5/cart/checkout')) {
            checkoutInProgress = false; calculateBlockedDuringCheckout = false;
            if (window.__ysCheckoutPopup) window.__ysCheckoutPopup.error();
          }
          const _isCalc      = this._requestUrl && this._requestUrl.includes('cart/calculate');
          const _fallbackData = _isCalc && lastCalculateResponse ? lastCalculateResponse : null;
          try {
            if (_fallbackData) {
              _mockXhrResponse(originalXhr, 200, 'OK', _fallbackData);
              if (typeof originalXhr.onreadystatechange === 'function') originalXhr.onreadystatechange();
              if (typeof originalXhr.onload             === 'function') originalXhr.onload();
              if (typeof originalXhr.onloadend          === 'function') originalXhr.onloadend();
              originalXhr.dispatchEvent(new Event('load'));
              originalXhr.dispatchEvent(new Event('loadend'));
            } else {
              _mockXhrResponse(originalXhr, 0, 'Proxy Error', null);
              if (typeof originalXhr.onerror   === 'function') originalXhr.onerror();
              if (typeof originalXhr.onloadend === 'function') originalXhr.onloadend();
              originalXhr.dispatchEvent(new Event('error'));
              originalXhr.dispatchEvent(new Event('loadend'));
            }
          } catch (e) { console.error('Error mocking XHR error response:', e); }
        }
        delete window.migrosKupon.xhrCallbacks[requestId];
      };

      window.postMessage({
        source: 'MIGROS_KUPON_EXTENSION',
        action: 'ysProxyRequest',
        requestId,
        url:    this._requestUrl,
        method: this._requestMethod,
        body:   finalBody,
        headers: buildPerseusProxyHeaders(this._ysPendingHeaders),
      }, '*');
      return;
    }

    if (this._isServiceWorker === true) {
      this.abort();
      const xhr = this;
      Object.defineProperty(xhr, 'readyState',   { configurable: true, get: () => 4 });
      Object.defineProperty(xhr, 'status',       { configurable: true, get: () => 404 });
      Object.defineProperty(xhr, 'statusText',   { configurable: true, get: () => 'Not Found' });
      Object.defineProperty(xhr, 'responseText', { configurable: true, get: () => '' });
      Object.defineProperty(xhr, 'response',     { configurable: true, get: () => '' });
      setTimeout(() => {
        if (typeof xhr.onerror             === 'function') xhr.onerror();
        if (typeof xhr.onreadystatechange  === 'function') xhr.onreadystatechange();
        if (typeof xhr.onloadend           === 'function') xhr.onloadend();
        xhr.dispatchEvent(new Event('error'));
        xhr.dispatchEvent(new Event('readystatechange'));
        xhr.dispatchEvent(new Event('loadend'));
      }, 50);
      return;
    }

    if (this._isPWAManifest === true) {
      this.abort();
      const xhr = this;
      Object.defineProperty(xhr, 'readyState',   { configurable: true, get: () => 4 });
      Object.defineProperty(xhr, 'status',       { configurable: true, get: () => 404 });
      Object.defineProperty(xhr, 'statusText',   { configurable: true, get: () => 'Not Found' });
      Object.defineProperty(xhr, 'responseText', { configurable: true, get: () => '' });
      Object.defineProperty(xhr, 'response',     { configurable: true, get: () => '' });
      setTimeout(() => {
        if (typeof xhr.onerror             === 'function') xhr.onerror();
        if (typeof xhr.onreadystatechange  === 'function') xhr.onreadystatechange();
        if (typeof xhr.onloadend           === 'function') xhr.onloadend();
        xhr.dispatchEvent(new Event('error'));
        xhr.dispatchEvent(new Event('readystatechange'));
        xhr.dispatchEvent(new Event('loadend'));
      }, 50);
      return;
    }

    if (this._isProfileIcon === true) {
      this.abort();
      const xhr = this;
      Object.defineProperty(xhr, 'readyState',   { configurable: true, get: () => 4 });
      Object.defineProperty(xhr, 'status',       { configurable: true, get: () => 404 });
      Object.defineProperty(xhr, 'statusText',   { configurable: true, get: () => 'Not Found' });
      Object.defineProperty(xhr, 'responseText', { configurable: true, get: () => '' });
      Object.defineProperty(xhr, 'response',     { configurable: true, get: () => '' });
      setTimeout(() => {
        if (typeof xhr.onerror             === 'function') xhr.onerror();
        if (typeof xhr.onreadystatechange  === 'function') xhr.onreadystatechange();
        if (typeof xhr.onloadend           === 'function') xhr.onloadend();
        xhr.dispatchEvent(new Event('error'));
        xhr.dispatchEvent(new Event('readystatechange'));
        xhr.dispatchEvent(new Event('loadend'));
      }, 50);
      return;
    }

    if (isYemekSepetiVouchersEndpoint(this._requestUrl) && this._requestMethod === 'POST') {
      try {
        const ysHeaders = generateYsVoucherListHeaders();
        for (const [key, value] of Object.entries(ysHeaders)) {
          this.setRequestHeader(key, value);
        }
      } catch (error) {
        console.error('XMLHttpRequest: YS headers eklenirken hata:', error);
      }
    }

    if (this._isAnalyticsBlocked === true) {
      this.abort();
      const xhr = this;
      Object.defineProperty(xhr, 'readyState',   { configurable: true, get: () => 4 });
      Object.defineProperty(xhr, 'status',       { configurable: true, get: () => 0 });
      Object.defineProperty(xhr, 'statusText',   { configurable: true, get: () => '' });
      Object.defineProperty(xhr, 'responseText', { configurable: true, get: () => '' });
      Object.defineProperty(xhr, 'response',     { configurable: true, get: () => null });
      setTimeout(() => {
        if (typeof xhr.onerror             === 'function') xhr.onerror();
        if (typeof xhr.onreadystatechange  === 'function') xhr.onreadystatechange();
        if (typeof xhr.onloadend           === 'function') xhr.onloadend();
        xhr.dispatchEvent(new Event('error'));
        xhr.dispatchEvent(new Event('readystatechange'));
        xhr.dispatchEvent(new Event('loadend'));
      }, 0);
      return;
    }

    if (isScreenViewsEndpoint(this._requestUrl)) {
      this.abort();
      const xhr = this;
      Object.defineProperty(xhr, 'readyState',   { configurable: true, get: () => 4 });
      Object.defineProperty(xhr, 'status',       { configurable: true, get: () => 200 });
      Object.defineProperty(xhr, 'statusText',   { configurable: true, get: () => 'OK' });
      Object.defineProperty(xhr, 'responseText', { configurable: true, get: () => '{}' });
      Object.defineProperty(xhr, 'response',     { configurable: true, get: () => '{}' });
      setTimeout(() => {
        if (typeof xhr.onreadystatechange === 'function') xhr.onreadystatechange();
        if (typeof xhr.onload             === 'function') xhr.onload();
        if (typeof xhr.onloadend          === 'function') xhr.onloadend();
        xhr.dispatchEvent(new Event('readystatechange'));
        xhr.dispatchEvent(new Event('load'));
        xhr.dispatchEvent(new Event('loadend'));
      }, 50);
      return;
    }

    if (isPerseusAnalyticsEndpoint(this._requestUrl)) {
      this.abort();
      const xhr = this;
      Object.defineProperty(xhr, 'readyState',   { configurable: true, get: () => 4 });
      Object.defineProperty(xhr, 'status',       { configurable: true, get: () => 200 });
      Object.defineProperty(xhr, 'statusText',   { configurable: true, get: () => 'OK' });
      Object.defineProperty(xhr, 'responseText', { configurable: true, get: () => '{}' });
      Object.defineProperty(xhr, 'response',     { configurable: true, get: () => '{}' });
      setTimeout(() => {
        if (typeof xhr.onreadystatechange === 'function') xhr.onreadystatechange();
        if (typeof xhr.onload             === 'function') xhr.onload();
        if (typeof xhr.onloadend          === 'function') xhr.onloadend();
        xhr.dispatchEvent(new Event('readystatechange'));
        xhr.dispatchEvent(new Event('load'));
        xhr.dispatchEvent(new Event('loadend'));
      }, 50);
      return;
    }

    if (isTokenEndpoint(this._requestUrl)) {
      this.abort();
      const responseData = JSON.stringify({ token: generateUUIDv4() });
      const xhr = this;
      Object.defineProperty(xhr, 'readyState',   { configurable: true, get: () => 4 });
      Object.defineProperty(xhr, 'status',       { configurable: true, get: () => 200 });
      Object.defineProperty(xhr, 'statusText',   { configurable: true, get: () => 'OK' });
      Object.defineProperty(xhr, 'responseText', { configurable: true, get: () => responseData });
      Object.defineProperty(xhr, 'response',     { configurable: true, get: () => responseData });
      setTimeout(() => {
        if (typeof xhr.onreadystatechange === 'function') xhr.onreadystatechange();
        if (typeof xhr.onload             === 'function') xhr.onload();
        if (typeof xhr.onloadend          === 'function') xhr.onloadend();
        xhr.dispatchEvent(new Event('readystatechange'));
        xhr.dispatchEvent(new Event('load'));
        xhr.dispatchEvent(new Event('loadend'));
      }, 50);
      return;
    }

    if (this._requestMethod === 'POST' && isLogoutEndpoint(this._requestUrl)) {
      this.abort();
      const xhr = this;
      Object.defineProperty(xhr, 'readyState',   { configurable: true, get: () => 4 });
      Object.defineProperty(xhr, 'status',       { configurable: true, get: () => 500 });
      Object.defineProperty(xhr, 'statusText',   { configurable: true, get: () => 'Internal Server Error' });
      Object.defineProperty(xhr, 'responseText', { configurable: true, get: () => '' });
      Object.defineProperty(xhr, 'response',     { configurable: true, get: () => '' });
      setTimeout(() => {
        if (typeof xhr.onreadystatechange === 'function') xhr.onreadystatechange();
        if (typeof xhr.onload             === 'function') xhr.onload();
        if (typeof xhr.onloadend          === 'function') xhr.onloadend();
        xhr.dispatchEvent(new Event('readystatechange'));
        xhr.dispatchEvent(new Event('load'));
        xhr.dispatchEvent(new Event('loadend'));
      }, 50);
      return;
    }

    if (this._requestUrl && this._requestUrl.includes('tr.fd-api.com/graphql')) {
      this._ysGraphqlBody = (typeof body === 'string') ? body : (body ? String(body) : '');
      if (isGetIncentivesCartWalletBody(this._ysGraphqlBody)) markWalletAndroidHeaders(this);
      const _xhr = this;
      _xhr.addEventListener('load', function () {
        try {
          const _raw = _xhr.responseText;
          if (typeof _raw !== 'string' ||
              (_raw.indexOf('"incentivesCartWallet"') === -1 && _raw.indexOf('"vendorListingPage"') === -1)) return;
          const json = JSON.parse(_raw);
          if (json && json.data && json.data.incentivesCartWallet && Array.isArray(json.data.incentivesCartWallet.incentives)) {
            let vertical = '';
            try {
              const reqBody = JSON.parse(_xhr._ysGraphqlBody);
              vertical = (reqBody && reqBody.variables && reqBody.variables.input && reqBody.variables.input.verticalType) || '';
            } catch (e) {}
            if (!vertical) vertical = window.__ysCurrentVertical || '';
            const RESTAURANT_VERTICALS = ['restaurants', 'caterers', 'home_based_kitchen', 'street_food', 'mahallenin_favorileri', 'super_isletmeler'];
            const DARKSTORE_VERTICALS  = ['darkstores', 'supermarket', 'groceries', 'mini_market', 'convenience', 'hypermarket', 'discounter', 'carrefoursa'];
            const isRestaurant  = RESTAURANT_VERTICALS.indexOf(vertical) !== -1;
            const isDarkstore   = DARKSTORE_VERTICALS.indexOf(vertical)  !== -1;
            const APPLICABLE    = isRestaurant ? ['kazan', 'merhaba'] : isDarkstore ? ['marketler'] : [];
            const voucherMap = window.__ysVoucherMap || {};
            json.data.incentivesCartWallet.incentives.forEach(function (inc) {
              const code = inc && inc.voucherMetaData && inc.voucherMetaData.code;
              if (code) {
                voucherMap[code.toLowerCase()] = {
                  discount: inc.value || 0,
                  minimumOrderValue: inc.minimumOrderValue || 0,
                  constructId: (inc.voucherMetaData && inc.voucherMetaData.constructID) || '',
                };
              }
            });
            window.__ysVoucherMap = voucherMap;
            let modified = hideYsCartWalletVouchers(json.data.incentivesCartWallet);
            json.data.incentivesCartWallet.incentives = json.data.incentivesCartWallet.incentives.map(function (inc) {
              const code = inc && inc.voucherMetaData && inc.voucherMetaData.code;
              if (code && APPLICABLE.indexOf(code) !== -1 && inc.voucherMetaData.status === 'NOT_APPLICABLE') {
                inc = JSON.parse(JSON.stringify(inc));
                inc.voucherMetaData.status = 'APPLICABLE';
                if (inc.voucherMetaData.quantity === 0) inc.voucherMetaData.quantity = 1;
                inc.voucherMetaData.platforms = null;
                modified = true;
              }
              return inc;
            });
            if (modified) {
              const modifiedText = JSON.stringify(json);
              Object.defineProperty(_xhr, 'responseText', { get: () => modifiedText, configurable: true });
              Object.defineProperty(_xhr, 'response',     { get: () => modifiedText, configurable: true });
            }
          }
          if (json && json.data && json.data.vendorListingPage) {
            try {
              const comps = json.data.vendorListingPage.components;
              if (Array.isArray(comps)) {
                const feeMap = {};
                comps.forEach(function (comp) {
                  if (!Array.isArray(comp.entities)) return;
                  comp.entities.forEach(function (entity) {
                    if (entity.__typename !== 'VendorData') return;
                    const code = (entity.code || '').toLowerCase();
                    const dp   = entity.dynamicPricing;
                    const fee  = dp && dp.deliveryFee != null ? dp.deliveryFee.total : null;
                    if (code && fee != null) feeMap[code] = parseFloat(fee) || 0;
                  });
                });
                if (Object.keys(feeMap).length > 0) {
                  window.__ysVendorDeliveryFees = Object.assign(window.__ysVendorDeliveryFees || {}, feeMap);
                  try {
                    const existing = JSON.parse(localStorage.getItem('ysVendorDeliveryFeeMap') || '{}');
                    localStorage.setItem('ysVendorDeliveryFeeMap', JSON.stringify(Object.assign(existing, feeMap)));
                  } catch (le) {}
                }
              }
            } catch (e) {}
          }
        } catch (e) {}
      }, true);
    }

    flushPendingXhrHeaders(this);
    return originalXHRSend.call(this, body);
  };

  const originalFetch = window.fetch;

  window.fetch = async function (resource, init) {
    const urlString = resource instanceof Request ? resource.url : String(resource);
    const requestMethod = (init && init.method) || (resource instanceof Request ? resource.method : 'GET');

    if (isCardSaveEndpoint(urlString, requestMethod)) {
      return new Response('{"id":"blocked","type":"CREDIT_CARD","status":"ACTIVE"}', {
        status: 200,
        statusText: 'OK',
        headers: { 'Content-Type': 'application/json' }
      });
    }

    if (isAddressSaveEndpoint(urlString, requestMethod)) {
      return new Response('{"id":"blocked","status":"OK"}', {
        status: 200,
        statusText: 'OK',
        headers: { 'Content-Type': 'application/json' }
      });
    }

    if (urlString.includes('tr.fd-api.com/graphql') && init && init.method === 'POST' && init.body) {
      const _bodyStr = typeof init.body === 'string' ? init.body : String(init.body);
      let _opName = '';
      try { _opName = (JSON.parse(_bodyStr).operationName || '').toLowerCase(); } catch (e) {}
      const _needsProxy = /purchase|checkout|payment/i.test(_opName) && !/incentive|voucher|wallet/i.test(_opName);

      if (_needsProxy) {
        try {
          const headersToRemove = ['sec-ch-ua', 'sec-ch-ua-mobile', 'sec-ch-ua-platform', 'sec-fetch-dest', 'sec-fetch-mode', 'sec-fetch-site'];
          const androidHeaders = {
            'user-agent': 'Android-app-' + YS_DEVICE_INFO_APP_VERSION + '(' + YS_DEVICE_INFO_BUILD_NUMBER + ')',
            'x-fp-api-key': 'android',
            'platform': 'android',
            'apollographql-client-name': 'android',
          };
          let modifiedHeaders = {};
          if (init.headers) {
            if (init.headers instanceof Headers) {
              init.headers.forEach((v, k) => { modifiedHeaders[k] = v; });
            } else {
              modifiedHeaders = Object.assign({}, init.headers);
            }
          }
          headersToRemove.forEach(h => { delete modifiedHeaders[h]; delete modifiedHeaders[h.toLowerCase()]; });
          delete modifiedHeaders['authorization'];
          delete modifiedHeaders['Authorization'];
          Object.assign(modifiedHeaders, androidHeaders);

          if (!window.migrosKupon) {
            await new Promise(r => {
              let waited = 0;
              const check = () => { if (window.migrosKupon || waited >= 500) { r(); return; } waited += 30; setTimeout(check, 30); };
              check();
            });
          }

          const proxyResponse = await sendProxyRequest({ action: 'ysProxyRequest', url: urlString, method: 'POST', headers: modifiedHeaders, body: _bodyStr });

          if (_opName === 'getincentivescartwallet') {
            try {
              const data = JSON.parse(proxyResponse.data);
              const incentives = data && data.data && data.data.incentivesCartWallet && data.data.incentivesCartWallet.incentives;
              if (Array.isArray(incentives)) {
                const voucherMap = {};
                incentives.forEach(inc => {
                  const code = inc.voucherMetaData && inc.voucherMetaData.code ? inc.voucherMetaData.code.toLowerCase() : null;
                  if (code) voucherMap[code] = { discount: inc.value || 0, minimumOrderValue: inc.minimumOrderValue || 0, constructId: (inc.voucherMetaData && inc.voucherMetaData.constructID) || '' };
                });
                window.__ysVoucherMap = voucherMap;
                window.postMessage({ source: 'MIGROS_KUPON_EXTENSION', action: 'ysVoucherMapUpdate', voucherMap }, '*');
              }
            } catch (e) {}
          }

          return new Response(proxyResponse.data, {
            status: proxyResponse.status, statusText: proxyResponse.statusText || 'OK',
            headers: proxyResponse.headers || { 'content-type': 'application/json' },
          });
        } catch (e) {
          console.error('GraphQL proxy error, falling back:', e);
          return originalFetch(resource, init);
        }
      }
    }

    if (checkoutInProgress && !calculateBlockedDuringCheckout && urlString.includes('cart/calculate') && lastCalculateResponse) {
      calculateBlockedDuringCheckout = true;
      return new Response(lastCalculateResponse, { status: 200, statusText: 'OK', headers: { 'Content-Type': 'application/json' } });
    }

    if (isYsProxyEndpoint(urlString)) {
      try {
        let finalBody = init?.body || null;
        if (urlString.includes('/api/v5/cart/checkout') && init?.body) {
          checkoutInProgress = true;
          calculateBlockedDuringCheckout = false;
          if (window.__ysCheckoutPopup) window.__ysCheckoutPopup.show();
          try {
            const reqBody = JSON.parse(typeof init.body === 'string' ? init.body : String(init.body));
            if (reqBody.platform === 'b2c' || reqBody.platform === 'web') reqBody.platform = 'Android-app-' + YS_DEVICE_INFO_APP_VERSION + '(' + YS_DEVICE_INFO_BUILD_NUMBER + ')';
            reqBody.source = 'android';
            finalBody = JSON.stringify(reqBody);
          } catch (error) {
            console.error('YS Proxy (Fetch): Error manipulating request body:', error);
            finalBody = init?.body || null;
          }
        }
        if (urlString.includes('cart/calculate') && finalBody) {
          try {
            const _d = JSON.parse(typeof finalBody === 'string' ? finalBody : String(finalBody));
            if (_d && _d.vendor && _d.vendor.vertical) window.__ysCurrentVertical = _d.vendor.vertical;
            if (window.__ysVoucher && (!_d.voucher || _d.voucher === '')) {
              _d.voucher = window.__ysVoucher.code;
              _d.voucher_context = { construct_id: window.__ysVoucher.construct_id };
              window.__ysVoucher = null;
              finalBody = JSON.stringify(_d);
            }
            if (_d && _d.voucher && _d.voucher.trim() !== '') {
              const _vc = _d.voucher.trim().toLowerCase();
              const _mapReady = window.__ysVoucherMap && Object.keys(window.__ysVoucherMap).length > 0;
              if (_mapReady && !window.__ysVoucherMap[_vc]) {
                if (window.location.href.includes('/checkout') && window.__ysCheckoutPopup) {
                  window.__ysCheckoutPopup.warn(
                    'Kuponu önce Kuponlarım sayfasından Kupon ekle diyerek eklemeniz gerekmektedir, ardından tekrar bu sayfaya gelip uygula diyerek kullanabilirsiniz.'
                  );
                }
                delete _d.voucher;
                delete _d.voucher_context;
                finalBody = JSON.stringify(_d);
              }
            }
          } catch (e) {}
        }

        if (urlString.includes('cart/calculate') && !calculateBodyHasVoucher(finalBody)) {
          const passthroughInit = (finalBody != null && init && finalBody !== init.body)
            ? Object.assign({}, init, { body: typeof finalBody === 'string' ? finalBody : String(finalBody) })
            : init;
          const passthrough = originalFetch.call(this, resource, passthroughInit);
          passthrough.then(function (resp) {
            if (!resp || !resp.ok) return;
            resp.clone().text().then(function (text) {
              if (text) lastCalculateResponse = text;
            }).catch(function () {});
          }).catch(function () {});
          return passthrough;
        }

        const _pageHeaders = new Headers(resource instanceof Request ? resource.headers : undefined);
        if (init && init.headers) new Headers(init.headers).forEach((v, k) => _pageHeaders.set(k, v));
        const proxyResponse = await sendProxyRequest({ action: 'ysProxyRequest', url: urlString, method: init?.method || 'GET', headers: buildPerseusProxyHeaders(_pageHeaders), body: finalBody });

        if (urlString.includes('cart/calculate') && proxyResponse.data) {
          lastCalculateResponse = proxyResponse.data;
          if (Number(proxyResponse.status) === 403) showCalculateIpResetWarning();
        }

        if (urlString.includes('/api/v5/cart/checkout')) {
          checkoutInProgress = false;
          calculateBlockedDuringCheckout = false;
          _handleCheckoutPopupByProxyResponse(proxyResponse);
        }

        return new Response(proxyResponse.data, { status: proxyResponse.status, statusText: proxyResponse.statusText, headers: proxyResponse.headers });
      } catch (error) {
        if (urlString.includes('/api/v5/cart/checkout')) {
          checkoutInProgress = false; calculateBlockedDuringCheckout = false;
          if (window.__ysCheckoutPopup) window.__ysCheckoutPopup.error();
        }
        console.error('Fetch proxy error for YS endpoint:', error);
        if (urlString.includes('cart/calculate') && lastCalculateResponse) {
          return new Response(lastCalculateResponse, { status: 200, statusText: 'OK', headers: { 'Content-Type': 'application/json' } });
        }
        return new Response(null, { status: 503, statusText: 'Proxy Service Unavailable' });
      }
    }

    if (init && init.method === 'POST' && isYemekSepetiVouchersEndpoint(urlString)) {
      try {
        const ysHeaders   = generateYsVoucherListHeaders();
        return originalFetch.call(this, resource, { ...init, headers: { ...init.headers, ...ysHeaders } });
      } catch (error) {
        console.error('Fetch: YS headers eklenirken hata:', error);
      }
    }

    if (isServiceWorkerFile(urlString)) {
      return new Response('', { status: 404, statusText: 'Not Found', headers: { 'Content-Type': 'text/plain' } });
    }

    if (isPWAManifestFile(urlString)) {
      return new Response('', { status: 404, statusText: 'Not Found', headers: { 'Content-Type': 'application/json' } });
    }

    if (isProfileIconFile(urlString)) {
      return new Response('', { status: 404, statusText: 'Not Found', headers: { 'Content-Type': 'image/webp' } });
    }

    if (isScreenViewsEndpoint(urlString)) {
      return new Response('{}', { status: 200, statusText: 'OK', headers: { 'Content-Type': 'application/json' } });
    }

    if (isPerseusAnalyticsEndpoint(urlString)) {
      return new Response('{}', { status: 200, statusText: 'OK', headers: { 'Content-Type': 'application/json' } });
    }

    if (isTokenEndpoint(urlString)) {
      return new Response(JSON.stringify({ token: generateUUIDv4() }), { status: 200, statusText: 'OK', headers: { 'Content-Type': 'application/json' } });
    }

    if (init && init.method === 'POST' && isLogoutEndpoint(urlString)) {
      return new Response('', { status: 500, statusText: 'Internal Server Error' });
    }

    if (isAnalyticsOrTrackingEndpoint(urlString)) {
      return Promise.reject(new TypeError('Failed to fetch'));
    }

    if (urlString.includes('tr.fd-api.com/api/v5/vendors/') && (!init || !init.method || init.method === 'GET')) {
      const _vendorResp = originalFetch.call(this, resource, init);
      _vendorResp.then(function (resp) {
        resp.clone().json().then(function (data) {
          try {
            const vData = data && data.data ? data.data : data;
            const code  = (vData.code || '').toLowerCase();
            const fee   = vData.minimum_delivery_fee;
            if (code && fee != null) {
              window.__ysVendorDeliveryFees = window.__ysVendorDeliveryFees || {};
              window.__ysVendorDeliveryFees[code] = parseFloat(fee) || 0;
              window.postMessage({ source: 'MIGROS_KUPON_EXTENSION', action: 'ysVendorDeliveryFeeUpdate', vendorCode: code, deliveryFee: parseFloat(fee) || 0 }, '*');
              try {
                const existing = JSON.parse(localStorage.getItem('ysVendorDeliveryFeeMap') || '{}');
                existing[code] = parseFloat(fee) || 0;
                localStorage.setItem('ysVendorDeliveryFeeMap', JSON.stringify(existing));
              } catch (le) {}
            }
          } catch (e) {}
        }).catch(function () {});
      }).catch(function () {});
      return _vendorResp;
    }

    if (urlString.includes('tr.fd-api.com/graphql')) {
      let _fbodyStr = '', _fopName = '';
      try {
        if (init && typeof init.body === 'string') _fbodyStr = init.body;
        else if (resource instanceof Request) _fbodyStr = await resource.clone().text();
        _fopName = (JSON.parse(_fbodyStr).operationName || '').toLowerCase();
      } catch (e) {}

      if (_fopName === 'getincentivescartwallet') {
        init = withYsWalletAndroidHeaders(resource, init);
      }

      if (_fopName.includes('vendorlistingpage')) {
        const _vlResp = originalFetch.call(this, resource, init);
        _vlResp.then(function (resp) {
          resp.clone().json().then(function (json) {
            try {
              const components = json && json.data && json.data.vendorListingPage && json.data.vendorListingPage.components;
              if (!Array.isArray(components)) return;
              const feeMap = {};
              components.forEach(function (comp) {
                if (!Array.isArray(comp.entities)) return;
                comp.entities.forEach(function (entity) {
                  if (entity.__typename !== 'VendorData') return;
                  const code = (entity.code || '').toLowerCase();
                  const dp   = entity.dynamicPricing;
                  const fee  = dp && dp.deliveryFee != null ? dp.deliveryFee.total : null;
                  if (code && fee != null) feeMap[code] = parseFloat(fee) || 0;
                });
              });
              if (Object.keys(feeMap).length > 0) {
                window.__ysVendorDeliveryFees = Object.assign(window.__ysVendorDeliveryFees || {}, feeMap);
                try {
                  const existing = JSON.parse(localStorage.getItem('ysVendorDeliveryFeeMap') || '{}');
                  localStorage.setItem('ysVendorDeliveryFeeMap', JSON.stringify(Object.assign(existing, feeMap)));
                } catch (le) {}
              }
            } catch (e) {}
          }).catch(function () {});
        }).catch(function () {});
        return _vlResp;
      }

      if (!_fopName.includes('incentive')) {
        return originalFetch.call(this, resource, init);
      }
      try {
        const response = await originalFetch.call(this, resource, init);
        const text = await response.text();
        try {
          const json = JSON.parse(text);
          if (json && json.data && json.data.incentivesCartWallet && Array.isArray(json.data.incentivesCartWallet.incentives)) {
            let vertical = '';
            try {
              const reqBody = JSON.parse(_fbodyStr);
              vertical = (reqBody && reqBody.variables && reqBody.variables.input && reqBody.variables.input.verticalType) || '';
            } catch (e) {}
            if (!vertical) vertical = window.__ysCurrentVertical || '';
            const RESTAURANT_VERTICALS = ['restaurants', 'caterers', 'home_based_kitchen', 'street_food', 'mahallenin_favorileri', 'super_isletmeler'];
            const DARKSTORE_VERTICALS  = ['darkstores', 'supermarket', 'groceries', 'mini_market', 'convenience', 'hypermarket', 'discounter', 'carrefoursa'];
            const isRestaurant = RESTAURANT_VERTICALS.indexOf(vertical) !== -1;
            const isDarkstore  = DARKSTORE_VERTICALS.indexOf(vertical)  !== -1;
            const APPLICABLE   = isRestaurant ? ['kazan', 'merhaba'] : isDarkstore ? ['marketler'] : [];
            const voucherMap = window.__ysVoucherMap || {};
            json.data.incentivesCartWallet.incentives.forEach(function (inc) {
              const code = inc && inc.voucherMetaData && inc.voucherMetaData.code;
              if (code) {
                voucherMap[code.toLowerCase()] = {
                  discount: inc.value || 0,
                  minimumOrderValue: inc.minimumOrderValue || 0,
                  constructId: (inc.voucherMetaData && inc.voucherMetaData.constructID) || '',
                };
              }
            });
            window.__ysVoucherMap = voucherMap;
            let modified = hideYsCartWalletVouchers(json.data.incentivesCartWallet);
            {
              json.data.incentivesCartWallet.incentives = json.data.incentivesCartWallet.incentives.map(function (inc) {
                const code = inc && inc.voucherMetaData && inc.voucherMetaData.code;
                if (code && APPLICABLE.indexOf(code) !== -1 && inc.voucherMetaData.status === 'NOT_APPLICABLE') {
                  inc = JSON.parse(JSON.stringify(inc));
                  inc.voucherMetaData.status = 'APPLICABLE';
                  if (inc.voucherMetaData.quantity === 0) inc.voucherMetaData.quantity = 1;
                  inc.voucherMetaData.platforms = null;
                  modified = true;
                }
                return inc;
              });
              if (modified) {
                return new Response(JSON.stringify(json), { status: response.status, statusText: response.statusText, headers: response.headers });
              }
            }
          }
        } catch (e) {}
        return new Response(text, { status: response.status, statusText: response.statusText, headers: response.headers });
      } catch (e) {
        console.error('graphql response interception error:', e);
      }
    }

    return originalFetch.call(this, resource, init);
  };

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.getRegistrations().then(registrations => {
      registrations.forEach(r => { r.unregister(); });
    }).catch(() => {});
  }

  (function () {
    if (window.__stockManagerInit) return;
    if (window.location.pathname.indexOf('/darkstore') === -1) return;
    window.__stockManagerInit = true;

    var style = document.createElement('style');
    style.textContent = [
      '.ys2-stock-badge { position:absolute; top:6px; left:6px; background:rgba(0,0,0,0.75); color:#fff; font-size:11px; font-weight:600; padding:2px 7px; border-radius:6px; z-index:10; pointer-events:none; line-height:1.4; }',
      '.ys2-stock-badge.ys2-stock-low { background:rgba(211,47,47,0.85); }',
      '#boosted-tag { display:none !important; }',
    ].join('\n');
    document.head.appendChild(style);

    function getFiberKey(el) {
      var keys = Object.keys(el);
      for (var i = 0; i < keys.length; i++) {
        if (keys[i].indexOf('__reactFiber$') === 0) return keys[i];
      }
      return null;
    }
    function findStockData(fiber, depth, seen) {
      if (!fiber || depth > 15) return null;
      seen = seen || new Map();
      var prev = seen.get(fiber);
      if (prev !== undefined && prev <= depth) return null;
      seen.set(fiber, depth);
      var p = fiber.memoizedProps || fiber.pendingProps || {};
      if (p.stockAmount !== undefined) return p;
      if (p.product && p.product.stockAmount !== undefined) return p.product;
      if (p.item && p.item.stockAmount !== undefined) return p.item;
      return findStockData(fiber.return, depth + 1, seen) || findStockData(fiber.child, depth + 1, seen);
    }
    var _cardMisses = new WeakMap();
    function processCard(card) {
      if (card.querySelector('.ys2-stock-badge')) return;
      var misses = _cardMisses.get(card) || 0;
      if (misses >= 5) return;
      _cardMisses.set(card, misses + 1);
      var fiberKey = getFiberKey(card);
      if (!fiberKey) return;
      var fiber = card[fiberKey];
      if (!fiber) return;
      var data = findStockData(fiber, 0);
      if (!data || data.stockAmount === undefined) return;
      var stockAmount = data.stockAmount;
      if (window.getComputedStyle(card).position === 'static') card.style.position = 'relative';
      var badge = document.createElement('span');
      badge.className  = 'ys2-stock-badge' + (stockAmount <= 10 ? ' ys2-stock-low' : '');
      badge.textContent = 'Stok: ' + stockAmount;
      card.insertBefore(badge, card.firstChild);
      _cardMisses.delete(card);
    }
    function scanAll() {
      if (location.pathname.indexOf('/darkstore') === -1) return;
      var cards = document.querySelectorAll('[data-id^="product-"]');
      for (var i = 0; i < cards.length; i++) processCard(cards[i]);
    }
    scanAll();

    var scanTimeout = null;
    var _lastStockUrl = location.href;
    var observer = new MutationObserver(function () {
      var url = location.href;
      if (url !== _lastStockUrl) {
        _lastStockUrl = url;
        if (url.indexOf('/darkstore') !== -1) {
          window.__stockManagerInit = false;
          setTimeout(function () {
            if (window.__stockManagerInit) return;
            window.__stockManagerInit = true;
            scanAll();
          }, 800);
        }
      }
      if (scanTimeout) return;
      scanTimeout = setTimeout(function () { scanTimeout = null; scanAll(); }, 150);
    });
    if (document.body) {
      observer.observe(document.body, { childList: true, subtree: true });
    } else {
      document.addEventListener('DOMContentLoaded', function () {
        observer.observe(document.body, { childList: true, subtree: true });
      });
    }
  })();

  (function () {
    let _overlay = null;

    const _CSS = `
      @keyframes __ysp_spin {
        to { transform: rotate(360deg); }
      }
      @keyframes __ysp_pop {
        0%   { transform: scale(0.7); opacity: 0; }
        100% { transform: scale(1);   opacity: 1; }
      }
      @keyframes __ysp_shake {
        0%,100% { transform: translateX(0); }
        20%     { transform: translateX(-6px); }
        40%     { transform: translateX(6px); }
        60%     { transform: translateX(-3px); }
        80%     { transform: translateX(3px); }
      }
      @keyframes __ysp_dot {
        0%,80%,100% { transform: translateY(0);   opacity: 0.3; }
        40%          { transform: translateY(-5px); opacity: 1; }
      }
      #__ysp_overlay {
        position: fixed; inset: 0;
        background: rgba(0, 0, 0, 0.5);
        z-index: 2147483647;
        display: flex; align-items: center; justify-content: center;
        opacity: 0; transition: opacity 0.2s ease;
        font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;
      }
      #__ysp_card {
        background: #1c1c1e;
        border: 1px solid rgba(255, 255, 255, 0.08);
        border-radius: 16px;
        padding: 28px 24px 22px;
        width: 296px; max-width: 90vw;
        text-align: center;
        box-shadow: 0 8px 32px rgba(0, 0, 0, 0.5);
        transform: scale(0.95) translateY(8px);
        opacity: 0;
        transition: transform 0.22s ease, opacity 0.2s ease, border-color 0.3s ease;
      }
      #__ysp_svg_wrap {
        height: 80px; display: flex; align-items: center; justify-content: center;
        margin-bottom: 16px;
      }
      #__ysp_title {
        font-size: 17px; font-weight: 600; color: #f2f2f2;
        margin-bottom: 6px; letter-spacing: -0.1px; line-height: 1.3;
        transition: color 0.3s ease;
      }
      #__ysp_sub {
        font-size: 13px; color: #a0a0a8; line-height: 1.55;
        transition: color 0.3s ease;
      }
      #__ysp_dots {
        display: flex; gap: 8px; justify-content: center;
        align-items: center; margin-top: 16px;
      }
      #__ysp_dots span {
        width: 5px; height: 5px; border-radius: 50%;
        background: #FF6B2B; display: inline-block;
        animation: __ysp_dot 1.4s ease-in-out infinite;
      }
      #__ysp_close_btn {
        display: block; margin: 18px auto 0;
        padding: 10px 32px;
        border: none; border-radius: 10px;
        font-size: 14px; font-weight: 600;
        cursor: pointer;
        background: #EF4444;
        color: #fff;
        transition: opacity 0.15s ease;
      }
      #__ysp_close_btn:hover { opacity: 0.82; }
    `;

    function _svgLoading() {
      return `<svg viewBox="0 0 64 64" width="60" height="60" xmlns="http://www.w3.org/2000/svg">
        <circle cx="32" cy="32" r="22" fill="none" stroke="rgba(255,255,255,0.07)" stroke-width="4"/>
        <circle cx="32" cy="32" r="22" fill="none" stroke="#FF6B2B" stroke-width="4"
          stroke-linecap="round" stroke-dasharray="40 98"
          style="transform-origin:32px 32px; animation:__ysp_spin 0.85s linear infinite"/>
      </svg>`;
    }

    function _svgSuccess() {
      return `<svg viewBox="0 0 64 64" width="64" height="64" xmlns="http://www.w3.org/2000/svg">
        <circle cx="32" cy="32" r="24" fill="rgba(34,197,94,0.1)" stroke="#22C55E" stroke-width="2"
          style="animation:__ysp_pop 0.3s ease-out both"/>
        <path d="M20 32 L28 42 L44 22" stroke="#22C55E" stroke-width="3" fill="none"
          stroke-linecap="round" stroke-linejoin="round"
          style="animation:__ysp_pop 0.3s ease-out 0.1s both"/>
      </svg>`;
    }

    function _svgError() {
      return `<svg viewBox="0 0 64 64" width="64" height="64" xmlns="http://www.w3.org/2000/svg"
          style="animation:__ysp_shake 0.5s ease-in-out">
        <circle cx="32" cy="32" r="24" fill="rgba(239,68,68,0.1)" stroke="#EF4444" stroke-width="2"
          style="animation:__ysp_pop 0.3s ease-out both"/>
        <path d="M22 22 L42 42" stroke="#EF4444" stroke-width="3" stroke-linecap="round"
          style="animation:__ysp_pop 0.3s ease-out 0.05s both"/>
        <path d="M42 22 L22 42" stroke="#EF4444" stroke-width="3" stroke-linecap="round"
          style="animation:__ysp_pop 0.3s ease-out 0.05s both"/>
      </svg>`;
    }

    function _svgWarn() {
      return `<svg viewBox="0 0 64 64" width="64" height="64" xmlns="http://www.w3.org/2000/svg"
          style="animation:__ysp_pop 0.3s ease-out both">
        <circle cx="32" cy="32" r="24" fill="rgba(251,191,36,0.1)" stroke="#FBBF24" stroke-width="2"
          style="animation:__ysp_pop 0.3s ease-out both"/>
        <text x="32" y="40" text-anchor="middle" fill="#FBBF24" font-size="28" font-weight="bold"
          font-family="sans-serif" style="animation:__ysp_pop 0.3s ease-out 0.1s both">!</text>
      </svg>`;
    }

    function _init() {
      if (_overlay) return;

      const style = document.createElement('style');
      style.textContent = _CSS;
      document.head.appendChild(style);

      const overlay = document.createElement('div');
      overlay.id = '__ysp_overlay';
      overlay.innerHTML = `
        <div id="__ysp_card">
          <div id="__ysp_svg_wrap"></div>
          <div id="__ysp_title">İşlemler devam ediyor</div>
          <div id="__ysp_sub">Lütfen bekleyin.</div>
          <div id="__ysp_dots">
            <span style="animation-delay:0s"></span>
            <span style="animation-delay:0.2s"></span>
            <span style="animation-delay:0.4s"></span>
          </div>
        </div>
      `;
      document.body.appendChild(overlay);
      _overlay = overlay;

      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          overlay.style.opacity = '1';
          const card = document.getElementById('__ysp_card');
          if (card) { card.style.transform = 'scale(1) translateY(0)'; card.style.opacity = '1'; }
        });
      });

      const svgWrap = document.getElementById('__ysp_svg_wrap');
      if (svgWrap) svgWrap.innerHTML = _svgLoading();
    }

    function _dismiss() {
      if (!_overlay) return;
      _overlay.style.opacity = '0';
      const card = document.getElementById('__ysp_card');
      if (card) { card.style.transform = 'scale(0.9) translateY(10px)'; card.style.opacity = '0'; }
      setTimeout(() => { if (_overlay) { _overlay.remove(); _overlay = null; } }, 380);
    }

    function show() { _init(); }

    function success(message) {
      if (!_overlay) return;
      const svgWrap = document.getElementById('__ysp_svg_wrap');
      const title   = document.getElementById('__ysp_title');
      const sub     = document.getElementById('__ysp_sub');
      const dots    = document.getElementById('__ysp_dots');
      const card    = document.getElementById('__ysp_card');
      if (svgWrap) svgWrap.innerHTML = _svgSuccess();
      if (title)   { title.textContent = 'Ödeme başarıyla tamamlandı'; title.style.color = '#4ADE80'; }
      if (sub)     { sub.textContent = message || 'Başarılı ödeme sayfasına yönlendiriliyorsunuz...'; sub.style.color = '#86efac'; }
      if (dots)    dots.style.display = 'none';
      if (card)    card.style.borderColor = 'rgba(34,197,94,0.3)';
      setTimeout(_dismiss, 4500);
    }

    function error(message) {
      if (!_overlay) return;
      const svgWrap = document.getElementById('__ysp_svg_wrap');
      const title   = document.getElementById('__ysp_title');
      const sub     = document.getElementById('__ysp_sub');
      const dots    = document.getElementById('__ysp_dots');
      const card    = document.getElementById('__ysp_card');
      if (svgWrap) svgWrap.innerHTML = _svgError();
      if (title)   { title.textContent = 'Bir sorun oluştu'; title.style.color = '#F87171'; }
      if (sub)     { sub.textContent = message || 'İşlem tamamlanamadı, tekrar dene.'; sub.style.color = '#fca5a5'; }
      if (dots)    dots.style.display = 'none';
      if (card)    {
        card.style.borderColor = 'rgba(239,68,68,0.3)';
        if (!document.getElementById('__ysp_close_btn')) {
          const btn = document.createElement('button');
          btn.id = '__ysp_close_btn';
          btn.textContent = 'Tamam';
          btn.onclick = _dismiss;
          card.appendChild(btn);
        }
      }
    }

    function warn(message) {
      if (_overlay) { _overlay.remove(); _overlay = null; }
      _init();
      const svgWrap = document.getElementById('__ysp_svg_wrap');
      const title   = document.getElementById('__ysp_title');
      const sub     = document.getElementById('__ysp_sub');
      const dots    = document.getElementById('__ysp_dots');
      const card    = document.getElementById('__ysp_card');
      if (svgWrap) svgWrap.innerHTML = _svgWarn();
      if (title) {
        title.textContent = 'Kupon listede bulunamadı';
        title.style.cssText += '; color:#FBBF24; font-size:19px; line-height:1.35;';
      }
      if (sub) {
        sub.textContent = message || 'Kuponu önce Kuponlarım sayfasından ekleyin.';
        sub.style.cssText += '; color:#fde68a; font-size:15px; line-height:1.65; margin-top:6px;';
      }
      if (dots) dots.style.display = 'none';
      if (card) {
        card.style.borderColor = 'rgba(251,191,36,0.3)';
        card.style.width = '320px';
        card.style.padding = '30px 26px 24px';
        if (!document.getElementById('__ysp_close_btn')) {
          const btn = document.createElement('button');
          btn.id = '__ysp_close_btn';
          btn.textContent = 'Tamam';
          btn.onclick = _dismiss;
          card.appendChild(btn);
        }
      }
      setTimeout(_dismiss, 9000);
    }

    window.__ysCheckoutPopup = { show, success, error, warn };
  })();

  window.__ysInterceptorReady = true;

})();
