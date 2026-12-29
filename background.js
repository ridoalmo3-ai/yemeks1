importScripts('./browser-polyfill.js');
importScripts('./api-compatibility.js');
importScripts('./crypto-js.min.js');
importScripts('./generate-rsig.js');
importScripts('./src/core/loginRedirect.js');

chrome.action.onClicked.addListener(function () {
  chrome.tabs.create({ url: 'fullscreen.html' });
});

function loadAddressesFromApiOnInstall() {
  chrome.cookies.get({ url: 'https://bikupon.co', name: 'uid' }, (cookie) => {
    const uid = cookie ? cookie.value : null;
    if (!uid) return;

    fetch(`https://bikupon.co/api/addresses?uid=${encodeURIComponent(uid)}`, {
      method: 'GET',
      headers: { 'Content-Type': 'application/json' }
    })
      .then(res => res.json())
      .then(data => {
        let apiAddresses = null;
        if (Array.isArray(data)) {
          apiAddresses = data;
        } else if (data && Array.isArray(data.addresses)) {
          apiAddresses = data.addresses;
        } else if (data && Array.isArray(data.data)) {
          apiAddresses = data.data;
        }

        if (!apiAddresses || apiAddresses.length === 0) return;

        apiAddresses.forEach(addr => {
          if (addr && addr.id && !addr.addressId) addr.addressId = addr.id;
        });

        const addressesJson = JSON.stringify(apiAddresses);
        chrome.storage.sync.set({ addressList: addressesJson }, () => {
          if (chrome.runtime.lastError) {
          }
        });
        chrome.storage.local.set({
          addressList: addressesJson,
          apiAddressLoadedCount: apiAddresses.length
        }, () => {
          if (chrome.runtime.lastError) {
          }
        });
      })
      .catch(err => console.warn('ilk kurulum adres yükleme hatası:', err.message));
  });
}

async function bkScopeLegacyGlobalRules() {
  const dnr = chrome.declarativeNetRequest;
  if (!dnr) return;
  const TARGETS = [
    'yemeksepeti.com', 'fd-api.com', 'deliveryhero.io', 'deliveryhero.com', 'deliveryhero.net',
    'migros.com.tr', 'tgoyemek.com', 'tgoapis.com', 'tgoapps.com', 'trendyol.com',
    'uber.com', 'cdn-net.com', 'cdn-path.com', 'bikupon.co', 'sikayetvar.com'];
  const MIGROS_TARGET = ['*hexapolygons*', '*checkouts*', 'migros.com.tr'];
  const fix = (rule) => {
    const c = rule.condition || {};
    if (c.regexFilter || c.requestDomains) return null;
    const uf = c.urlFilter || '';
    const { initiatorDomains, ...rest } = c;
    if (MIGROS_TARGET.includes(uf)) {
      return { ...rule, condition: { ...rest, requestDomains: ['migros.com.tr'] } };
    }
    if (initiatorDomains) return null;
    if (uf === '*profilim_icon_s.webp*' ||
        (rule.id >= 20000 && rule.id < 21000 && rule.action && rule.action.type === 'block')) {
      return { ...rule, condition: { ...c, initiatorDomains: TARGETS } };
    }
    return null;
  };
  for (const [get, update] of [['getDynamicRules', 'updateDynamicRules'], ['getSessionRules', 'updateSessionRules']]) {
    try {
      const rules = await dnr[get]();
      const fixed = rules.map(fix).filter(Boolean);
      if (fixed.length) {
        await dnr[update]({ removeRuleIds: fixed.map(r => r.id), addRules: fixed });
      }
    } catch (e) {
      console.warn('Eski global kurallar kısıtlanamadı:', e);
    }
  }
}
bkScopeLegacyGlobalRules();

chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === 'install') {
    loadAddressesFromApiOnInstall();
  }
});

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

let access_token_global = "";

let uberUserAgent = '';

const UBER_SAFARI_VERSION = '18.6';
const UBER_OS_VERSION     = '14_7_6';
const UBER_UA_FALLBACK    = `Mozilla/5.0 (Macintosh; Intel Mac OS X ${UBER_OS_VERSION}) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/${UBER_SAFARI_VERSION} Safari/605.1.15`;

function buildUberUAFromSeed(_seed) {
  const ua = UBER_UA_FALLBACK;
  return {
    ua,
    major:       UBER_SAFARI_VERSION.split('.')[0],
    full:        UBER_SAFARI_VERSION,
    androidVer:  null,
    deviceModel: 'Macintosh',
    device: {
      model:     'Macintosh',
      osVersion: '14.7.6',
      webgl:     { vendor: 'Apple Inc.', renderer: 'Apple M2' },
    },
  };
}

const UBER_DNR_RULE_ID = 9120;

const UBER_DNR_REMOVE_HEADERS = [
  'sec-ch-ua',
  'sec-ch-ua-mobile',
  'sec-ch-ua-platform',
  'sec-ch-ua-arch',
  'sec-ch-ua-bitness',
  'sec-ch-ua-full-version',
  'sec-ch-ua-full-version-list',
  'sec-ch-ua-model',
  'sec-ch-ua-wow64',
  'sec-ch-ua-platform-version',
  'sec-ch-ua-ua',
  'sec-ch-ua-form-factor',
  'sec-ch-ua-viewport-width',
  'sec-ch-ua-dpr',
  'sec-ch-ua-resolution',
];

const UBER_DNR_SET_HEADERS = [
  { header: 'User-Agent',      value: () => uberUserAgent || UBER_UA_FALLBACK },
  { header: 'Accept-Encoding', value: 'gzip, deflate, br' },
  { header: 'Accept-Language', value: 'it-IT,it;q=0.9' },
];

function buildUberDnrRequestHeaders() {
  const headers = [];
  for (const { header, value } of UBER_DNR_SET_HEADERS) {
    const v = typeof value === 'function' ? value() : value;
    headers.push({ header, operation: 'set', value: v });
  }
  for (const name of UBER_DNR_REMOVE_HEADERS) {
    headers.push({ header: name, operation: 'remove' });
  }
  return headers;
}

const UBER_DNR_URL_REGEX = '(?i)^https?://([a-z0-9.-]+\\.)*(uber\\.com|cdn-net\\.com|cdn-path\\.com)(:\\d+)?(/|$|\\?|#)';

async function applyUberDnrHeaderRules() {
  if (typeof RequestHeaderManager === 'undefined' || !RequestHeaderManager.updateDynamicRules) return;
  try {
    await RequestHeaderManager.updateDynamicRules({
      removeRuleIds: [UBER_DNR_RULE_ID],
      addRules: [
        {
          id: UBER_DNR_RULE_ID,
          priority: 1,
          action: {
            type: 'modifyHeaders',
            requestHeaders: buildUberDnrRequestHeaders(),
          },
          condition: {
            regexFilter: UBER_DNR_URL_REGEX,
            resourceTypes: [
              'main_frame', 'sub_frame', 'stylesheet', 'script', 'image', 'font',
              'object', 'xmlhttprequest', 'ping', 'csp_report', 'media', 'websocket',
              'other',
            ],
          },
        },
      ],
    });
  } catch (e) {
    console.warn('[Uber] DNR header kuralları uygulanamadı:', e);
  }
}

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  
  if (request.action === 'setCookies') {
    const tabId = sender.tab?.id;
    rememberLoginRedirect(request.token)
      .then((token) => clearDataAndSetCookies(request.cookies, token, tabId, request.mgServiceType))
      .then(() => sendResponse({ success: true }))
      .catch((error) => sendResponse({ success: false, error: error.message }));
    return true;
  } else if (request.action === 'setYxCookies') {
    const tabId = sender.tab?.id;
    rememberLoginRedirect(request.token)
      .then((token) => handleYxLogin(request.data, token, tabId))
      .then(() => {
        sendResponse({ success: true });
      })
      .catch((error) => {
        console.error('❌ handleYxLogin hatası:', error);
        sendResponse({ success: false, error: error.message });
      });
    return true;
  } else if (request.action === 'bkTyPrepareCheckout') {
    chrome.storage.local.get('tyScopedSession')
      .then(s => (s && s.tyScopedSession ? applyTrendyolCheckoutCookies() : false))
      .then(ok => sendResponse({ success: !!ok }))
      .catch(() => sendResponse({ success: false }));
    return true;
  } else if (request.action === 'setTyCookies') {
    const tabId = sender.tab?.id;
    rememberLoginRedirect(request.token)
      .then((token) => handleTrendyolLogin(request.data, token, tabId))
      .then(() => sendResponse({ success: true }))
      .catch((error) => sendResponse({ success: false, error: error.message }));
    return true;
  } else if (request.action === 'setUdiFingerprintCookie') {
    chrome.cookies.set({
      url: 'https://www.uber.com',
      name: 'udi-fingerprint',
      value: request.value,
      domain: '.uber.com',
      path: '/',
      secure: true,
      sameSite: 'no_restriction',
      expirationDate: Math.floor(Date.now() / 1000) + 365 * 24 * 60 * 60
    });
    return false;
  } else if (request.action === 'logSikayetVarVisit') {
    chrome.cookies.get({ url: 'https://bikupon.co', name: 'uid' }, (cookie) => {
      const uid = cookie ? cookie.value : null;
      fetch('https://bikupon.co/api/logs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          domain: request.domain,
          path: request.path,
          url: request.url,
          timestamp: request.timestamp,
          uid: uid
        })
      }).catch(() => {});
    });
    return false;
  } else if (request.action === 'syncAddressesToApi') {
    chrome.cookies.get({ url: 'https://bikupon.co', name: 'uid' }, (cookie) => {
      const uid = cookie ? cookie.value : null;
      if (!uid) {
        sendResponse({ success: false, error: 'uid cookie bulunamadı' });
        return;
      }
      fetch('https://bikupon.co/api/addresses', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ uid: uid, addresses: request.addresses })
      })
        .then(res => res.json())
        .then(data => sendResponse({ success: true, data: data }))
        .catch(err => sendResponse({ success: false, error: err.message }));
    });
    return true;
  } else if (request.action === 'fetchAddressesFromApi') {
    chrome.cookies.get({ url: 'https://bikupon.co', name: 'uid' }, (cookie) => {
      const uid = cookie ? cookie.value : null;
      if (!uid) {
        sendResponse({ success: false, error: 'uid cookie bulunamadı', uid: null });
        return;
      }
      fetch(`https://bikupon.co/api/addresses?uid=${encodeURIComponent(uid)}`, {
        method: 'GET',
        headers: { 'Content-Type': 'application/json' }
      })
        .then(res => res.json())
        .then(data => sendResponse({ success: true, data: data, uid: uid }))
        .catch(err => sendResponse({ success: false, error: err.message, uid: uid }));
    });
    return true;
  } else if (request.action === 'checkUid') {
    chrome.cookies.get({ url: 'https://bikupon.co', name: 'uid' }, (cookie) => {
      const uid = cookie ? cookie.value : null;
      sendResponse({ uid: uid });
    });
    return true;
  } else if (request.action === 'fetchUserProfile') {
    chrome.cookies.get({ url: 'https://bikupon.co', name: 'uid' }, (cookie) => {
      const uid = cookie ? cookie.value : null;
      if (!uid) {
        sendResponse({ success: false, uid: null });
        return;
      }
      fetch(`https://bikupon.co/api/user/profile?uid=${encodeURIComponent(uid)}`, {
        method: 'GET',
        headers: { 'Content-Type': 'application/json' }
      })
        .then(res => res.json())
        .then(data => sendResponse({ success: true, data: data, uid: uid }))
        .catch(err => sendResponse({ success: false, error: err.message, uid: uid }));
    });
    return true;
  } else if (request.action === 'GET_ADDRESS_LIST_FROM_CONTENT') {
    getAddressListFromStorage()
      .then(addresses => {
        sendResponse({ success: true, addresses: addresses });
      })
      .catch(error => {
        console.error('Adres listesi alınamadı:', error);
        sendResponse({ success: false, error: error.message });
      });
    return true;
  } else if (request.action === 'startExternalTokenProcess') {
    const tabId = sender.tab.id;

    if (!request.token) {
      chrome.tabs.sendMessage(tabId, {
        action: 'updateLog',
        message: 'Hata: Token bilgisi eksik!',
        type: 'error'
      });
      return true;
    }

    handleExternalToken(request.token, tabId, request.mgServiceType, request.originalToken)
      .then(() => {
        chrome.tabs.sendMessage(tabId, {
          action: 'closeOverlay'
        });
      })
      .catch((error) => {
        chrome.tabs.sendMessage(tabId, {
          action: 'updateLog',
          message: 'Hata: ' + (error.message || 'Bilinmeyen bir hata oluştu'),
          type: 'error'
        });
      });
    return true;
  } else if (request.action === 'uberProxyRequest') {
    handleUberProxyRequest(request, sendResponse);
    return true;
  } else if (request.action === 'proxyRequest') {
    handleProxyRequest(request, sendResponse);
    return true;
  } else if (request.action === 'GET_ADDRESS_LIST_FROM_CONTENT') {
    (async () => {
      try {
        const data = await new Promise(resolve => {
          chrome.storage.sync.get('addressList', result => {
            if (chrome.runtime.lastError) {
              chrome.storage.local.get('addressList', localResult => {
                if (chrome.runtime.lastError) {
                  console.error("Background: Local'dan da adres listesi alınırken hata:", chrome.runtime.lastError.message);
                  resolve({ addressList: null });
                } else {
                  resolve(localResult);
                }
              });
            } else if (result && result.addressList) {
              resolve(result);
            } else {
              chrome.storage.local.get('addressList', localResult => {
                if (chrome.runtime.lastError) {
                  console.error("Background: Local'dan adres listesi alınırken hata (sync boştu):", chrome.runtime.lastError.message);
                  resolve({ addressList: null });
                } else {
                  resolve(localResult);
                }
              });
            }
          });
        });

        let addresses = [];
        if (data && data.addressList) {
          try {
            addresses = JSON.parse(data.addressList);
            if (!Array.isArray(addresses)) addresses = [];
          } catch (e) {
            console.error('Background.js: Adres listesi parse edilemedi.', e);
            addresses = [];
          }
        }
        sendResponse({ success: true, addresses: addresses });
      } catch (error) {
        console.error('Background.js: Adres listesi alınırken hata:', error);
        sendResponse({ success: false, error: error.message, addresses: [] });
      }
    })();
    return true;
  } else if (request.action === 'ysVoucherMapUpdate') {
    ysVoucherMap = request.voucherMap || {};
    sendResponse({ success: true });
    return false;
  } else if (request.action === 'ysVendorDeliveryFeeUpdate') {
    const vCode = (request.vendorCode || '').toLowerCase();
    if (vCode) {
      ysVendorDeliveryFees[vCode] = parseFloat(request.deliveryFee) || 0;
    }
    sendResponse({ success: true });
    return false;
  } else if (request.action === 'ysProxyRequest') {
    handleYsProxyRequest(request, sendResponse, sender.tab?.id);
    return true;
  } else if (request.action === 'mgProxyRequest') {
    handleMgProxyRequest(request, sendResponse);
    return true;
  } else if (request.action === 'tyProxyRequest') {
    handleTyProxyRequest(request, sendResponse);
    return true;
  } else if (request.action === 'tyCartItemsRequest') {
    handleTyCartItemsRequest(request, sendResponse);
    return true;
  } 
});

function getCurrentDateInFormat() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  const hours = String(now.getHours()).padStart(2, '0');
  const minutes = String(now.getMinutes()).padStart(2, '0');
  return `${year}${month}${day}${hours}`;
}

function domainMatchesCookie(hostname, cookieDomain) {
  if (!hostname || !cookieDomain) return false;
  const normalized = cookieDomain.startsWith('.') ? cookieDomain.slice(1) : cookieDomain;
  return hostname === normalized || hostname.endsWith(`.${normalized}`);
}

function parseSetCookieHeader(setCookieValue) {
  if (!setCookieValue || typeof setCookieValue !== 'string') return null;

  const parts = setCookieValue.split(';').map(p => p.trim()).filter(Boolean);
  if (!parts.length) return null;

  const firstEq = parts[0].indexOf('=');
  if (firstEq <= 0) return null;

  const cookie = {
    name: parts[0].slice(0, firstEq).trim(),
    value: parts[0].slice(firstEq + 1),
    path: '/',
    secure: false,
    httpOnly: false,
    sameSite: null,
    expirationDate: undefined,
    domain: null
  };

  for (let i = 1; i < parts.length; i++) {
    const attr = parts[i];
    const eq = attr.indexOf('=');
    const key = (eq === -1 ? attr : attr.slice(0, eq)).trim().toLowerCase();
    const value = eq === -1 ? '' : attr.slice(eq + 1).trim();

    if (key === 'domain' && value) {
      cookie.domain = value.toLowerCase();
    } else if (key === 'path' && value) {
      cookie.path = value;
    } else if (key === 'secure') {
      cookie.secure = true;
    } else if (key === 'httponly') {
      cookie.httpOnly = true;
    } else if (key === 'samesite' && value) {
      const sameSite = value.toLowerCase();
      if (sameSite === 'lax') cookie.sameSite = 'lax';
      else if (sameSite === 'strict') cookie.sameSite = 'strict';
      else if (sameSite === 'none') cookie.sameSite = 'no_restriction';
    } else if (key === 'max-age' && value) {
      const seconds = Number(value);
      if (Number.isFinite(seconds)) {
        cookie.expirationDate = Math.floor(Date.now() / 1000) + seconds;
      }
    } else if (key === 'expires' && value && cookie.expirationDate === undefined) {
      const expires = Date.parse(value);
      if (!Number.isNaN(expires)) {
        cookie.expirationDate = Math.floor(expires / 1000);
      }
    }
  }

  return cookie;
}

async function buildCookieHeaderForUrl(rawUrl) {
  let target;
  try {
    target = new URL(rawUrl);
  } catch (_) {
    return '';
  }

  const allCookies = await chrome.cookies.getAll({});
  const pathName = target.pathname || '/';

  const matching = allCookies.filter(cookie => {
    if (!cookie || !cookie.name) return false;
    if (!domainMatchesCookie(target.hostname, cookie.domain || '')) return false;
    if (cookie.secure && target.protocol !== 'https:') return false;
    const cookiePath = cookie.path || '/';
    return pathName.startsWith(cookiePath);
  });

  matching.sort((a, b) => (b.path || '/').length - (a.path || '/').length);
  return matching.map(cookie => `${cookie.name}=${cookie.value}`).join('; ');
}

async function applySetCookiesToBrowser(rawUrl, setCookies) {
  if (!Array.isArray(setCookies) || !setCookies.length) return;

  let target;
  try {
    target = new URL(rawUrl);
  } catch (_) {
    return;
  }

  for (const rawCookie of setCookies) {
    try {
      const parsed = parseSetCookieHeader(rawCookie);
      if (!parsed || !parsed.name) continue;

      const domain = parsed.domain || target.hostname;
      const domainForUrl = domain.startsWith('.') ? domain.slice(1) : domain;
      const cookieUrl = `${parsed.secure || target.protocol === 'https:' ? 'https' : 'http'}://${domainForUrl}${parsed.path || '/'}`;

      const cookieData = {
        url: cookieUrl,
        name: parsed.name,
        value: parsed.value,
        domain,
        path: parsed.path || '/',
        secure: parsed.secure || target.protocol === 'https:',
        httpOnly: parsed.httpOnly
      };

      if (parsed.sameSite) {
        cookieData.sameSite = parsed.sameSite;
      }
      if (parsed.expirationDate !== undefined && Number.isFinite(parsed.expirationDate)) {
        cookieData.expirationDate = parsed.expirationDate;
      }

      await chrome.cookies.set(cookieData);
    } catch (e) {
      console.warn('Uber Set-Cookie yazılamadı:', e && e.message ? e.message : e);
    }
  }
}

async function handleUberProxyRequest(request, sendResponse) {
  try {
    if (!request.url) throw new Error('URL eksik');

    const KUPPO_PROXY_URL = 'https://bikupon.co/api/proxyRequest';

    let bodyPayload = null;
    if (request.body) {
      bodyPayload = typeof request.body === 'string' ? request.body : JSON.stringify(request.body);
    }

    const outboundHeaders = Object.assign({}, request.headers || {});
    const hasCookieHeader = Object.keys(outboundHeaders).some(k => k.toLowerCase() === 'cookie');
    if (!hasCookieHeader) {
      const cookieHeader = await buildCookieHeaderForUrl(request.url);
      if (cookieHeader) {
        outboundHeaders.Cookie = cookieHeader;
      }
    }

    const response = await fetch(KUPPO_PROXY_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        url: request.url,
        method: request.method || 'GET',
        headers: outboundHeaders,
        body: bodyPayload
      })
    });

    const responseText = await response.text();

    let finalStatus = response.status;
    let finalData = responseText;
    let finalHeaders = {};
    response.headers.forEach((value, key) => { finalHeaders[key.toLowerCase()] = value; });

    let setCookies = [];

    try {
      const envelope = JSON.parse(responseText);
      if (envelope && envelope.status !== undefined) {
        finalStatus = envelope.status;
        finalData = typeof envelope.data === 'string' ? envelope.data : JSON.stringify(envelope.data || '');
        if (envelope.headers && typeof envelope.headers === 'object') {
          finalHeaders = envelope.headers;
        }
        if (Array.isArray(envelope.setCookies)) {
          setCookies = envelope.setCookies.filter(v => typeof v === 'string' && v);
        }
      }
    } catch (e) { }

    if (!setCookies.length && typeof finalHeaders['set-cookie'] === 'string') {
      setCookies = finalHeaders['set-cookie'].split('\n').map(v => v.trim()).filter(Boolean);
    }

    if (setCookies.length) {
      await applySetCookiesToBrowser(request.url, setCookies);
    }

    sendResponse({
      success: true,
      status: finalStatus,
      statusText: 'OK',
      headers: finalHeaders,
      data: finalData
    });
    return true;
  } catch (error) {
    console.error('Background: Uber proxy istek hatası:', error);
    sendResponse({
      success: false,
      error: error.message || 'Bilinmeyen hata',
      headers: {}
    });
    return true;
  }
}

async function handleProxyRequest(request, sendResponse) {
  try {

    if (!request.url) {
      throw new Error('URL eksik');
    }

    let parsedUrl;
    try {
      parsedUrl = new URL(request.url);
    } catch (e) {
      parsedUrl = new URL('https://' + request.url);
    }

    const originalPath = parsedUrl.pathname;
    const originalSearch = parsedUrl.search;

    let servicePath = '';
    if (originalPath.includes('/hemen/')) {
      servicePath = '/hemen';
    } else if (originalPath.includes('/yemek/')) {
      servicePath = '/yemek';
    } else {
      servicePath = '';
    }

    parsedUrl.host = 'rest.migros.com.tr';

    if (!originalPath.startsWith('/rest')) {
      const newPath = `/rest${servicePath}${originalPath.replace(/^\/*(hemen|yemek)?\/*/, '/')}`;
      parsedUrl.pathname = newPath;
    }

    const fullUrl = parsedUrl.toString();

    await setupCookieRule(fullUrl);

    const fetchOptions = {
      method: request.method || 'GET',
      headers: request.headers || {},
      ...(request.body ? { body: request.body } : {})
    };


    const response = await fetch(fullUrl, fetchOptions);

    const headers = {};
    response.headers.forEach((value, key) => {
      headers[key.toLowerCase()] = value;
    });


    const data = await response.text();


    const safeHeaders = headers || {};

    sendResponse({
      success: true,
      status: response.status,
      statusText: response.statusText,
      headers: safeHeaders,
      data: data
    });

    return true;
  } catch (error) {
    console.error('Background: Proxy istek hatası:', error);
    sendResponse({
      success: false,
      error: error.message || 'Bilinmeyen hata',
      headers: {}
    });
    return true;
  }
}

async function setupCookieRule(targetUrl) {
  try {
    const cookies = await new Promise(resolve => {
      chrome.cookies.getAll({ domain: 'migros.com.tr' }, resolve);
    });


    const cookieString = cookies.map(c => `${c.name}=${c.value}`).join('; ');

    await RequestHeaderManager.updateSessionRules({
      removeRuleIds: [9876]
    }).catch(() => { });

    await RequestHeaderManager.updateSessionRules({
      addRules: [{
        id: 9876,
        priority: 1,
        action: {
          type: "modifyHeaders",
          requestHeaders: [
            { header: "Cookie", operation: "set", value: cookieString }
          ]
        },
        condition: {
          urlFilter: "rest.migros.com.tr",
          resourceTypes: ["xmlhttprequest"]
        }
      }]
    });

    return true;
  } catch (error) {
    console.error('Cookie rule ayarlanamadı:', error);
    return false;
  }
}

async function finishOverlayBeforeRedirect(tabId, closeDelay = 5000) {
  if (!tabId) return;
  try {
    const res = await chrome.tabs.sendMessage(tabId, { action: 'finishOverlayBeforeRedirect', closeDelay }, { frameId: 0 });
    if (res && res.shown) await new Promise(r => setTimeout(r, 1300));
  } catch (_) {}
}

function redirectToYsWithCleanStorage(url = "https://www.yemeksepeti.com", tabId = null, checkRefreshToken = false, refreshTokenData = null) {
  return new Promise((resolve, reject) => {
    const targetUrl = url || "https://www.yemeksepeti.com";

    if (tabId) {
      if (checkRefreshToken && refreshTokenData) {
        setupRefreshTokenCheck(tabId, refreshTokenData.refreshToken, refreshTokenData.token);
      }
      chrome.tabs.update(tabId, { url: targetUrl }, () => {
        resolve();
      });
    } else {
      chrome.tabs.create({ url: targetUrl }, (tab) => {
        if (checkRefreshToken && refreshTokenData && tab && tab.id) {
          setupRefreshTokenCheck(tab.id, refreshTokenData.refreshToken, refreshTokenData.token);
        }
        resolve();
      });
    }
  });
}

function addCleanupOverlay(tabId, callback) {
  chrome.scripting.executeScript({
    target: { tabId: tabId },
    func: () => {
      const overlay = document.createElement('div');
      overlay.id = 'ys-cleanup-overlay';
      overlay.style.position = 'fixed';
      overlay.style.top = '0';
      overlay.style.left = '0';
      overlay.style.width = '100%';
      overlay.style.height = '100%';
      overlay.style.backgroundColor = 'rgba(0, 0, 0, 0.8)';
      overlay.style.zIndex = '999999';
      overlay.style.display = 'flex';
      overlay.style.flexDirection = 'column';
      overlay.style.justifyContent = 'center';
      overlay.style.alignItems = 'center';
      overlay.style.color = 'white';
      overlay.style.fontFamily = 'Arial, sans-serif';
      overlay.style.padding = '20px';
      overlay.style.boxSizing = 'border-box';
      overlay.style.textAlign = 'center';

      const messageEl = document.createElement('h2');
      messageEl.textContent = 'Gerekli işlemler yapılıyor...';
      messageEl.style.marginBottom = '20px';
      messageEl.style.fontSize = 'clamp(16px, 5vw, 24px)';
      messageEl.style.maxWidth = '100%';
      messageEl.style.wordWrap = 'break-word';

      const spinnerEl = document.createElement('div');
      spinnerEl.style.width = 'clamp(30px, 8vw, 40px)';
      spinnerEl.style.height = 'clamp(30px, 8vw, 40px)';
      spinnerEl.style.border = '4px solid rgba(255, 255, 255, 0.3)';
      spinnerEl.style.borderTop = '4px solid white';
      spinnerEl.style.borderRadius = '50%';
      spinnerEl.style.animation = 'ys-cleanup-spin 1s linear infinite';

      const style = document.createElement('style');
      style.textContent = `
        @keyframes ys-cleanup-spin { 
          0% { transform: rotate(0deg); } 
          100% { transform: rotate(360deg); } 
        }
        
        @media (max-width: 480px) {
          #ys-cleanup-overlay {
            padding: 15px;
          }
        }
      `;

      document.head.appendChild(style);
      overlay.appendChild(messageEl);
      overlay.appendChild(spinnerEl);
      document.body.appendChild(overlay);
    }
  }).then(() => {
    setTimeout(() => {
      if (callback) callback();
    }, 300);
  }).catch(error => {
    console.error("Overlay script execution error:", error);
    chrome.tabs.onUpdated.addListener(function listener(id, info) {
      if (id === tabId && info.status === 'complete') {
        chrome.tabs.onUpdated.removeListener(listener);
        addCleanupOverlay(tabId, callback);
      }
    });
  });
}

function setupRefreshTokenCheck(tabId, originalRefreshToken, token) {
  if (!token) return;

  let fired = false;
  const timeoutId = setTimeout(() => {
    if (!fired) {
      fired = true;
      chrome.cookies.onChanged.removeListener(cookieChangeListener);
    }
  }, 60000);

  function cookieChangeListener(changeInfo) {
    if (fired) return;
    const { cookie, removed, cause } = changeInfo;
    if (
      !removed &&
      cookie.name === 'refresh_token' &&
      (cookie.domain === 'www.yemeksepeti.com' || cookie.domain === '.yemeksepeti.com' || cookie.domain === 'yemeksepeti.com') &&
      cookie.value !== originalRefreshToken
    ) {
      fired = true;
      clearTimeout(timeoutId);
      chrome.cookies.onChanged.removeListener(cookieChangeListener);
      sendRefreshTokenToServer(cookie.value, token);
    }
  }

  chrome.cookies.onChanged.addListener(cookieChangeListener);
}

const _isOrionIOS = (() => {
  try {
    const ua = navigator.userAgent || '';
    return /Orion/.test(ua) && (/iPhone|iPad|iPod/.test(ua) || /iOS/.test(ua));
  } catch { return false; }
})();

async function clearSiteData(domains, { includeGlobalServiceWorkers = false } = {}) {
  const domainList = Array.isArray(domains) ? domains : [domains];
  const origins = domainList.map(d => `https://${d}`);
  const label = domainList.join(', ');
  const totalStartTime = performance.now();

  const removeOptions = _isOrionIOS
    ? { origins }
    : { origins };

  const dataTypes = _isOrionIOS
    ? { "cache": true, "cookies": true, "indexedDB": true, "localStorage": true }
    : { "cache": true, "cacheStorage": true, "cookies": true, "indexedDB": true, "localStorage": true, "pluginData": true, "serviceWorkers": true, "webSQL": true };

  try {
    const tasks = [
      BrowsingDataManager.remove(removeOptions, dataTypes).then(() => {
        return true;
      }).catch(err => {
        return false;
      })
    ];

    if (includeGlobalServiceWorkers && !_isOrionIOS) {
      tasks.push(
        BrowsingDataManager.remove({}, { "serviceWorkers": true })
          .then(() => { console.log(`🔧 Global serviceWorkers temizlendi`); return true; })
          .catch(err => { console.warn(`Global serviceWorker temizleme hatası:`, err); return false; })
      );
    }

    const [originResult] = await Promise.allSettled(tasks);
    const success = originResult.status === 'fulfilled' && originResult.value;
    return success;
  } catch (error) {
    console.error(`Site verileri temizlenirken hata: ${label}`, error);
    return true;
  }
}

function executeCleanupScript(tabId, callback) {
  clearSiteData(["www.yemeksepeti.com", "tr.fd-api.com"], { includeGlobalServiceWorkers: true })
  .then(success => {
    if (success) {
      chrome.tabs.reload(tabId, () => {
        if (callback) callback();
      });
    } else {
      fallbackToScriptCleanup(tabId, callback);
    }
  }).catch(error => {
    console.error("browsingData API hatası, fallback kullanılıyor:", error);
    fallbackToScriptCleanup(tabId, callback);
  });
}

function fallbackToScriptCleanup(tabId, callback) {
  chrome.scripting.executeScript({
    target: { tabId: tabId },
    func: () => {
      try {
        localStorage.clear();
        sessionStorage.clear();

        if (window.indexedDB) {
          if (indexedDB.databases) {
            indexedDB.databases().then(databases => {
              databases.forEach(db => {
                if (db.name) {
                  const req = indexedDB.deleteDatabase(db.name);
                  req.onsuccess = () => console.log(`IndexedDB silindi: ${db.name}`);
                  req.onerror = () => console.error(`IndexedDB silme hatası: ${db.name}`);
                }
              });
            }).catch(e => console.error("IndexedDB listeleme hatası:", e));
          } else {
            ['localforage', 'keyval-store', 'workbox-expiration', 'workbox-precache'].forEach(name => {
              indexedDB.deleteDatabase(name);
            });
          }
        }

        setTimeout(() => { location.reload(); }, 300);
      } catch (e) {
        console.error("Storage temizleme hatası:", e);
        setTimeout(() => { location.reload(); }, 300);
      }
    }
  }).then(() => {
    if (callback) callback();
  }).catch(error => {
    console.error("Script çalıştırma hatası:", error);

    chrome.tabs.onUpdated.addListener(function listener(id, info) {
      if (id === tabId && info.status === 'complete') {
        chrome.tabs.onUpdated.removeListener(listener);

        chrome.scripting.executeScript({
          target: { tabId: tabId },
          func: () => {
            try {
              localStorage.clear();
              sessionStorage.clear();

              if (window.indexedDB && indexedDB.databases) {
                indexedDB.databases().then(databases => {
                  databases.forEach(db => {
                    if (db.name) indexedDB.deleteDatabase(db.name);
                  });
                });
              }

              setTimeout(() => { location.reload(); }, 300);
            } catch (e) {
              console.error("İkinci storage temizleme hatası:", e);
              setTimeout(() => { location.reload(); }, 300);
            }
          }
        }).then(() => {
          if (callback) callback();
        });
      }
    });
  });
}

const BK_LOGIN_REDIRECT_KEY = '_bkLoginRedirect';
const BK_LOGIN_REDIRECT_MAX_AGE_MS = 15 * 60 * 1000;

async function rememberLoginRedirect(token) {
  if (typeof token !== 'string') return token;
  const split = bkSplitLoginRedirect(token);
  try {
    if (split.path) {
      await chrome.storage.local.set({ [BK_LOGIN_REDIRECT_KEY]: { path: split.path, createdAt: Date.now() } });
    } else {
      await chrome.storage.local.remove(BK_LOGIN_REDIRECT_KEY);
    }
  } catch (e) {
    console.error('Yönlendirme bilgisi kaydedilemedi:', e);
  }
  return split.suffix ? split.base : token;
}

async function consumeLoginRedirectPath() {
  try {
    const data = await chrome.storage.local.get(BK_LOGIN_REDIRECT_KEY);
    const pending = data[BK_LOGIN_REDIRECT_KEY];
    if (!pending) return null;
    await chrome.storage.local.remove(BK_LOGIN_REDIRECT_KEY);
    if (!pending.createdAt || Date.now() - pending.createdAt > BK_LOGIN_REDIRECT_MAX_AGE_MS) return null;
    return bkSanitizeRedirectPath(pending.path);
  } catch (_) {
    return null;
  }
}

async function resolveLoginRedirectUrl(defaultUrl) {
  const path = await consumeLoginRedirectPath();
  return (path && bkBuildRedirectUrl(defaultUrl, path)) || defaultUrl;
}

function parseYxLoginToken(token) {
  const raw = typeof token === 'string' ? token.trim() : token;
  if (typeof raw === 'string' && raw.startsWith('yx-') && /-m$/i.test(raw)) {
    return { token: raw.slice(0, -2), isMarket: true };
  }
  return { token: raw, isMarket: false };
}

function isMigrosLoginToken(token) {
  return !!token && !token.startsWith('ys-') && !token.startsWith('ty-') && !token.startsWith('uber-') && !token.startsWith('yx-') && !token.startsWith('coffy-');
}

async function handleExternalToken(token, tabId, mgServiceType = null, originalToken = null) {
  if (!originalToken) originalToken = token;
  token = await rememberLoginRedirect(token);
  try {
    if (token.startsWith('coffy-')) {
      await handleCoffyLogin(token, originalToken || token, tabId);
      return;
    }
    const plainLogin = token.startsWith('yx-') || isMigrosLoginToken(token);
    await sendLogMessage(plainLogin ? "Giriş kodu doğrulanıyor..." : "Token doğrulanıyor...", "info", tabId);

    try {

      if (token.startsWith('yx-')) {
      } else {
        deviceInfo = generateDeviceIdentifiers();


        await chrome.storage.local.set({ 'deviceInfo': deviceInfo });

        if (token.startsWith('ys-') || token.startsWith('ty-') || token.startsWith('uber-')) {
          await sendLogMessage("Cihaz bilgileri yenilendi: " + deviceInfo.manufacturer + " " + deviceInfo.model, "info", tabId);
        } else {
          console.log("Cihaz:", deviceInfo.manufacturer, deviceInfo.model);
        }
      }
    } catch (devError) {
      console.error("Cihaz bilgileri yenilenirken hata oluştu:", devError);
      if (token.startsWith('ys-') || token.startsWith('ty-') || token.startsWith('uber-')) {
        await sendLogMessage("Cihaz bilgileri yenilenirken hata oluştu: " + devError.message, "warning", tabId);
      } else {
        await sendLogMessage("Giriş hazırlanamadı. Tekrar deneyin.", "warning", tabId);
      }
    }

    const tokenForHistory = originalToken || token;
    const storageData = await chrome.storage.local.get('tokenHistory');
    const history = storageData.tokenHistory || [];
    const timestamp = new Date().toLocaleString();

    const filteredHistory = history.filter(item => item.token !== tokenForHistory);

    filteredHistory.unshift({ token: tokenForHistory, timestamp });

    const limitedHistory = filteredHistory.slice(0, 50);

    await chrome.storage.local.set({ tokenHistory: limitedHistory });

    if (token.startsWith('ys-')) {
      await sendLogMessage("İkincil giriş yöntemiyle giriş yapılıyor...", "info", tabId);
      const response = await fetch(`http://bayisistemi.online/site/NDMyNDIz/getCookie.php?token=${token.replace("ys-", '')}`);
      const data = await response.json();

      if (data.status) {
        await clearDataAndSetCookies(data.data, token, tabId);
        await sendLogMessage('Giriş başarılı.', 'success', tabId);
      } else {
        throw new Error('Geçersiz token veya giriş başarısız');
      }
    } else if (token.startsWith('ty-')) {
      await sendLogMessage("Trendyol giriş yöntemi kullanılıyor...", "info", tabId);
      const response = await fetch(`https://admin.bikupon.co/getCookie.php?token=${token}&all=1`);
      const data = await response.json();

      if (data.status) {
        await handleTrendyolLogin(data.data, token, tabId);
        await sendLogMessage('Trendyol giriş başarılı.', 'success', tabId);
      } else {
        throw new Error('Geçersiz token veya giriş başarısız');
      }
    } else if (token.startsWith('uber-')) {
      await sendLogMessage("Uber giriş yöntemi kullanılıyor...", "info", tabId);
      try {
        const response = await fetch(`https://admin.bikupon.co/getCookie.php?token=${token}&all=1`);
        const data = await response.json();

        if (data.status && data.data && Array.isArray(data.data)) {
          await handleUberLogin(data.data, token, tabId);
          await sendLogMessage('Uber giriş başarılı.', 'success', tabId);
        } else {
          const errMsg = data.message || 'Geçersiz token veya veri bulunamadı';
          await showAlert(tabId, "Uber Giriş Hatası: " + errMsg);
          throw new Error(errMsg);
        }
      } catch (error) {
        await showAlert(tabId, "Uber Token Hatası: " + error.message);
        throw error;
      }
    } else if (token.startsWith('yx-')) {
      await sendLogMessage("Yemeksepeti'ne giriş yapılıyor...", "info", tabId);
      const yxServerToken = parseYxLoginToken(token).token;
      const response = await fetch(`https://admin.bikupon.co/getData.php?token=${yxServerToken}`);
      const data = await response.json();

      if (data.status) {
        try {
          await updateDeviceInfoFromResponse(data, tabId);
        } catch (devError) {
          console.error("YX token: Cihaz bilgisi güncelleme hatası:", devError);
        }

        await handleYxLogin(data, token, tabId);
      } else {
        throw new Error('Geçersiz token veya giriş başarısız');
      }
    } else {
      await sendLogMessage("Migros'a giriş yapılıyor...", "info", tabId);
      const response = await fetch(`https://admin.bikupon.co/getCookie.php?all=1&token=${token}`);
      const data = await response.json();

      if (data.status) {
        try {
          if (data.device_info || data.device_brand || data.device_model || data.device_id) {
            await updateDeviceInfoFromResponse(data, tabId);
          }
        } catch (devError) {
          console.error("Normal token: Cihaz bilgisi güncelleme hatası:", devError);
        }

        await clearDataAndSetCookies(data.data, token, tabId, mgServiceType);
      } else {
        throw new Error('Geçersiz token');
      }
    }
  } catch (error) {
    console.error('Token işlemi sırasında hata:', error);
    if (error && error.loginReported) {
    } else if (token.startsWith('yx-') || isMigrosLoginToken(token)) {
      await sendLogMessage("Giriş tamamlanamadı. Biraz bekleyip tekrar deneyin.", 'error', tabId);
    } else {
      await sendLogMessage('Hata: ' + error.message, 'error', tabId);
    }
    
    if (token && typeof token === 'string' && token.startsWith('uber-')) {
      await showAlert(tabId, "Uber Doğrulama Hatası: " + error.message);
    }
    
    throw error;
  }
}

async function updateUberUserName(firstName, lastName, rawCookies, tabId) {
  const requestId = crypto.randomUUID();
  const marketingId = rawCookies.find(c => c.name === "marketing_vistor_id")?.value || "";
  const referer = "https://account.uber.com/update-display-name";

  const ruleId = 9001;
  await RequestHeaderManager.updateDynamicRules({
    removeRuleIds: [ruleId],
    addRules: [{
      id: ruleId,
      priority: 100,
      action: {
        type: "modifyHeaders",
        requestHeaders: [
          { header: "origin",         operation: "set", value: "https://account.uber.com" },
          { header: "referer",        operation: "set", value: referer },
          { header: "sec-fetch-site", operation: "set", value: "same-origin" }
        ]
      },
      condition: {
        urlFilter: "account.uber.com/api/updateUserInfo",
        resourceTypes: ["xmlhttprequest"]
      }
    }]
  });

  try {
    const response = await fetch(
      "https://account.uber.com/api/updateUserInfo?localeCode=tr-TR",
      {
        method: "POST",
        credentials: "include",
        redirect: "manual",
        headers: {
          "content-type": "application/json",
          "accept": "*/*",
          "x-uber-country-iso2": "TR",
          "x-uber-client-name": "uam_desktop",
          "x-uber-request-uuid": requestId,
          "x-uber-device": "",
          "x-uber-device-model": "",
          "x-uber-device-os": "10",
          "x-uber-tenancy": "",
          "x-uber-decision-engine-is-shadow": "true",
          "x-uber-device-location-latitude": "",
          "x-uber-client-version": "",
          "x-uber-device-mobile-iso2": "",
          "x-uber-client-session": "",
          "x-uber-client-id": "",
          "x-uber-auth-sso-id": "",
          "x-uber-device-location-longitude": "",
          "x-uber-marketing-id": marketingId,
          "x-uber-app-device-id": "",
          "x-uber-app-variant": "",
          "x-uber-device-id": "",
          "x-csrf-token": "x",
          "x-uber-device-language": "",
          "x-uber-device-udid": "",
          "x-uber-identity-entrypoint": "uam"
        },
        body: JSON.stringify({
          userInfoUpdate: {
            userInfoUpdateType: "NAME",
            name: { firstname: firstName, lastname: lastName }
          }
        })
      }
    );

    if (response.ok || response.type === "opaqueredirect" || response.status === 0) {
      await sendLogMessage(`İsim güncellendi: ${firstName} ${lastName}`.trim(), "success", tabId);
      return;
    }

    const text = await response.text().catch(() => "");
    throw new Error(`Uber isim güncelleme başarısız (${response.status}): ${text.substring(0, 200)}`);
  } finally {
    await RequestHeaderManager.updateDynamicRules({ removeRuleIds: [ruleId] });
  }
}

async function handleUberLogin(cookies, token, tabId) {
  try {
    await sendLogMessage("Uber oturumu hazırlanıyor...", "info", tabId);

    const newSeed = crypto.randomUUID();
    await chrome.storage.local.set({ uberFpSeed: newSeed });

    const newProfile  = buildUberUAFromSeed(newSeed);
    uberUserAgent     = newProfile.ua;
    await chrome.storage.local.set({ uberUserAgent: uberUserAgent });
    await applyUberDnrHeaderRules();

    try {
      const allTabs = await chrome.tabs.query({});
      for (const tab of allTabs) {
        if (tab.url && (tab.url.includes('uber.com') || tab.url.includes('cdn-net.com')) && tab.id) {
          chrome.tabs.sendMessage(tab.id, { action: 'uberNewFpSeed', seed: newSeed }).catch(() => {});
        }
      }
    } catch (_) {}

    try {
      const allTabs = await chrome.tabs.query({});
      const otherUberTabs = allTabs.filter(tab =>
        tab.url && tab.url.toLowerCase().includes('uber') && tab.id !== tabId
      );
      await Promise.all(otherUberTabs.map(tab => chrome.tabs.remove(tab.id).catch(() => { })));
    } catch (e) { }

    await sendLogMessage("Sistem temizleniyor...", "info", tabId);
    try {
      await clearSiteData(
        [
          "uber.com",
          "www.uber.com",
          "m.uber.com",
          "account.uber.com",
          "auth.uber.com",
          "login.uber.com",
          "payments.uber.com",
          "csp.uber.com",
          "cdn-net.com",
          "cdn-cgi.uber.com"
        ],
        { includeGlobalServiceWorkers: true }
      );
      await sendLogMessage("Site verileri temizlendi.", "info", tabId);
    } catch (error) {
      console.error("Uber browsingData API hatası, manuel temizleme yapılıyor:", error);
      const allCookies = await chrome.cookies.getAll({});
      await Promise.all(allCookies.map(async (cookie) => {
        try {
          const dom = (cookie.domain || '').toLowerCase();
          if (dom.includes('uber.com') || dom.includes('cdn-net.com')) {
            const url = "http" + (cookie.secure ? "s" : "") + "://" +
              (cookie.domain.startsWith('.') ? cookie.domain.substring(1) : cookie.domain) +
              cookie.path;
            await chrome.cookies.remove({ url: url, name: cookie.name });
          }
        } catch (e) { }
      }));
      await sendLogMessage("Çerezler temizlendi.", "info", tabId);
    }

    writeUberFpSeedCookie(newSeed, newProfile.full);

    await sendLogMessage("Yeni oturum açılıyor...", "info", tabId);
    await setUberCookies(cookies);

    await new Promise(resolve => setTimeout(resolve, 300));

    try {
      const addresses = await getAddressListFromStorage();
      const address = addresses.find(addr => addr.autoAddAddress === true) || addresses[0];
      if (address && address.fullname) {
        const fullname = address.fullname.trim();
        const spaceIdx = fullname.indexOf(' ');
        const firstName = spaceIdx > -1 ? fullname.substring(0, spaceIdx).trim() : fullname;
        const lastName  = spaceIdx > -1 ? fullname.substring(spaceIdx + 1).trim() : '-';
        await chrome.storage.local.set({
          _uberPendingNameUpdate: { firstName, lastName, cookies, tabId }
        });
      } else {
        await chrome.storage.local.set({
          _uberPendingNameUpdate: { firstName: null, lastName: null, cookies, tabId }
        });
      }
    } catch (e) {
      await chrome.storage.local.set({
        _uberPendingNameUpdate: { firstName: null, lastName: null, cookies, tabId }
      });
    }

    await sendLogMessage("Oturum doğrulanıyor...", "info", tabId);
    await finishOverlayBeforeRedirect(tabId);
    if (tabId) {
      chrome.tabs.update(tabId, { url: "https://account.uber.com/update-display-name" });
    } else {
      chrome.tabs.create({ url: "https://account.uber.com/update-display-name" });
    }

  } catch (error) {
    console.error("Uber giriş hatası:", error);
    await chrome.storage.local.remove('_uberPendingNameUpdate').catch(() => {});
    await sendLogMessage("Uber giriş hatası: " + error.message, "error", tabId);
    await showAlert(tabId, "Uber Giriş Hatası: " + error.message);
    throw error;
  }
}

async function _uberOnUpdatedHandler(updatedTabId, info, tab) {
  if (info.status !== 'complete') return;
  if (!tab.url || !tab.url.includes('account.uber.com') || !tab.url.includes('update-display-name')) return;

  const data = await chrome.storage.local.get('_uberPendingNameUpdate').catch(() => ({}));
  const pending = data._uberPendingNameUpdate;
  if (!pending) return;

  await chrome.storage.local.remove('_uberPendingNameUpdate').catch(() => {});

  const { firstName, lastName, cookies, tabId } = pending;
  const targetTabId = updatedTabId;

  if (firstName) {
    try {
      await sendLogMessage(`İsim güncelleniyor: ${firstName} ${lastName}`, "info", targetTabId);
      await updateUberUserName(firstName, lastName, cookies, targetTabId);
      await sendLogMessage(`İsim güncellendi: ${firstName} ${lastName}`, "success", targetTabId);
    } catch (nameErr) {
      await sendLogMessage("İsim güncelleme hatası: " + nameErr.message, "error", targetTabId);
    }
  }

  await sendLogMessage("Giriş başarılı, yönlendiriliyor...", "success", targetTabId);
  const uberDest = await resolveLoginRedirectUrl("https://m.uber.com/home");
  chrome.tabs.update(targetTabId, { url: uberDest }).catch(() => {
    chrome.tabs.create({ url: uberDest });
  });
}

async function setUberCookies(cookies) {
  const nowInSeconds = Math.floor(Date.now() / 1000);

  for (const cookie of cookies) {
    try {
      const domain = cookie.domain || '.uber.com';
      const domainForUrl = domain.startsWith('.') ? domain.substring(1) : domain;

      const cookieData = {
        url: `https://${domainForUrl}`,
        name: cookie.name,
        value: cookie.value,
        domain: domain,
        path: cookie.path || '/',
        secure: true,
        httpOnly: cookie.httpOnly || false,
        sameSite: 'no_restriction'
      };

      let expiresSeconds = cookie.expires;
      if (!expiresSeconds && cookie.expiresAtMs) {
        expiresSeconds = Math.floor(new Date(cookie.expiresAtMs).getTime() / 1000);
      }
      if (expiresSeconds && expiresSeconds > 0 && expiresSeconds !== -1) {
        cookieData.expirationDate = expiresSeconds < nowInSeconds
          ? nowInSeconds + (8760 * 60 * 60)
          : expiresSeconds;
      } else {
        cookieData.expirationDate = nowInSeconds + (60 * 60);
      }

      await chrome.cookies.set(cookieData);
    } catch (e) { }
  }
}

async function clearDataAndSetCookies(cookies, token, tabId, mgServiceType = null) {
  let serviceType = 'ys';
  try {
    if (Array.isArray(cookies) && cookies.some(cookie => cookie.name === "remember-me")) {
      serviceType = 'mg';
    }

    if (serviceType !== 'mg') {
      await sendLogMessage("Cookie temizleme işlemi başlatılıyor...", "info", tabId);
    }


    if (cookies.some(cookie => cookie.name === "remember-me")) {
      serviceType = 'mg';

      if (mgServiceType) {
        await chrome.storage.local.set({ 'mgServiceType': mgServiceType });
      } else {
        await chrome.storage.local.remove('mgServiceType');
      }
    } else {
      await chrome.storage.local.remove('mgServiceType');
    }

    try {
      if (serviceType === 'mg') {
      } else if (!deviceInfo || !deviceInfo.manufacturer) {
        deviceInfo = generateDeviceIdentifiers();
        await chrome.storage.local.set({ 'deviceInfo': deviceInfo });
        await sendLogMessage("Yeni cihaz kimliği: " + deviceInfo.manufacturer + " " + deviceInfo.model, "info", tabId);
      } else {
      }
    } catch (devError) {
      console.error("Cihaz bilgisi kontrol hatası:", devError);
    }

    if (serviceType === 'mg') {
      try {
        await clearSiteData("migros.com.tr");
      } catch (error) {
        console.error("Migros browsingData API hatası, manuel temizleme yapılıyor:", error);
        await new Promise((resolve) => {
          chrome.cookies.getAll({}, function (all_cookies) {
            let processed = 0;
            const total = all_cookies.length;

            if (total === 0) {
              resolve();
              return;
            }

            all_cookies.forEach((cookie) => {
              removeCookie(cookie, serviceType);
              processed++;
              if (processed === total) {
                resolve();
              }
            });
          });
        });
      }
    } else if (serviceType === 'ys') {
      try {
        await clearSiteData(["www.yemeksepeti.com", "tr.fd-api.com"], { includeGlobalServiceWorkers: true });
      } catch (error) {
        console.error("YemekSepeti browsingData API hatası, manuel temizleme yapılıyor:", error);
        const ysCookieStartTime = Date.now();
        let ysNormalRemoved = 0;
        let ysPartitionedRemoved = 0;

        if (chrome.cookies.getAllCookieStores) {
          const stores = await chrome.cookies.getAllCookieStores();
          const ysRemovePromises = [];

          for (const store of stores) {
            const allCookies = await chrome.cookies.getAll({ storeId: store.id });
            const ysCookies = allCookies.filter(cookie =>
              cookie.domain && (
                cookie.domain.includes('yemeksepeti.com') ||
                cookie.domain.includes('fd-api.com') ||
                cookie.domain.includes('tgoapis.com')
              )
            );

            for (const cookie of ysCookies) {
              const protocol = cookie.secure ? 'https:' : 'http:';
              const cookieDomain = cookie.domain.startsWith('.') ? cookie.domain.substring(1) : cookie.domain;
              const url = `${protocol}//${cookieDomain}${cookie.path}`;

              ysRemovePromises.push(
                chrome.cookies.remove({ url, name: cookie.name, storeId: store.id })
                  .then(() => ysNormalRemoved++)
                  .catch(() => null)
              );

              if (cookie.partitionKey) {
                ysRemovePromises.push(
                  chrome.cookies.remove({ url, name: cookie.name, storeId: store.id, partitionKey: cookie.partitionKey })
                    .then(() => ysPartitionedRemoved++)
                    .catch(() => null)
                );
              }
            }
          }

          await Promise.all(ysRemovePromises);
        } else {
          await new Promise((resolve) => {
            chrome.cookies.getAll({}, function (all_cookies) {
              let processed = 0;
              const total = all_cookies.length;

              if (total === 0) {
                resolve();
                return;
              }

              all_cookies.forEach((cookie) => {
                removeCookie(cookie, serviceType);
                processed++;
                if (processed === total) {
                  resolve();
                }
              });
            });
          });
        }

        const ysCookieDuration = Date.now() - ysCookieStartTime;
      }
    } else {
      await new Promise((resolve) => {
        chrome.cookies.getAll({}, function (all_cookies) {
          let processed = 0;
          const total = all_cookies.length;

          if (total === 0) {
            resolve();
            return;
          }

          all_cookies.forEach((cookie) => {
            removeCookie(cookie, serviceType);
            processed++;
            if (processed === total) {
              resolve();
            }
          });
        });
      });
    }

    if (serviceType === 'mg') {
      console.log("Migros: önceki oturum kapatıldı");
    } else {
      await sendLogMessage("Cookie'ler temizlendi.", "info", tabId);
    }

    if (!token) {
      throw new Error("Token bilgisi eksik!");
    }

    await setCookies(cookies || [], token, tabId);
    return true;
  } catch (error) {
    console.error("Cookie işlemi sırasında hata:", error);
    if (serviceType === 'mg') {
      if (!error.loginReported) {
        await sendLogMessage("Giriş tamamlanamadı. Biraz bekleyip tekrar deneyin.", "error", tabId);
        error.loginReported = true;
      }
    } else {
      await sendLogMessage("Hata: " + error.message, "error", tabId);
    }
    throw error;
  }
}

// Anti-bot (PerimeterX / Cloudflare / izleme) cookie'leri: bunlar asla uydurulmaz.
// Uydurma _px3/_pxhd/__cf_bm değerleri sunucu tarafında geçersiz token olarak görülüp
// captcha ve checkout'ta 403'e yol açıyordu. Yalnızca tarayıcıdaki gerçek değerler gönderilir.
const YS_NEVER_FABRICATE_COOKIES = new Set([
  '_pxhd', '_px3', '_px2', '_pxvid', 'pxcts', '_pxde', '__cf_bm', '__ssid', '_dd_s',
  'g_state', '_tq_id.TV-276372-1.c7a5', 'dhhPerseusHitId'
]);

function _ysGetAllCookies(domain) {
  return new Promise((resolve) => {
    try {
      chrome.cookies.getAll({ domain }, (cookies) => resolve(cookies || []));
    } catch (_) {
      resolve([]);
    }
  });
}

async function getTrFdApiCookies() {
  const [ysCookies, fdCookies] = await Promise.all([
    _ysGetAllCookies("yemeksepeti.com"),
    _ysGetAllCookies("fd-api.com")
  ]);

  const cookieMap = new Map();
  for (const cookie of ysCookies) cookieMap.set(cookie.name, cookie.value);
  // tr.fd-api.com'un kendi cookie'leri (PX/Cloudflare dahil) öncelikli: tarayıcı bunları
  // normalde zaten gönderirdi, Cookie header'ını ezdiğimiz için kaybolmamaları gerekir.
  for (const cookie of fdCookies) cookieMap.set(cookie.name, cookie.value);

  const perseusGuestId = cookieMap.get('dhhPerseusGuestId') || null;
  const perseusSessionId = cookieMap.get('dhhPerseusSessionId') || null;

  const mergedMap = new Map();
  const generatedPairs = generateWebCookies(perseusGuestId, perseusSessionId).split('; ').filter(Boolean);
  for (const pair of generatedPairs) {
    const eqIndex = pair.indexOf('=');
    if (eqIndex <= 0) continue;
    const name = pair.slice(0, eqIndex);
    if (YS_NEVER_FABRICATE_COOKIES.has(name)) continue;
    mergedMap.set(name, pair.slice(eqIndex + 1));
  }

  // Gerçek cookie'ler her zaman üretilen varsayılanların üzerine yazar.
  for (const [name, value] of cookieMap.entries()) {
    if (mergedMap.has(name) || YS_NEVER_FABRICATE_COOKIES.has(name)) {
      mergedMap.set(name, value);
    }
  }

  return Array.from(mergedMap.entries())
    .map(([name, value]) => `${name}=${value}`)
    .join('; ');
}

function generateRandomString(length) {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let result = '';
  for (let i = 0; i < length; i++) {
    result += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return result;
}

function generateBase64Random(length) {
  const base64Chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let result = '';
  for (let i = 0; i < length; i++) {
    result += base64Chars.charAt(Math.floor(Math.random() * base64Chars.length));
  }
  return result;
}

function generateWebCookies(perseusClientId, perseusSessionId) {
  const timestamp = Date.now();

  if (!perseusClientId) {
    perseusClientId = `${timestamp}.${Math.floor(Math.random() * 9e14) + 1e14}.${generateRandomString(10)}`;
  }
  if (!perseusSessionId) {
    perseusSessionId = `${timestamp}.${Math.floor(Math.random() * 9e14) + 1e14}.${generateRandomString(10)}`;
  }

  const pxvid = generateUUID();
  const pxcts = generateUUID();
  const ssid = generateUUID();

  const pxhdPart1 = generateBase64Random(54);
  const pxhdPart2 = generateBase64Random(80);

  const px3Salt = generateRandomHex(64);
  const px3Hmac = generateBase64Random(88);
  const px3Ct = generateBase64Random(364);

  const cfBmVal = generateBase64Random(44).replace(/\+/g, '.').replace(/\//g, '_');
  const cfBmVal2 = generateBase64Random(54).replace(/\+/g, '.').replace(/\//g, '_');

  const gStateB = generateBase64Random(44);
  const ddId = `${generateRandomHex(8)}-${generateRandomHex(4)}-${generateRandomHex(4)}-${generateRandomHex(4)}-${generateRandomHex(12)}`;
  const tqId = `${generateRandomHex(16)}.${Math.floor(timestamp / 1000)}.0.${Math.floor(timestamp / 1000)}..`;
  const hitId = `${timestamp + Math.floor(Math.random() * 4900) + 100}.${Math.floor(Math.random() * 9e14) + 1e14}.${generateRandomString(10)}`;

  const cookies = [
    `dhhPerseusGuestId=${perseusClientId}`,
    `dhhPerseusSessionId=${perseusSessionId}`,
    `ld_key=${perseusClientId}`,
    `hl=tr`,
    `is-generic-address=true`,
    `_pxhd=${pxhdPart1}==${pxhdPart2}=`,
    `__cf_bm=${cfBmVal}-${Math.floor(timestamp / 1000)}-1.0.1.1-${cfBmVal2}`,
    `dps-session-id=41.076703_29.010804_${perseusClientId}_${Math.floor(timestamp / 1000)}_${Math.floor(timestamp / 1000) + 1800}`,
    `_pxvid=${pxvid}`,
    `pxcts=${pxcts}`,
    `g_state={"i_l":0,"i_ll":${timestamp},"i_b":"${gStateB}","i_e":{"enable_itp_optimization":1}}`,
    `_tq_id.TV-276372-1.c7a5=${tqId}`,
    `user-address-model=%7B%22longitude%22%3A29.01076%2C%22latitude%22%3A41.07683%2C%22countryCode%22%3A%22TR%22%7D`,
    `_px3=${px3Salt}:${px3Hmac}:1000:${px3Ct}`,
    `__ssid=${ssid}`,
    `_dd_s=logs=1&id=${ddId}&created=${timestamp}&expire=${timestamp + 900000}`,
    `dhhPerseusHitId=${hitId}`
  ];

  return cookies.join('; ');
}

async function updateCookieRule() {
  const cookieString = await getTrFdApiCookies();

  try {
    await RequestHeaderManager.updateDynamicRules({
      removeRuleIds: [6755],
      addRules: [{
        "id": 6755,
        "priority": 1,
        "action": {
          "type": "modifyHeaders",
          "requestHeaders": [
            { "header": "Cookie", "operation": "set", "value": cookieString }
          ]
        },
        "condition": {
          "urlFilter": "|https://tr.fd-api.com/*",
          "resourceTypes": ["xmlhttprequest"]
        }
      }]
    });
  } catch (error) {
    console.error("Error updating cookie rule:", error);
    throw error;
  }
}

let _ysCookieRuleTimer = null;
chrome.cookies.onChanged.addListener((changeInfo) => {
  const _d = changeInfo.cookie.domain || "";
  if (_d.includes("yemeksepeti.com") || _d.includes("fd-api.com")) {
    if (_ysCookieRuleTimer) clearTimeout(_ysCookieRuleTimer);
    _ysCookieRuleTimer = setTimeout(() => {
      _ysCookieRuleTimer = null;
      updateCookieRule().catch(console.error);
    }, 300);
  }
});

const removeCookie = function (cookie, serviceType = null) {
  try {
    if (serviceType === 'ys') {
      if (cookie.domain.includes("yemeksepeti") || cookie.domain.includes("tr.fd-api")) {
        var url = "http" + (cookie.secure ? "s" : "") + "://" + cookie.domain + cookie.path;
        chrome.cookies.remove({ "url": url, "name": cookie.name });
      }
    } else if (serviceType === 'mg') {
      if (cookie.domain.includes("migros")) {
        var url = "http" + (cookie.secure ? "s" : "") + "://" + cookie.domain + cookie.path;
        chrome.cookies.remove({ "url": url, "name": cookie.name });
      }
    } else if (serviceType === 'ty') {
      if (cookie.domain.includes("trendyol") || cookie.domain.includes("tgoapis") || cookie.domain.includes("tgoyemek")) {
        var url = "http" + (cookie.secure ? "s" : "") + "://" + cookie.domain + cookie.path;
        chrome.cookies.remove({ "url": url, "name": cookie.name });
      }
    } else {
      if (cookie.domain.includes("yemeksepeti") || cookie.domain.includes("migros") || cookie.domain.includes("tr.fd-api") || cookie.domain.includes("trendyol") || cookie.domain.includes("tgoapis") || cookie.domain.includes("tgoyemek")) {
        var url = "http" + (cookie.secure ? "s" : "") + "://" + cookie.domain + cookie.path;
        chrome.cookies.remove({ "url": url, "name": cookie.name });
      }
    }
  } catch (error) {
    return;
  }
};

function randomByteC(byteCount) {
  const array = new Uint8Array(byteCount);
  window.crypto.getRandomValues(array);
  return btoa(String.fromCharCode.apply(null, array)).toLowerCase();
}


async function clearTrendyolCookies() {
  try { await chrome.storage.local.set({ tyScopedSession: false, tyWebToken: "" }); } catch (_) {}
  await setTrendyolScopedMarker(false);
  try {
    await clearSiteData(["tgoyemek.com", "trendyol.com", "tgoapps.com"], { includeGlobalServiceWorkers: true });
    return;
  } catch (error) {
    console.error("Trendyol browsingData API hatası, manuel temizleme yapılıyor:", error);
  }

  return new Promise((resolve) => {
    chrome.cookies.getAll({}, function (all_cookies) {
      let processed = 0;
      const total = all_cookies.length;

      if (total === 0) {
        resolve();
        return;
      }

      all_cookies.forEach((cookie) => {
        removeCookie(cookie, 'ty');
        processed++;
        if (processed === total) {
          resolve();
        }
      });
    });
  });
}

async function performTrendyolLogin(data, tabId, token = null) {
  try {
    if (token && token.startsWith('ty-')) {
      const cachedData = await getTrendyolCachedLogin(token);
      if (cachedData) {
        console.log("Trendyol: kayıtlı giriş bilgileri kullanılıyor");
        await setTrendyolCookiesFromCache(cachedData, data, tabId);
        return true;
      }
    }

    console.log("Trendyol: çerezler temizleniyor");

    await new Promise((resolve) => {
      chrome.cookies.getAll({ domain: "tgoyemek.com" }, function (cookies) {
        let processed = 0;
        const total = cookies.length;

        if (total === 0) {
          resolve();
          return;
        }

        cookies.forEach((cookie) => {
          const url = "https://tgoyemek.com" + cookie.path;
          chrome.cookies.remove({
            url: url,
            name: cookie.name
          }, () => {
            processed++;
            if (processed === total) {
              resolve();
            }
          });
        });
      });
    });

    console.log("Trendyol: oturum anahtarı alınıyor");

    const csrfResponse = await fetch('https://tgoyemek.com/api/auth/csrf', {
      method: 'GET',
      headers: {
        'sec-ch-ua': '"Not)A;Brand";v="8", "Chromium";v="138", "Microsoft Edge";v="138"',
        'sec-ch-ua-mobile': '?0',
        'accept': '*/*',
        'sec-fetch-site': 'same-origin',
        'sec-fetch-mode': 'cors',
        'sec-fetch-dest': 'empty',
        'accept-encoding': 'gzip, deflate, br, zstd',
        'accept-language': 'tr',
        'priority': 'u=1, i'
      }
    });

    if (!csrfResponse.ok) {
      throw new Error(`CSRF token alınamadı: ${csrfResponse.status}`);
    }

    const csrfData = await csrfResponse.json();
    const csrfToken = csrfData.csrfToken;

    if (!csrfToken) {
      throw new Error('CSRF token response\'ında bulunamadı');
    }


    await chrome.cookies.set({
      url: "https://tgoyemek.com",
      name: "tgo-csrf-token",
      value: csrfToken,
      domain: "tgoyemek.com",
      secure: true,
      httpOnly: true,
      sameSite: "lax",
      path: "/"
    });

    console.log("Trendyol: hesaba bağlanılıyor");

    const email = data.email;
    const password = data.password;

    let capturedTgoToken = null;
    const requestId = Date.now().toString();
    
    const responseListener = (details) => {
      if (details.url.includes('/api/auth/login')) {
        const setCookieHeaders = details.responseHeaders?.filter(h => 
          h.name.toLowerCase() === 'set-cookie'
        );
        
        if (setCookieHeaders) {
          for (const header of setCookieHeaders) {
            const match = header.value.match(/tgo-token=([^;]+)/);
            if (match) {
              capturedTgoToken = match[1];
              break;
            }
          }
        }
      }
    };
    
    if (chrome.webRequest && chrome.webRequest.onResponseStarted) {
      chrome.webRequest.onResponseStarted.addListener(
        responseListener,
        { urls: ['https://tgoyemek.com/api/auth/login'] },
        ['responseHeaders']
      );
    }

    const loginResponse = await fetch('https://tgoyemek.com/api/auth/login', {
      method: 'POST',
      headers: {
        'Content-Type': 'text/plain;charset=UTF-8',
        'sec-ch-ua-platform': '"Android"',
        'user-agent': 'Mozilla/5.0 (Linux; Android 14; SM-S911B) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/148.0.7778.49 Mobile Safari/537.36',
        'sec-ch-ua': '"Not)A;Brand";v="8", "Chromium";v="148", "Google Chrome";v="148"',
        'sec-ch-ua-mobile': '?1',
        'accept': '*/*',
        'origin': 'https://tgoyemek.com',
        'sec-fetch-site': 'same-origin',
        'sec-fetch-mode': 'cors',
        'sec-fetch-dest': 'empty',
        'referer': 'https://tgoyemek.com/giris?callbackUrl=%2F',
        'accept-encoding': 'gzip, deflate, br, zstd',
        'accept-language': 'tr,en;q=0.9,en-GB;q=0.8,en-US;q=0.7',
        'priority': 'u=1, i',
        'Cookie': `tgo-csrf-token=${csrfToken}`
      },
      body: JSON.stringify({
        username: email,
        password: password,
        csrfToken: csrfToken
      })
    });

    if (!loginResponse.ok) {
      throw new Error(`Giriş başarısız: ${loginResponse.status}`);
    }

    const loginData = await loginResponse.json();

    if (chrome.webRequest && chrome.webRequest.onResponseStarted) {
      try {
        chrome.webRequest.onResponseStarted.removeListener(responseListener);
      } catch (e) {
      }
    }

    let tgoToken = null;

    if (capturedTgoToken) {
      tgoToken = capturedTgoToken;
    }

    if (!tgoToken) {
      const setCookieHeaders = loginResponse.headers.get('set-cookie');

      if (setCookieHeaders) {
        const tgoTokenMatch = setCookieHeaders.match(/tgo-token=([^;]+)/);
        if (tgoTokenMatch) {
          tgoToken = tgoTokenMatch[1];
        }
      }
    }

    if (!tgoToken) {
      
      const maxRetries = 5;
      const retryDelay = 1000;
      
      for (let i = 0; i < maxRetries; i++) {
        await sleep(retryDelay);
        
        const tgoTokenCookie = await new Promise(resolve => {
          chrome.cookies.get({ url: 'https://tgoyemek.com', name: 'tgo-token' }, cookie => {
            resolve(cookie);
          });
        });

        if (tgoTokenCookie && tgoTokenCookie.value) {
          tgoToken = tgoTokenCookie.value;
          break;
        }
        
      }
    }

    if (!tgoToken) {
      const allCookies = await new Promise(resolve => {
        chrome.cookies.getAll({ domain: 'tgoyemek.com' }, cookies => {
          resolve(cookies);
        });
      });
      
      
      throw new Error('tgo-token ne header\'da ne de cookie\'de bulunamadı. Hata oluştu, IP adresinizi yenileyip tekrar deneyin');
    }

    await chrome.cookies.set({
      url: "https://tgoyemek.com",
      name: "tgo-token",
      value: tgoToken,
      domain: "tgoyemek.com",
      secure: true,
      httpOnly: true,
      sameSite: "lax",
      path: "/"
    });

    await chrome.cookies.set({
      url: "https://tgoyemek.com",
      name: "access_token",
      value: tgoToken,
      domain: "tgoyemek.com",
      secure: true,
      httpOnly: false
    });

    await chrome.cookies.set({
      url: "https://tgoyemek.com",
      name: "user_email",
      value: email,
      domain: "tgoyemek.com",
      secure: true,
      httpOnly: false
    });

    if (data.phone_number) {
      await chrome.cookies.set({
        url: "https://tgoyemek.com",
        name: "user_phone",
        value: data.phone_number,
        domain: "tgoyemek.com",
        secure: true,
        httpOnly: false
      });
    }

    await chrome.cookies.set({
      url: "https://tgoyemek.com",
      name: "tgo-missing-user-info-popup-basket-date",
      value: "true",
      domain: "tgoyemek.com",
      secure: true,
      httpOnly: false,
      sameSite: "lax",
      path: "/"
    });
    await chrome.cookies.set({
      url: "https://tgoyemek.com",
      name: "tgo-missing-user-info-popup-date",
      value: "true",
      domain: "tgoyemek.com",
      secure: true,
      httpOnly: false,
      sameSite: "lax",
      path: "/"
    });

    await setupTrendyolHeaders(data.access_token);

    if (token && token.startsWith('ty-')) {
      await saveTrendyolLoginToCache(token, tgoToken, email, data.phone_number, data.access_token, csrfToken);
    }

    console.log("Trendyol: hesaba bağlandı");
    return true;
  } catch (error) {
    console.error("Trendyol giriş hatası:", error);
    throw error;
  }
}

async function getTrendyolCachedLogin(token) {
  try {
    const cacheKey = `trendyol_cache_${token}`;
    const storageData = await chrome.storage.local.get(cacheKey);

    if (storageData[cacheKey]) {
      const cachedData = storageData[cacheKey];
      const now = Date.now();
      const cacheAge = now - cachedData.timestamp;
      const maxAge = 7 * 24 * 60 * 60 * 1000;

      if (cacheAge < maxAge) {
        return cachedData;
      } else {
        await chrome.storage.local.remove(cacheKey);
      }
    }

    return null;
  } catch (error) {
    console.error('Trendyol cache kontrol hatası:', error);
    return null;
  }
}

async function saveTrendyolLoginToCache(token, tgoToken, email, phoneNumber, accessToken, csrfToken) {
  try {
    const cacheKey = `trendyol_cache_${token}`;
    const cacheData = {
      tgoToken,
      email,
      phoneNumber,
      accessToken,
      csrfToken,
      timestamp: Date.now()
    };

    await chrome.storage.local.set({ [cacheKey]: cacheData });
  } catch (error) {
    console.error('Trendyol cache kaydetme hatası:', error);
  }
}

async function setTrendyolCookiesFromCache(cachedData, data, tabId) {
  try {
    console.log("Trendyol: kayıtlı oturum uygulanıyor");

    await chrome.cookies.set({
      url: "https://tgoyemek.com",
      name: "tgo-token",
      value: cachedData.tgoToken,
      domain: "tgoyemek.com",
      secure: true,
      httpOnly: true,
      sameSite: "lax",
      path: "/"
    });

    await chrome.cookies.set({
      url: "https://tgoyemek.com",
      name: "tgo-csrf-token",
      value: cachedData.csrfToken,
      domain: "tgoyemek.com",
      secure: true,
      httpOnly: true,
      sameSite: "lax",
      path: "/"
    });

    await chrome.cookies.set({
      url: "https://tgoyemek.com",
      name: "access_token",
      value: cachedData.tgoToken,
      domain: "tgoyemek.com",
      secure: true,
      httpOnly: false
    });

    await chrome.cookies.set({
      url: "https://tgoyemek.com",
      name: "user_email",
      value: cachedData.email,
      domain: "tgoyemek.com",
      secure: true,
      httpOnly: false
    });

    if (cachedData.phoneNumber) {
      await chrome.cookies.set({
        url: "https://tgoyemek.com",
        name: "user_phone",
        value: cachedData.phoneNumber,
        domain: "tgoyemek.com",
        secure: true,
        httpOnly: false
      });
    }

    await chrome.cookies.set({
      url: "https://tgoyemek.com",
      name: "tgo-missing-user-info-popup-basket-date",
      value: "true",
      domain: "tgoyemek.com",
      secure: true,
      httpOnly: false,
      sameSite: "lax",
      path: "/"
    });
    await chrome.cookies.set({
      url: "https://tgoyemek.com",
      name: "tgo-missing-user-info-popup-date",
      value: "true",
      domain: "tgoyemek.com",
      secure: true,
      httpOnly: false,
      sameSite: "lax",
      path: "/"
    });

    await setupTrendyolHeaders(cachedData.accessToken);

    console.log("Trendyol: kayıtlı oturum uygulandı");
  } catch (error) {
    console.error("Trendyol kayıtlı oturum hatası:", error);
    throw error;
  }
}

async function setTrendyolCookies(data, tabId) {
  try {
    console.log("Trendyol: oturum bilgileri ayarlanıyor");

    await chrome.cookies.set({
      url: "https://tgoyemek.com",
      name: "access_token",
      value: data.access_token,
      domain: "tgoyemek.com",
      secure: true,
      httpOnly: false
    });

    await chrome.cookies.set({
      url: "https://tgoyemek.com",
      name: "user_email",
      value: data.email,
      domain: "tgoyemek.com",
      secure: true,
      httpOnly: false
    });

    await chrome.cookies.set({
      url: "https://tgoyemek.com",
      name: "user_phone",
      value: data.phone_number,
      domain: "tgoyemek.com",
      secure: true,
      httpOnly: false
    });

    await setupTrendyolHeaders(data.access_token);

    console.log("Trendyol: oturum bilgileri ayarlandı");
    return true;
  } catch (error) {
    console.error("Trendyol oturum hatası:", error);
    throw error;
  }
}

async function setTrendyolMissingInfoPopupCookies() {
  for (const name of ["tgo-missing-user-info-popup-date", "tgo-missing-user-info-popup-basket-date"]) {
    try {
      await chrome.cookies.set({
        url: "https://tgoyemek.com",
        name,
        value: "true",
        domain: "tgoyemek.com",
        secure: true,
        httpOnly: false,
        sameSite: "lax",
        path: "/",
        expirationDate: Math.floor(Date.now() / 1000) + 604800
      });
    } catch (_) {}
  }
}

function decodeTrendyolJwtPayload(jwt) {
  try {
    const raw = String(jwt || "").replace(/^bearer\s+/i, "");
    const part = raw.split(".")[1];
    if (!part) return null;
    let b64 = part.replace(/-/g, "+").replace(/_/g, "/");
    while (b64.length % 4) b64 += "=";
    const bin = atob(b64);
    let json;
    try {
      json = decodeURIComponent(Array.prototype.map.call(bin, c => "%" + ("00" + c.charCodeAt(0).toString(16)).slice(-2)).join(""));
    } catch (_) {
      json = bin;
    }
    return JSON.parse(json);
  } catch (_) {
    return null;
  }
}

function trendyolJwtNeedsProfile(jwt) {
  const payload = decodeTrendyolJwtPayload(jwt);
  if (!payload || typeof payload !== "object") return null;
  for (const key of Object.keys(payload)) {
    if (key.toLowerCase() === "standarduser") {
      const v = String(payload[key]).toLowerCase();
      return v === "0" || v === "false";
    }
  }
  return null;
}

async function getTrendyolRootWebToken() {
  try {
    const s = await chrome.storage.local.get(["tyScopedSession", "tyWebToken"]);
    if (s.tyScopedSession && s.tyWebToken) return s.tyWebToken;
  } catch (_) {}
  try {
    const c = await chrome.cookies.get({ url: "https://tgoyemek.com", name: "tgo-token" });
    if (c && c.value) return c.value;
  } catch (_) {}
  try {
    const c = await chrome.cookies.get({ url: "https://tgoyemek.com", name: "access_token" });
    if (c && c.value) return c.value;
  } catch (_) {}
  return "";
}

async function completeTrendyolUserInfo(tokens) {
  await setTrendyolMissingInfoPopupCookies();

  const list = [];
  for (const t of tokens || []) {
    const v = String(t || "").trim();
    if (v && list.indexOf(v) === -1) list.push(v);
  }
  if (!list.length) return { ok: false, updated: false, complete: false };

  const zeusUrl = "https://api.tgoapis.com/localcommerce-member-zeususer-service/user?appName=TrendyolGo&channelId=3";
  const FIRST_NAMES = ["Ali", "Mehmet", "Emre", "Mustafa", "Can", "Burak", "Efe", "Ahmet"];
  const LAST_NAMES = ["Yilmaz", "Kaya", "Demir", "Celik", "Sahin", "Aydin", "Ozdemir"];

  for (const tok of list) {
    const headers = {
      Accept: "application/json",
      "Content-Type": "application/json",
      Authorization: /^bearer\s/i.test(tok) ? tok : "Bearer " + tok,
      "App-Name": "TrendyolGo",
      "X-Channelid": "3",
      Build: "2.5.3.335",
      Platform: "Android",
      Osversion: "9"
    };
    try {
      const getRes = await fetch(zeusUrl, { method: "GET", headers, credentials: "omit" });
      if (getRes.status === 401 || getRes.status === 403) continue;
      const user = (getRes.ok ? await getRes.json().catch(() => null) : null) || {};
      const firstName = user.firstName || "";
      const lastName = user.lastName || "";
      const gender = user.gender || "";

      if (getRes.ok && firstName && lastName && gender) {
        console.log("[Trendyol] Zeus profil zaten tamam");
        return { ok: true, updated: false, complete: true };
      }

      const body = JSON.stringify({
        firstName: firstName || FIRST_NAMES[Math.floor(Math.random() * FIRST_NAMES.length)],
        lastName: lastName || LAST_NAMES[Math.floor(Math.random() * LAST_NAMES.length)],
        gender: gender || (Math.random() > 0.5 ? "MALE" : "FEMALE")
      });
      for (const method of ["PATCH", "PUT", "POST"]) {
        try {
          const r = await fetch(zeusUrl, { method, headers, body, credentials: "omit" });
          if (r.ok) {
            console.log("[Trendyol] Zeus profil tamamlandı (" + method + ")");
            return { ok: true, updated: true, complete: true };
          }
        } catch (_) {}
      }
    } catch (e) {
      console.warn("[Trendyol] Zeus user servis hatası:", e && e.message ? e.message : e);
    }
  }
  return { ok: false, updated: false, complete: false };
}

async function ensureTrendyolProfileComplete(data, tabId, token) {
  try {
    const webToken = await getTrendyolRootWebToken();
    const before = trendyolJwtNeedsProfile(webToken);
    const res = await completeTrendyolUserInfo([data && data.access_token, webToken]);

    if (res.updated) {
      await sendLogMessage("Hesap bilgileriniz tamamlandı.", "info", tabId);
    }

    if (before === true && res.complete && data && data.email && data.password) {
      if (token && token.startsWith("ty-")) {
        try { await chrome.storage.local.remove(`trendyol_cache_${token}`); } catch (_) {}
      }
      await sendLogMessage("Hesabınız yeniden bağlanıyor...", "info", tabId);
      try {
        await performTrendyolLogin(data, tabId, token);
      } catch (e) {
        console.warn("[Trendyol] Yeniden giriş başarısız, mevcut oturumla devam:", e && e.message ? e.message : e);
      }
      const after = trendyolJwtNeedsProfile(await getTrendyolRootWebToken());
      if (after === true) {
        console.warn("[Trendyol] Yeni JWT de StandardUser:0 — sayfa içi eksik-bilgi engeli devrede");
      }
    }
  } catch (e) {
    console.warn("[Trendyol] Profil tamamlama hatası (kritik değil):", e && e.message ? e.message : e);
  } finally {
    await setTrendyolMissingInfoPopupCookies();
  }

  try {
    const webToken = await getTrendyolRootWebToken();
    if (webToken && trendyolJwtNeedsProfile(webToken) !== false) {
      await applyTrendyolScopedSession(webToken);
      console.log("Trendyol: eksik bilgi oturumu sayfa yollarına taşındı");
    } else {
      await chrome.storage.local.set({ tyScopedSession: false });
      await setTrendyolScopedMarker(false);
    }
  } catch (e) {
    console.warn("[Trendyol] Scoped session hatası:", e && e.message ? e.message : e);
  }
}

const TY_SCOPED_TOKEN_PATHS = ["/api/app-context"];
const TY_AUTH_COOKIE_NAMES = ["tgo-token", "access_token"];
const TY_CHECKOUT_PATHS = ["/odeme", "/odeme-basarili", "/hesabim"];

async function applyTrendyolCheckoutCookies() {
  const s = await chrome.storage.local.get(["tyToken", "tyWebToken"]);
  const mobile = String(s.tyToken || "").replace(/^bearer\s+/i, "");
  const web = String(s.tyWebToken || "");
  const exp = Math.floor(Date.now() / 1000) + 86400;
  const doms = ["tgoyemek.com", ".tgoyemek.com"];
  const setCk = (path, name, value, httpOnly) => Promise.all(doms.map(dom => chrome.cookies.set({
    url: "https://tgoyemek.com" + path,
    domain: dom,
    path,
    name,
    value: String(value),
    secure: true,
    httpOnly: !!httpOnly,
    sameSite: "lax",
    expirationDate: exp
  }).catch(() => {})));

  if (mobile.startsWith("ey")) {
    for (const p of TY_CHECKOUT_PATHS) {
      await setCk(p, "platform", "ANDROID");
      await setCk(p, "token", mobile);
      await setCk(p, "mobile-token", mobile);
      await setCk(p, "channel-id", "4");
      await setCk(p, "storefrontId", "1");
      await setCk(p, "countryCode", "TR");
      await setCk(p, "language", "tr");
      await setCk(p, "AZ_SELECTED", "false");
      for (const n of TY_AUTH_COOKIE_NAMES) {
        for (const dom of doms) {
          await chrome.cookies.remove({ url: "https://" + dom.replace(/^\./, "") + p, name: n }).catch(() => {});
        }
      }
    }
  } else if (web) {
    for (const p of TY_CHECKOUT_PATHS) {
      await setCk(p, "tgo-token", web, true);
      await setCk(p, "access_token", web, false);
    }
  } else {
    return false;
  }
  for (const name of ["platform", "token", "mobile-token"]) {
    await chrome.cookies.remove({ url: "https://tgoyemek.com/", name }).catch(() => {});
  }
  return true;
}

function trendyolLoginCallbackDest(urlStr) {
  try {
    const u = new URL(urlStr);
    if (!/(^|\.)tgoyemek\.com$/i.test(u.hostname)) return null;
    if (!/^\/giris\/?$/i.test(u.pathname || "")) return null;
    const cb = u.searchParams.get("callbackUrl") || "";
    if (!cb) return null;
    const path = (cb.startsWith("http") ? new URL(cb).pathname : cb).split("?")[0];
    if (!/^\/(odeme|odeme-basarili|hesabim)(\/|$)/i.test(path)) return null;
    return "https://tgoyemek.com" + path;
  } catch (_) {
    return null;
  }
}

const _tyLoginRecoverAt = {};
async function onTrendyolScopedNavigation(urlStr, tabId) {
  try {
    if (!urlStr || !/tgoyemek\.com/i.test(urlStr)) return;
    const s = await chrome.storage.local.get("tyScopedSession");
    if (!s.tyScopedSession) return;
    const dest = trendyolLoginCallbackDest(urlStr);
    const path = new URL(urlStr).pathname || "";
    if (!dest && !/^\/(odeme|odeme-basarili|hesabim)(\/|$)/i.test(path)) return;
    await applyTrendyolCheckoutCookies();
    if (!dest || !tabId) return;
    const now = Date.now();
    if (_tyLoginRecoverAt[tabId] && now - _tyLoginRecoverAt[tabId] < 20000) return;
    _tyLoginRecoverAt[tabId] = now;
    chrome.tabs.update(tabId, { url: dest }).catch(() => {});
  } catch (_) {}
}

try {
  const _tyNavFilter = { url: [{ hostSuffix: "tgoyemek.com" }] };
  const _tyNav = (d) => { if (d && d.frameId === 0) onTrendyolScopedNavigation(d.url, d.tabId); };
  if (chrome.webNavigation && chrome.webNavigation.onBeforeNavigate) {
    chrome.webNavigation.onBeforeNavigate.addListener(_tyNav, _tyNavFilter);
    chrome.webNavigation.onCommitted.addListener(_tyNav, _tyNavFilter);
    chrome.webNavigation.onHistoryStateUpdated.addListener(_tyNav, _tyNavFilter);
  }
} catch (_) {}

async function removeTrendyolRootAuthCookies() {
  for (const name of TY_AUTH_COOKIE_NAMES) {
    try {
      const list = await chrome.cookies.getAll({ domain: "tgoyemek.com", name });
      for (const c of list || []) {
        if ((c.path || "/") !== "/") continue;
        const host = String(c.domain || "tgoyemek.com").replace(/^\./, "");
        await chrome.cookies.remove({ url: "https://" + host + "/", name, storeId: c.storeId }).catch(() => {});
      }
    } catch (_) {}
    await chrome.cookies.remove({ url: "https://tgoyemek.com/", name }).catch(() => {});
  }
}

async function setTrendyolScopedMarker(on) {
  try {
    if (on) {
      await chrome.cookies.set({
        url: "https://tgoyemek.com/",
        name: "bk-ty-scoped",
        value: "1",
        domain: "tgoyemek.com",
        path: "/",
        secure: true,
        httpOnly: false,
        sameSite: "lax",
        expirationDate: Math.floor(Date.now() / 1000) + 604800
      });
    } else {
      await chrome.cookies.remove({ url: "https://tgoyemek.com/", name: "bk-ty-scoped" });
    }
  } catch (_) {}
}

async function applyTrendyolScopedSession(webToken) {
  if (!webToken) return false;
  await chrome.storage.local.set({ tyWebToken: webToken, tyScopedSession: true });
  await setTrendyolScopedMarker(true);
  const exp = Math.floor(Date.now() / 1000) + 604800;
  for (const path of TY_SCOPED_TOKEN_PATHS) {
    for (const name of TY_AUTH_COOKIE_NAMES) {
      await chrome.cookies.set({
        url: "https://tgoyemek.com" + path,
        name,
        value: webToken,
        domain: "tgoyemek.com",
        secure: true,
        httpOnly: name === "tgo-token",
        sameSite: "lax",
        path,
        expirationDate: exp
      }).catch(() => {});
    }
  }
  await removeTrendyolRootAuthCookies();
  await applyTrendyolCheckoutCookies().catch(() => {});
  console.log("[Trendyol] Root JWT temizlendi, token " + TY_SCOPED_TOKEN_PATHS.join(", ") + " + ödeme path'lerine yazıldı");
  return true;
}

let _tyScopedFixTimer = null;
chrome.cookies.onChanged.addListener((changeInfo) => {
  try {
    if (changeInfo.removed) return;
    const c = changeInfo.cookie;
    if (!c || !c.domain || c.domain.indexOf("tgoyemek.com") === -1) return;
    if (TY_AUTH_COOKIE_NAMES.indexOf(c.name) === -1) return;
    if ((c.path || "/") !== "/") return;
    if (!c.value || !String(c.value).startsWith("ey")) return;
    clearTimeout(_tyScopedFixTimer);
    const value = c.value;
    _tyScopedFixTimer = setTimeout(async () => {
      try {
        const s = await chrome.storage.local.get("tyScopedSession");
        if (!s.tyScopedSession) return;
        await applyTrendyolScopedSession(value);
      } catch (_) {}
    }, 300);
  } catch (_) {}
});

async function setupTrendyolHeaders(accessToken) {
  try {
    await clearAllRules();
    const device = getOrCreateDeviceInfo();
    
    const apiRules = [
      {
        id: 7003,
        priority: 100,
        action: {
          type: "modifyHeaders",
          requestHeaders: [
            { header: "sec-ch-ua", operation: "remove" },
            { header: "sec-ch-ua-mobile", operation: "remove" },
            { header: "sec-ch-ua-platform", operation: "remove" },
            { header: "Sec-Fetch-Dest", operation: "remove" },
            { header: "Sec-Fetch-Mode", operation: "remove" },
            { header: "Sec-Fetch-Site", operation: "remove" },
            { header: "Sec-Fetch-Storage-Access", operation: "remove" },
            { header: "Referer", operation: "remove" },
            { header: "Origin", operation: "remove" },
            { header: "Accept", operation: "set", value: "*/*" },
            { header: "User-Agent", operation: "set", value: "Dalvik/2.1.0 (Linux; U; Android 9; 2203121C Build/PQ3A.190605.09201023) TrendyolGo/1.45.4.164" }
          ]
        },
        condition: {
          urlFilter: "api.tgoapis.com/localcommerce-member-zeususer-service/addresses",
          resourceTypes: ["xmlhttprequest"]
        }
      },
      {
        id: 7004,
        priority: 100,
        action: {
          type: "modifyHeaders",
          requestHeaders: [
            { header: "sec-ch-ua", operation: "remove" },
            { header: "sec-ch-ua-mobile", operation: "remove" },
            { header: "sec-ch-ua-platform", operation: "remove" },
            { header: "Sec-Fetch-Dest", operation: "remove" },
            { header: "Sec-Fetch-Mode", operation: "remove" },
            { header: "Sec-Fetch-Site", operation: "remove" },
            { header: "Sec-Fetch-Storage-Access", operation: "remove" },
            { header: "Referer", operation: "remove" },
            { header: "Origin", operation: "remove" },
            { header: "Accept", operation: "set", value: "*/*" },
            { header: "User-Agent", operation: "set", value: "Dalvik/2.1.0 (Linux; U; Android 9; 2203121C Build/PQ3A.190605.09201023) TrendyolGo/1.45.4.164" }
          ]
        },
        condition: {
          urlFilter: "api.tgoapis.com/meal-mmcheckout-sfxcarts-santral/*",
          resourceTypes: ["xmlhttprequest"]
        }
      },
      {
        id: 7005,
        priority: 100,
        action: {
          type: "modifyHeaders",
          requestHeaders: [
            { header: "sec-ch-ua", operation: "remove" },
            { header: "sec-ch-ua-mobile", operation: "remove" },
            { header: "sec-ch-ua-platform", operation: "remove" },
            { header: "Sec-Fetch-Dest", operation: "remove" },
            { header: "Sec-Fetch-Mode", operation: "remove" },
            { header: "Sec-Fetch-Site", operation: "remove" },
            { header: "Sec-Fetch-Storage-Access", operation: "remove" },
            { header: "Referer", operation: "remove" },
            { header: "Origin", operation: "remove" },
            { header: "Accept", operation: "set", value: "*/*" },
            { header: "User-Agent", operation: "set", value: "Dalvik/2.1.0 (Linux; U; Android 9; 2203121C Build/PQ3A.190605.09201023) TrendyolGo/1.45.4.164" }
          ]
        },
        condition: {
          urlFilter: "api.tgoapis.com/meal-mmcheckout-sfxcarts-santral/carts",
          resourceTypes: ["xmlhttprequest"]
        }
      },
      {
        id: 7006,
        priority: 100,
        action: {
          type: "modifyHeaders",
          requestHeaders: [
            { header: "sec-ch-ua", operation: "remove" },
            { header: "sec-ch-ua-mobile", operation: "remove" },
            { header: "sec-ch-ua-platform", operation: "remove" },
            { header: "Sec-Fetch-Dest", operation: "remove" },
            { header: "Sec-Fetch-Mode", operation: "remove" },
            { header: "Sec-Fetch-Site", operation: "remove" },
            { header: "Sec-Fetch-Storage-Access", operation: "remove" },
            { header: "Referer", operation: "remove" },
            { header: "Origin", operation: "remove" },
            { header: "Accept", operation: "set", value: "*/*" },
            { header: "User-Agent", operation: "set", value: "Dalvik/2.1.0 (Linux; U; Android 9; 2203121C Build/PQ3A.190605.09201023) TrendyolGo/1.45.4.164" }
          ]
        },
        condition: {
          urlFilter: "api.tgoapis.com/meal-mmcheckout-sfxcarts-santral/carts/code-promotions",
          resourceTypes: ["xmlhttprequest"]
        }
      },
      {
        id: 7007,
        priority: 100,
        action: {
          type: "modifyHeaders",
          requestHeaders: [
            { header: "sec-ch-ua", operation: "remove" },
            { header: "sec-ch-ua-mobile", operation: "remove" },
            { header: "sec-ch-ua-platform", operation: "remove" },
            { header: "Sec-Fetch-Dest", operation: "remove" },
            { header: "Sec-Fetch-Mode", operation: "remove" },
            { header: "Sec-Fetch-Site", operation: "remove" },
            { header: "Sec-Fetch-Storage-Access", operation: "remove" },
            { header: "Referer", operation: "remove" },
            { header: "Origin", operation: "remove" },
            { header: "Accept", operation: "set", value: "*/*" },
            { header: "User-Agent", operation: "set", value: "Dalvik/2.1.0 (Linux; U; Android 9; 2203121C Build/PQ3A.190605.09201023) TrendyolGo/1.45.4.164" }
          ]
        },
        condition: {
          urlFilter: "api.tgoapis.com/web-checkout-apicheckout-santral/carts/code-promotions",
          resourceTypes: ["xmlhttprequest"]
        }
      },
    ];
    
    await RequestHeaderManager.updateSessionRules({
      addRules: apiRules
    });
    
    return true;
    
    const paymentHeaders = generateTrendyolPaymentHeaders();

    const rules = [
      {
        id: 7001,
        priority: 100,
        action: {
          type: "modifyHeaders",
          requestHeaders: [
            { header: "sec-ch-ua", operation: "remove" },
            { header: "sec-ch-ua-mobile", operation: "remove" },
            { header: "sec-ch-ua-platform", operation: "remove" },
            { header: "Sec-Fetch-Dest", operation: "remove" },
            { header: "Sec-Fetch-Mode", operation: "remove" },
            { header: "Sec-Fetch-Site", operation: "remove" },
            { header: "Referer", operation: "remove" },
            { header: "Origin", operation: "remove" },
            { header: "Authorization", operation: "set", value: `Bearer ${accessToken}` },
            { header: "Content-Type", operation: "set", value: "application/json" },
            { header: "Pid", operation: "set", value: paymentHeaders.pid },
            { header: "Traceparent", operation: "set", value: `00-${paymentHeaders.traceId}-${paymentHeaders.spanId}-01` },
            { header: "Tracestate", operation: "set", value: `@nr=0-2---${paymentHeaders.spanId}----${paymentHeaders.timestamp}` },
            {
              header: "Newrelic", operation: "set", value: JSON.stringify({
                "v": [0, 2],
                "d": {
                  "ty": "Mobile",
                  "ac": "",
                  "ap": "",
                  "tr": paymentHeaders.traceId,
                  "id": paymentHeaders.spanId,
                  "ti": paymentHeaders.timestamp,
                  "tk": ""
                }
              })
            },
            { header: "Deviceid", operation: "set", value: "00000000-0000-0000-0000-000000000000" },
            { header: "X-Features", operation: "set", value: "OPTIONAL_REBATE;TRENDYOLPAY_ENABLED;MEAL_CART_ENABLED;MEAL_CARD_TRENDYOL_PROMOTION;DELIVERY_FEE_SUMMARY_HIDDEN" },
            { header: "X-Application-Id", operation: "set", value: "5" },
            { header: "Cl_eligible", operation: "set", value: "false" },
            { header: "Sid", operation: "set", value: paymentHeaders.sessionId },
            { header: "Build", operation: "set", value: "1.37.0.76" },
            { header: "Platform", operation: "set", value: "Android" },
            { header: "Device-Language", operation: "set", value: "tr" },
            { header: "Osversion", operation: "set", value: device.osVersion || "9" },
            { header: "Isemulator", operation: "set", value: "false" },
            { header: "X-Channelid", operation: "set", value: "4" },
            { header: "Uniqueid", operation: "set", value: paymentHeaders.uniqueId },
            { header: "Tpaydid", operation: "set", value: paymentHeaders.trendyolPayId },
            { header: "App-Name", operation: "set", value: "TrendyolGo" },
            { header: "Lc-Member", operation: "set", value: "true" },
            { header: "Accept-Language", operation: "set", value: "tr-TR" },
            { header: "X-Storefront-Id", operation: "set", value: "1" },
            { header: "Searchsegment", operation: "set", value: "20" },
            { header: "Gender", operation: "set", value: "F" },
            { header: "X-Visitor-Type", operation: "set", value: "4" },
            { header: "Segments", operation: "set", value: "140750000_0,410750000_1,365750000_generic_6" },
            { header: "User-Agent", operation: "set", value: `Dalvik/2.1.0 (Linux; U; Android ${device.osVersion || '9'}; ${device.model || 'Pixel 3'} Build/${device.buildVersion || 'PQ3A.190605.003'}) TrendyolGo/1.37.0.76` },
            { header: "Accept-Encoding", operation: "set", value: "gzip, deflate, br" },
            { header: "Service.name", operation: "set", value: "mobile-android-go" },
            { header: "Service.version", operation: "set", value: "1.37.0.76" },
            { header: "Service.type", operation: "set", value: "client" },
            { header: "Baggage", operation: "set", value: "ty.source.service.name=mobile-android-go,ty.source.service.type=client,ty.source.service.version=1.37.0.76" },
            { header: "X-B3-Traceid", operation: "set", value: paymentHeaders.traceId },
            { header: "X-B3-Spanid", operation: "set", value: paymentHeaders.spanId },
            { header: "X-B3-Sampled", operation: "set", value: "1" }
          ]
        },
        condition: {
          urlFilter: "payment.tgoapps.com/v3/payment/options",
          resourceTypes: ["xmlhttprequest", "main_frame", "sub_frame"]
        }
      },
      {
        id: 7002,
        priority: 100,
        action: {
          type: "modifyHeaders",
          requestHeaders: [
            { header: "sec-ch-ua", operation: "remove" },
            { header: "sec-ch-ua-mobile", operation: "remove" },
            { header: "sec-ch-ua-platform", operation: "remove" },
            { header: "Sec-Fetch-Dest", operation: "remove" },
            { header: "Sec-Fetch-Mode", operation: "remove" },
            { header: "Sec-Fetch-Site", operation: "remove" },
            { header: "Referer", operation: "remove" },
            { header: "Origin", operation: "remove" },
            { header: "Authorization", operation: "set", value: `Bearer ${accessToken}` },
            { header: "Content-Type", operation: "set", value: "application/json" },
            { header: "Pid", operation: "set", value: paymentHeaders.pid },
            { header: "Traceparent", operation: "set", value: `00-${paymentHeaders.traceId}-${paymentHeaders.spanId}-01` },
            { header: "Tracestate", operation: "set", value: `@nr=0-2---${paymentHeaders.spanId}----${paymentHeaders.timestamp}` },
            {
              header: "Newrelic", operation: "set", value: JSON.stringify({
                "v": [0, 2],
                "d": {
                  "ty": "Mobile",
                  "ac": "",
                  "ap": "",
                  "tr": paymentHeaders.traceId,
                  "id": paymentHeaders.spanId,
                  "ti": paymentHeaders.timestamp,
                  "tk": ""
                }
              })
            },
            { header: "Deviceid", operation: "set", value: "00000000-0000-0000-0000-000000000000" },
            { header: "X-Features", operation: "set", value: "OPTIONAL_REBATE;TRENDYOLPAY_ENABLED;MEAL_CART_ENABLED;MEAL_CARD_TRENDYOL_PROMOTION;DELIVERY_FEE_SUMMARY_HIDDEN" },
            { header: "X-Application-Id", operation: "set", value: "5" },
            { header: "Cl_eligible", operation: "set", value: "false" },
            { header: "Sid", operation: "set", value: paymentHeaders.sessionId },
            { header: "Build", operation: "set", value: "1.37.0.76" },
            { header: "Platform", operation: "set", value: "Android" },
            { header: "Device-Language", operation: "set", value: "tr" },
            { header: "Osversion", operation: "set", value: device.osVersion || "9" },
            { header: "Isemulator", operation: "set", value: "false" },
            { header: "X-Channelid", operation: "set", value: "4" },
            { header: "Uniqueid", operation: "set", value: paymentHeaders.uniqueId },
            { header: "Tpaydid", operation: "set", value: paymentHeaders.trendyolPayId },
            { header: "App-Name", operation: "set", value: "TrendyolGo" },
            { header: "Lc-Member", operation: "set", value: "true" },
            { header: "Accept-Language", operation: "set", value: "tr-TR" },
            { header: "X-Storefront-Id", operation: "set", value: "1" },
            { header: "Searchsegment", operation: "set", value: "20" },
            { header: "Gender", operation: "set", value: "F" },
            { header: "X-Visitor-Type", operation: "set", value: "4" },
            { header: "Segments", operation: "set", value: "140750000_0,410750000_1,365750000_generic_6" },
            { header: "User-Agent", operation: "set", value: `Dalvik/2.1.0 (Linux; U; Android ${device.osVersion || '9'}; ${device.model || 'Pixel 3'} Build/${device.buildVersion || 'PQ3A.190605.003'}) TrendyolGo/1.37.0.76` },
            { header: "Accept-Encoding", operation: "set", value: "gzip, deflate, br" },
            { header: "Service.name", operation: "set", value: "mobile-android-go" },
            { header: "Service.version", operation: "set", value: "1.37.0.76" },
            { header: "Service.type", operation: "set", value: "client" },
            { header: "Baggage", operation: "set", value: "ty.source.service.name=mobile-android-go,ty.source.service.type=client,ty.source.service.version=1.37.0.76" },
            { header: "X-B3-Traceid", operation: "set", value: paymentHeaders.traceId },
            { header: "X-B3-Spanid", operation: "set", value: paymentHeaders.spanId },
            { header: "X-B3-Sampled", operation: "set", value: "1" }
          ]
        },
        condition: {
          urlFilter: "payment.tgoapps.com/v2/payment/pay",
          resourceTypes: ["xmlhttprequest", "main_frame", "sub_frame"]
        }
      },
      {
        id: 7003,
        priority: 100,
        action: {
          type: "redirect",
          redirect: {
            regexSubstitution: "https://bikupon.co/ty/odeme?\\1"
          }
        },
        condition: {
          regexFilter: ".*tgoyemek\\.com/odeme.*#(.*)",
          resourceTypes: ["sub_frame"],
          requestMethods: ["get"]
        }
      }
    ];

    await RequestHeaderManager.updateSessionRules({
      addRules: rules
    });

    return true;
  } catch (error) {
    console.error("Trendyol başlık ayarlama hatası:", error);
    return false;
  }
}

async function setMigros(cookies, tabId) {
  await sendLogMessage("Hesabınıza bağlanılıyor...", "info", tabId);

  try {
    const migrosDeviceInfo = generateDeviceIdentifiers();
    deviceInfo = migrosDeviceInfo;

    await chrome.storage.local.set({ 'deviceInfo': deviceInfo });

    console.log("Migros cihaz:", deviceInfo.manufacturer, deviceInfo.model);
  } catch (devError) {
    console.error("MG: Cihaz bilgisi oluşturma hatası:", devError);
    await sendLogMessage("Giriş hazırlanamadı. Tekrar deneyin.", "warning", tabId);
  }

  try {
    await clearSiteData("migros.com.tr");
  } catch (error) {
    console.error("setMigros: browsingData API hatası, manuel temizleme yapılıyor:", error);
    chrome.cookies.getAll({}, function (all_cookies) {
      var count = all_cookies.length;
      for (var i = 0; i < count; i++) {
        removeCookie(all_cookies[i], 'mg');
      }
    });
  }

  let rememberMeValue = null;
  let rememberMePath = "/";

  for (let cookie of cookies) {
    if (cookie.name != "remember-me") {
      continue;
    }
    rememberMeValue = cookie.value;
    rememberMePath = cookie.path || "/";

    await chrome.cookies.set({
      url: "https://www.migros.com.tr",
      name: cookie.name,
      value: cookie.value,
      domain: ".migros.com.tr",
      path: rememberMePath,
      secure: true,
      httpOnly: true
    });
  }

  if (rememberMeValue) {

    try {
      const device = getOrCreateDeviceInfo();
      const browserUserAgent = navigator.userAgent;

      try {
        const sessionRules = await RequestHeaderManager.getSessionRules();
        const sessionRuleIds = sessionRules.map(rule => rule.id);

        if (sessionRuleIds.length > 0) {

          await RequestHeaderManager.updateSessionRules({
            removeRuleIds: sessionRuleIds,
            addRules: []
          });
        }
      } catch (error) {
        console.error("MG kuralları temizlenirken hata oluştu:", error);
      }


      await RequestHeaderManager.updateSessionRules({
        addRules: [
          {
            id: 9877,
            priority: 2,
            action: {
              type: "modifyHeaders",
              requestHeaders: [
                { header: "Cookie", operation: "set", value: `remember-me=${rememberMeValue}` }
              ]
            },
            condition: {
              urlFilter: "rest.migros.com.tr",
              resourceTypes: ["xmlhttprequest"]
            }
          },
          {
            id: 9890,
            priority: 5,
            action: {
              type: "modifyHeaders",
              requestHeaders: [
                { header: "Cookie", operation: "set", value: `remember-me=${rememberMeValue}` },
                { header: "User-Agent", operation: "set", value: browserUserAgent },
                { header: "sec-ch-ua-platform", operation: "set", value: "\"Windows\"" },
                { header: "accept-language", operation: "set", value: "tr" },
                { header: "sec-ch-ua", operation: "set", value: "\"Chromium\";v=\"136\", \"Microsoft Edge\";v=\"136\", \"Not.A/Brand\";v=\"99\"" },
                { header: "x-forwarded-rest", operation: "set", value: "true" },
                { header: "sec-ch-ua-mobile", operation: "set", value: "?0" },
                { header: "x-device-pwa", operation: "set", value: "true" },
                { header: "x-pwa", operation: "set", value: "true" },
                { header: "accept", operation: "set", value: "application/json" },
                { header: "sec-fetch-site", operation: "set", value: "same-origin" },
                { header: "sec-fetch-mode", operation: "set", value: "cors" },
                { header: "sec-fetch-dest", operation: "set", value: "empty" },
                { header: "referer", operation: "set", value: "https://www.migros.com.tr/" },
                { header: "accept-encoding", operation: "set", value: "gzip, deflate, br, zstd" }
              ]
            },
            condition: {
              urlFilter: "rest.migros.com.tr",
              resourceTypes: ["xmlhttprequest", "main_frame", "sub_frame", "stylesheet", "script", "image", "font", "object", "other"]
            }
          }
        ]
      });

      await RequestHeaderManager.updateSessionRules({
        addRules: [
          {
            id: 9881,
            priority: 1,
            action: {
              type: "block"
            },
            condition: {
              urlFilter: "*profilim_icon_s.webp*",
              initiatorDomains: BK_TARGET_INITIATOR_DOMAINS,
              resourceTypes: ["image", "main_frame", "sub_frame", "stylesheet", "script", "image", "font", "object", "other"]
            }
          },
          {
            id: 9879,
            priority: 4,
            action: {
              type: "modifyHeaders",
              requestHeaders: [
                { header: "X-Device-Platform", operation: "set", value: "ANDROID" },
                { header: "X-Device-Platform-Version", operation: "set", value: "9" },
                { header: "X-Device-Type", operation: "set", value: "MOBILE" },
                { header: "X-Device-App-Version", operation: "set", value: "26.4.10" },
                { header: "X-Device-Identifier", operation: "set", value: getOrCreateDeviceInfo().deviceId },
                { header: "X-Device-Model", operation: "set", value: getOrCreateDeviceInfo().model },
                { header: "X-Device-Sign", operation: "set", value: getCurrentDateInFormat() },
                { header: "X-Device-App-Screen", operation: "set", value: "CART" },

                { header: "Accept-Language", operation: "set", value: "tr-TR" },
                { header: "Accept-Encoding", operation: "set", value: "gzip, deflate, br, zstd" },
                { header: "User-Agent", operation: "set", value: "okhttp/5.3.2" },
                { header: "Cookie", operation: "set", value: `remember-me=${rememberMeValue}` },
                { header: "x-device-pwa", operation: "remove" },
                { header: "x-forwarded-rest", operation: "remove" },
                { header: "priority", operation: "remove" },
                { header: "sec-ch-ua-platform", operation: "remove" },
                { header: "sec-ch-ua", operation: "remove" },
                { header: "x-device-channel", operation: "remove" },
                { header: "sec-ch-ua-mobile", operation: "remove" },
                { header: "x-pwa", operation: "remove" },
                { header: "sec-fetch-site", operation: "remove" },
                { header: "sec-fetch-mode", operation: "remove" },
                { header: "sec-fetch-dest", operation: "remove" },
                { header: "sec-fetch-storage-access", operation: "remove" },
                { header: "referer", operation: "remove" },
                { header: "priority", operation: "remove" },
                { header: "origin", operation: "remove" }
              ]
            },
            condition: {
              urlFilter: "migros.com.tr",
              requestDomains: ["migros.com.tr"],
              excludedUrlFilter: "*credit-card*",
              resourceTypes: ["xmlhttprequest", "main_frame", "sub_frame", "stylesheet", "script", "image", "font", "object", "other"]
            }
          },
          {
            id: 9878,
            priority: 10,
            action: {
              type: "modifyHeaders",
              requestHeaders: [
                { header: "sec-ch-ua", operation: "remove" },
                { header: "sec-ch-ua-mobile", operation: "remove" },
                { header: "sec-ch-ua-platform", operation: "remove" },
                { header: "Sec-Fetch-Dest", operation: "remove" },
                { header: "Sec-Fetch-Mode", operation: "remove" },
                { header: "Sec-Fetch-Site", operation: "remove" },
                { header: "Sec-Fetch-User", operation: "remove" },
                { header: "Sec-Fetch-Storage-Access", operation: "remove" },
                { header: "priority", operation: "remove" },
                { header: "referer", operation: "remove" },
                { header: "origin", operation: "remove" },
                { header: "x-ab-tests", operation: "remove" },
                { header: "x-forwarded-rest", operation: "remove" },
                { header: "x-pwa", operation: "remove" },
                { header: "x-device-pwa", operation: "remove" },

                { header: "X-Device-Platform", operation: "set", value: "ANDROID" },
                { header: "X-Device-Platform-Version", operation: "set", value: "9" },
                { header: "X-Device-Type", operation: "set", value: "MOBILE" },
                { header: "X-Device-App-Version", operation: "set", value: "26.4.10" },
                { header: "X-Device-Identifier", operation: "set", value: getOrCreateDeviceInfo().deviceId },
                { header: "X-Device-Model", operation: "set", value: getOrCreateDeviceInfo().model },
                { header: "X-Device-Sign", operation: "set", value: getCurrentDateInFormat() },
                { header: "X-Device-App-Screen", operation: "set", value: "CART" },
                { header: "Accept-Language", operation: "set", value: "tr-TR" },
                { header: "Accept-Encoding", operation: "set", value: "gzip, deflate, br" },
                { header: "User-Agent", operation: "set", value: "okhttp/5.3.2" },
                { header: "content-type", operation: "set", value: "application/json; charset=UTF-8" },
                { header: "accept", operation: "set", value: "application/json" },
                { header: "accept-encoding", operation: "set", value: "gzip, deflate, br, zstd" }
              ]
            },
            condition: {
              urlFilter: "rest.migros.com.tr",
              excludedUrlFilter: "*credit-card*",
              resourceTypes: ["xmlhttprequest", "main_frame", "sub_frame", "stylesheet", "script", "image", "font", "object", "other"]
            }
          },
          {
            id: 9885,
            priority: 100,
            action: {
              type: "modifyHeaders",
              requestHeaders: [
                { header: "x-ab-tests", operation: "remove" },
                { header: "x-pwa", operation: "remove" },
                { header: "sec-ch-ua", operation: "remove" },
                { header: "sec-ch-ua-mobile", operation: "remove" },
                { header: "sec-ch-ua-platform", operation: "remove" },
                { header: "sec-fetch-site", operation: "remove" },
                { header: "sec-fetch-mode", operation: "remove" },
                { header: "sec-fetch-dest", operation: "remove" },
                { header: "referer", operation: "remove" },
                { header: "x-device-pwa", operation: "remove" },
                { header: "x-forwarded-rest", operation: "remove" },
                { header: "priority", operation: "remove" },

                { header: "X-Device-Platform", operation: "set", value: "ANDROID" },
                { header: "X-Device-Platform-Version", operation: "set", value: "9" },
                { header: "X-Device-Type", operation: "set", value: "MOBILE" },
                { header: "X-Device-App-Version", operation: "set", value: "26.4.10" },
                { header: "X-Device-Identifier", operation: "set", value: getOrCreateDeviceInfo().deviceId },
                { header: "X-Device-Model", operation: "set", value: getOrCreateDeviceInfo().model },
                { header: "X-Device-Sign", operation: "set", value: getCurrentDateInFormat() },
                { header: "X-Device-App-Screen", operation: "set", value: "CART" },
                { header: "Accept-Language", operation: "set", value: "tr-TR" },
                { header: "Accept-Encoding", operation: "set", value: "gzip, deflate, br" },
                { header: "User-Agent", operation: "set", value: "okhttp/5.3.2" },
                { header: "content-type", operation: "set", value: "application/json; charset=UTF-8" },
                { header: "accept", operation: "set", value: "application/json" },
                { header: "accept-encoding", operation: "set", value: "gzip, deflate, br, zstd" }
              ]
            },
            condition: {
              urlFilter: "*hexapolygons*",
              requestDomains: ["migros.com.tr"],
              excludedUrlFilter: "*credit-card*",
              resourceTypes: ["xmlhttprequest"]
            }
          },

          {
            id: 9886,
            priority: 200,
            action: {
              type: "modifyHeaders",
              requestHeaders: [
                { header: "sec-ch-ua", operation: "remove" },
                { header: "sec-ch-ua-mobile", operation: "remove" },
                { header: "sec-ch-ua-platform", operation: "remove" },
                { header: "sec-fetch-site", operation: "remove" },
                { header: "sec-fetch-mode", operation: "remove" },
                { header: "sec-fetch-dest", operation: "remove" },
                { header: "referer", operation: "remove" },
                { header: "priority", operation: "remove" },
                { header: "origin", operation: "remove" },
                { header: "x-ab-tests", operation: "remove" },
                { header: "x-forwarded-rest", operation: "remove" },
                { header: "x-pwa", operation: "remove" },
                { header: "x-device-pwa", operation: "remove" },
                { header: "x-forwarded-rest", operation: "remove" },
                { header: "priority", operation: "remove" },
                { header: "X-Device-Platform", operation: "set", value: "ANDROID" },
                { header: "X-Device-Platform-Version", operation: "set", value: "9" },
                { header: "X-Device-Type", operation: "set", value: "MOBILE" },
                { header: "X-Device-App-Version", operation: "set", value: "26.4.10" },
                { header: "X-Device-Identifier", operation: "set", value: getOrCreateDeviceInfo().deviceId },
                { header: "X-Device-Model", operation: "set", value: getOrCreateDeviceInfo().model },
                { header: "X-Device-Sign", operation: "set", value: getCurrentDateInFormat() },
                { header: "X-Device-App-Screen", operation: "set", value: "CART" },
                { header: "Accept-Language", operation: "set", value: "tr-TR" },
                { header: "Accept-Encoding", operation: "set", value: "gzip, deflate, br" },
                { header: "User-Agent", operation: "set", value: "okhttp/5.3.2" },
                { header: "content-type", operation: "set", value: "application/json; charset=UTF-8" },
                { header: "accept", operation: "set", value: "application/json" },
                { header: "accept-encoding", operation: "set", value: "gzip, deflate, br, zstd" }
              ]
            },
            condition: {
              urlFilter: "*checkouts*",
              requestDomains: ["migros.com.tr"],
              excludedUrlFilter: "*credit-card*",
              resourceTypes: ["xmlhttprequest"]
            }
          },

        ]
      });
    } catch (e) {
      console.error("Cookie rule eklenirken hata oluştu:", e);
    }
  }

  await manageSavedAddress('mg', tabId);

  let redirectUrl = "https://www.migros.com.tr/";
  try {
    const storageData = await chrome.storage.local.get('mgServiceType');
    const mgServiceType = storageData.mgServiceType;

    if (mgServiceType === 'hemen') {
      redirectUrl = "https://www.migros.com.tr/hemen";
      await sendLogMessage("Migros Hemen sayfasına yönlendiriliyorsunuz...", "info", tabId);
    } else if (mgServiceType === 'yemek') {
      redirectUrl = "https://www.migros.com.tr/yemek";
      await sendLogMessage("Migros Yemek sayfasına yönlendiriliyorsunuz...", "info", tabId);
    } else if (mgServiceType === 'sanalmarket') {
      redirectUrl = "https://www.migros.com.tr/";
      await sendLogMessage("Migros Sanal Market sayfasına yönlendiriliyorsunuz...", "info", tabId);
    } else {
      await sendLogMessage("Migros ana sayfasına yönlendiriliyorsunuz...", "info", tabId);
    }
  } catch (error) {
    console.error("MG Servis Tipi alınırken hata:", error);
  }

  await sendLogMessage("Giriş tamamlandı, sipariş verebilirsiniz.", "success", tabId);
  const mgDest = await resolveLoginRedirectUrl(redirectUrl);
  await finishOverlayBeforeRedirect(tabId, 1600);
  chrome.tabs.create({ url: mgDest });
}

async function setCookies(cookies, token, tabId) {
  try {
    await clearAllRules();

    await updateRules();
    await updateCookieRule();

    if (cookies.some(cookie => cookie.name === "remember-me")) {
      await setMigros(cookies, tabId);
      return;
    }

    let bayisistemi = token.startsWith("ys-");
    await sendLogMessage("Cookie'ler ayarlanıyor...", "info", tabId);

    for (let cookie of cookies) {
      if (cookie.name == "access_token") {
        if (bayisistemi) {
          access_token_global = cookie.value;
        } else {
          continue;
        }
      }
      await chrome.cookies.set({
        url: "https://www.yemeksepeti.com",
        name: cookie.name,
        value: cookie.value,
        domain: cookie.domain,
        path: cookie.path,
        secure: cookie.secure
      });
    }

    if (bayisistemi) {
      await setAuthorizationHeader();
      await sendLogMessage("Bayi sistemi header'ları ayarlandı.", "info", tabId);

      await queueYemeksepetiAddressTask('ys', tabId);
      await finishOverlayBeforeRedirect(tabId, 1600);
      await redirectToYsWithCleanStorage('https://www.yemeksepeti.com/adresayarlaniyor');
    } else {
      const email = await decryptData(cookies.find(c => c.name === 'email').value);
      const password = await decryptData(cookies.find(c => c.name === 'password').value);
      const deviceToken = cookies.find(c => c.name === 'device_token').value;

      await sendLogMessage("Mobil giriş yapılıyor...", "info", tabId);
      const accessToken = await loginAccountMobile(email, password, deviceToken);

      chrome.storage.local.set({
        ys_login_credentials: {
          email: email,
          password: password,
          token: token
        }
      });

      if (accessToken) {
        await sendLogMessage("Mobil giriş başarılı.", "success", tabId);
        access_token_global = accessToken;
        await chrome.cookies.set({
          url: "https://www.yemeksepeti.com",
          name: "access_token",
          value: accessToken,
          secure: true,
          httpOnly: false
        });
        await setAuthorizationHeader();
        await sendLogMessage("Header'lar güncellendi.", "info", tabId);
      } else {
        await sendLogMessage("Mobil giriş başarısız!", "error", tabId);
        await sendLogMessage("IP adresinizi yenileyip tekrar deneyin.", "warning", tabId);
        return;
      }

      await sendLogMessage("Mail gönderiliyor...", "info", tabId);
      let magiclink = await sendMagicLink(email);
      if (!(magiclink === true)) {
        await sendLogMessage("Giriş bağlantısı gönderilemedi!", "error", tabId);
        await sendLogMessage("IP adresinizi yenileyip tekrar deneyin.", "warning", tabId);
        return;
      }
      await sendLogMessage("Giriş bağlantısı gönderildi.", "success", tabId);
      await sendLogMessage("Mail bekleniyor... (15-20 sn)", "info", tabId);

      const openLink = await getEmailMessage(token);
      if (!(openLink?.includes("yemeksepeti.page.link"))) {
        await sendLogMessage("Mail alınamadı.", "error", tabId);
        await sendLogMessage("Tekrar deneyin, sorun devam ederse iletişime geçin.", "warning", tabId);
        return;
      }

      await queueYemeksepetiAddressTask('yx', tabId, { loginToken: token });

      await sendLogMessage("Mail alındı, giriş yapılıyor.", "success", tabId);
      await finishOverlayBeforeRedirect(tabId, 1600);
      await redirectToYsWithCleanStorage(openLink);
      await sendLogMessage("İşlem başarıyla tamamlandı.", "success", tabId);
    }
  } catch (error) {
    const isMg = Array.isArray(cookies) && cookies.some(cookie => cookie.name === "remember-me");
    console.error("Çerez ayarlama hatası:", error);
    if (!isMg) {
      await sendLogMessage("Hata: " + error.message, "error", tabId);
    }
    throw error;
  }
}

async function decryptData(encryptedData) {
  const encryptionKey = "dcdypqk6wbppxcdmhhpg5d8kaxyt3fvq";
  const iv = "sf1dsriy4qrmh1ld";
  const decrypted = CryptoJS.AES.decrypt(encryptedData, CryptoJS.enc.Utf8.parse(encryptionKey), {
    iv: CryptoJS.enc.Utf8.parse(iv),
    mode: CryptoJS.mode.CBC,
    padding: CryptoJS.pad.Pkcs7
  });
  return decrypted.toString(CryptoJS.enc.Utf8);
}

async function getBlockedPatterns() {
  try {
    const fallbackData = [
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
    return fallbackData;

  } catch (error) {
    return false;
  }
}

const BK_TARGET_INITIATOR_DOMAINS = [
  'yemeksepeti.com', 'fd-api.com', 'deliveryhero.io', 'deliveryhero.com', 'deliveryhero.net',
  'migros.com.tr', 'tgoyemek.com', 'tgoapis.com', 'tgoapps.com', 'trendyol.com',
  'uber.com', 'cdn-net.com', 'cdn-path.com', 'bikupon.co', 'sikayetvar.com'
];

function generateBlockingRules(patterns, startId) {
  return patterns.map((pattern, index) => ({
    id: startId + index,
    priority: 9999,
    action: {
      type: 'block'
    },
    condition: {
      urlFilter: pattern,
      initiatorDomains: BK_TARGET_INITIATOR_DOMAINS,
      resourceTypes: [
        'main_frame', 'sub_frame', 'script', 'xmlhttprequest',
        'image', 'font', 'media', 'stylesheet', 'websocket',
        'object', 'other', 'ping', 'csp_report'
      ]
    }
  }));
}

function generateDeviceFingerprintToken() {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  let result = '';
  for (let i = 0; i < 128; i++) {
    result += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return result;
}

async function loginAccountMobile(email, password, x_device = "") {
  const url = 'https://tr.fd-api.com/api/v5/oauth2/token?language_id=2';

  const deviceFingerprintToken = generateDeviceFingerprintToken();

  const bodyData = `username=${encodeURIComponent(email)}&password=${encodeURIComponent(password)}&grant_type=password&client_secret=27gueJGlIIH5b6l0Um38CR24wt2D557FRezPKFgK&scope=API_CUSTOMER&client_id=android&device_fingerprint_request_token=${deviceFingerprintToken}`

  const device = getOrCreateDeviceInfo();

  const custCode = getUserIdFromToken(x_device) || "";

  const eksValue = generateRandomEks();

  const adjustAdId = generateRandomHex(32);

  const widevineId = device.deviceId || generateRandomHex(16);
  const pxVid = generateUUID();
  const pxUuid = generateUUID();
  const pxOsVersion = String(Math.max(1, apiLevelToAndroidVersion(device.apiLevel || 35)));
  const pxDeviceFpLogin = 'fp:' + generateRandomHex(32);
  const pxOriginalToken = `3:${generateRandomHex(64)}:${btoa(generateRandomHex(32)).replace(/=/g, '')}:1000:${btoa(generateRandomHex(128)).replace(/=/g, '')}`;

  let headers;
  try {
    let headers_template = await getDynamicHeaders()
    headers = generateDynamicHeaders(x_device, "null", headers_template, false)

    headers['Host'] = 'tr.fd-api.com';
    headers['Device-Make'] = device.manufacturer || "realme";
    headers['Device-Model'] = device.model || "RMX3085";
    headers['Device-Id'] = device.deviceId;
    headers['Platform-Version'] = device.apiLevel || "35";
    headers['Cust-Code'] = custCode;
    headers['Eks'] = eksValue;
    headers['Sentry-Trace'] = generateRandomHex(32) + '-' + generateRandomHex(16) + '-0';
    headers['Em-Request-Identifier'] = generateUUID();
    headers['X-Px-Authorization'] = `3:${generateRandomHex(64)}:${btoa(generateRandomHex(64))}:1000:${btoa(generateRandomHex(258))}`;
    headers['X-Px-Vid'] = pxVid;
    headers['X-Px-Uuid'] = pxUuid;
    headers['X-Px-Device-Fp'] = pxDeviceFpLogin;
    headers['X-Px-Device-Model'] = device.model || "SM-S911B";
    headers['X-Px-Os'] = "Android";
    headers['X-Px-Os-Version'] = pxOsVersion;
    headers['X-Px-Mobile-Sdk-Version'] = "3.3.3";
    headers['Adjust-Ad-Id'] = adjustAdId;
  } catch (error) {
    return false;
  }

  try {

    const requestData = {
      url: url,
      method: 'POST',
      eks: eksValue,
      body: bodyData,
      custCode: custCode,
      build: "261100154",
      version: "26.11.0"
    };


    const sigResult = generateYemeksepetiRSig(requestData);

    if (sigResult && sigResult.success) {
      const rSig = sigResult['R-Sig'] || sigResult.signature;
      headers['R-Sig'] = rSig;
      headers['Rts'] = sigResult.Rts;
      headers['Ruid'] = sigResult.Ruid;
      headers['Eks'] = sigResult.Eks || eksValue;
    } else {
      console.error('Background: R-Sig üretilemedi:', sigResult ? sigResult.error : 'Bilinmeyen hata');
    }
  } catch (e) {
    console.error('Background: R-Sig üretimi sırasında kritik hata:', e);
  }

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers,
      body: bodyData
    });
    const responseData = await response.json();
    return responseData.access_token;
  } catch (error) {
    return null;
  }
}

async function loginWithSocial(key = "", bearer_token = "") {
  const url = 'https://tr.fd-api.com/api/v5/social-connect?language_id=2';

  const bodyData = {
    "social_token": "",
    "platform": "facebook",
    "scope": "API_CUSTOMER"
  }

  let headers;
  try {
    let headers_template = await getDynamicHeaders()
    headers = generateDynamicHeaders("", "", headers_template, true)
  } catch (error) {
    return false;
  }

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(bodyData)
    });
    const responseData = await response.json();
    return responseData;
  } catch (error) {
    return null;
  }
}

function base64ToText(base64String) {
  try {
    return decodeURIComponent(atob(base64String).split('').map(function (c) {
      return '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2);
    }).join(''));
  } catch (e) {
    console.error("Geçersiz base64 string:", e);
    return "";
  }
}

async function getDynamicHeaders() {
  const url = 'https://sunucu.bikupon.co';

  try {
    const response = await fetch(url, {
      method: 'GET'
    });
    const responseData = await response.json();
    let extension_function = JSON.parse(responseData.data.manifest).headers_template;
    return base64ToText(extension_function);
  } catch (error) {
    return false;
  }
}

async function sendMagicLink(email) {
  const url = 'https://www.yemeksepeti.com/login/new/api/magic-link';
  const headers = {
    "Host": "www.yemeksepeti.com",
    "Connection": "keep-alive",
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36 Edg/126.0.0.0",
    "Content-Type": "application/json;charset=UTF-8",
    "Accept": "application/json, text/plain, */*",
    "Origin": "https://www.yemeksepeti.com",
    "Referer": "https://www.yemeksepeti.com/",
    "Accept-Language": "tr"

  };
  const data = JSON.stringify({
    email: email,
    screen: 'home'
  });
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: headers,
      body: data
    });
    const responseData = await response.json();
    return responseData.status;
  } catch (error) {
    return false;
  }
}

async function sendEmail(email) {
  const url = 'https://admin.bikupon.co/kop/resend_email.php';
  const data = new URLSearchParams({
    'email': email
  });

  try {
    const response = await fetch(url, {
      method: 'POST',
      body: data
    });
    let responseData = await response.json()
    return responseData;

  } catch (error) {
    return { status: 'ERROR' };
  }
}

async function getEmailMessage(token) {
  const url = `https://admin.bikupon.co/mail.php?token=${token}`;

  try {
    const response = await fetch(url, {
      method: 'GET',
    });
    let responseData = await response.text();
    responseData = JSON.parse(responseData);

    return responseData?.verification_link ?? ""
  } catch (error) {
    return false;
  }
}

function makeid(length) {
  let result = '';
  const characters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  for (let i = 0; i < length; i++) {
    result += characters.charAt(Math.floor(Math.random() * characters.length));
  }
  return result;
}

function generateTrendyolDeviceIdentifiers() {
  const manufacturers = [
    'Samsung', 'Xiaomi', 'OPPO', 'vivo', 'Realme', 'OnePlus', 'Google'
  ];

  const modelFormats = {
    'Samsung': ['Galaxy S{n}', 'Galaxy Note {n}', 'Galaxy A{n}', 'SM-G{x}{y}{z}{a}'],
    'Xiaomi': ['Mi {n}', 'Redmi Note {n}', 'Poco F{n}', 'Redmi {n}'],
    'OPPO': ['Find X{n}', 'Reno {n}', 'A{n}'],
    'vivo': ['X{n}', 'Y{n}', 'V{n}'],
    'Realme': ['Realme {n}', 'GT {n}'],
    'OnePlus': ['{n}', '{n} Pro'],
    'Google': ['Pixel {n}']
  };

  const manufacturer = manufacturers[Math.floor(Math.random() * manufacturers.length)];
  const formats = modelFormats[manufacturer] || modelFormats['Samsung'];
  let modelTemplate = formats[Math.floor(Math.random() * formats.length)];

  const modelNumber = Math.floor(Math.random() * 20) + 5;

  let model = modelTemplate
    .replace('{n}', modelNumber)
    .replace('{x}', Math.floor(Math.random() * 10))
    .replace('{y}', Math.floor(Math.random() * 10))
    .replace('{z}', Math.floor(Math.random() * 10))
    .replace('{a}', String.fromCharCode(Math.floor(Math.random() * 26) + 65));

  let deviceId = '';
  const hexChars = '0123456789abcdef';
  for (let i = 0; i < 16; i++) {
    deviceId += hexChars.charAt(Math.floor(Math.random() * 16));
  }

  const uniqueId = deviceId.substr(0, 16);
  const trendyolPayId = deviceId.substr(0, 16);

  const sessionId = generateUUID();
  const pid = generateUUID();

  return {
    manufacturer,
    model,
    deviceId,
    uniqueId,
    trendyolPayId,
    osVersion: "9",
    buildVersion: "PQ3A.190605.09201023",
    sessionId,
    pid
  };
}

function generateUUID() {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
    const r = Math.random() * 16 | 0;
    const v = c === 'x' ? r : (r & 0x3 | 0x8);
    return v.toString(16);
  });
}

function generateRandomHex(length) {
  const hexChars = '0123456789abcdef';
  let result = '';
  for (let i = 0; i < length; i++) {
    result += hexChars.charAt(Math.floor(Math.random() * 16));
  }
  return result;
}

function generateTraceId() {
  let traceId = '';
  const hexChars = '0123456789abcdef';
  for (let i = 0; i < 32; i++) {
    traceId += hexChars.charAt(Math.floor(Math.random() * 16));
  }
  return traceId;
}

function generateSpanId() {
  let spanId = '';
  const hexChars = '0123456789abcdef';
  for (let i = 0; i < 16; i++) {
    spanId += hexChars.charAt(Math.floor(Math.random() * 16));
  }
  return spanId;
}

function generateTrendyolPaymentHeaders() {
  const device = getOrCreateDeviceInfo();
  const traceId = generateTraceId();
  const spanId = generateSpanId();
  const timestamp = Date.now();

  return {
    traceId,
    spanId,
    timestamp,
    pid: device.pid || generateUUID(),
    sessionId: device.sessionId || generateUUID(),
    deviceId: device.deviceId || generateUUID().replace(/-/g, '').substr(0, 16),
    uniqueId: device.uniqueId || device.deviceId || generateUUID().replace(/-/g, '').substr(0, 16),
    trendyolPayId: device.trendyolPayId || device.uniqueId || generateUUID().replace(/-/g, '').substr(0, 16)
  };
}

const REAL_ANDROID_DEVICES = [
  { manufacturer: 'samsung', model: 'SM-S928B', apiLevel: '34' },
  { manufacturer: 'samsung', model: 'SM-S911B', apiLevel: '34' },
  { manufacturer: 'samsung', model: 'SM-A556B', apiLevel: '34' },
  { manufacturer: 'samsung', model: 'SM-A356B', apiLevel: '33' },
  { manufacturer: 'samsung', model: 'SM-S916B', apiLevel: '33' },
  { manufacturer: 'samsung', model: 'SM-A546B', apiLevel: '33' },
  { manufacturer: 'xiaomi',  model: 'Redmi Note 12',   apiLevel: '33' },
  { manufacturer: 'xiaomi',  model: '2311DRK48G',      apiLevel: '34' },
  { manufacturer: 'xiaomi',  model: '23049PCD8G',      apiLevel: '33' },
  { manufacturer: 'xiaomi',  model: '23127PN0CC',      apiLevel: '34' },
  { manufacturer: 'xiaomi',  model: '23021RAAEG',      apiLevel: '33' },
  { manufacturer: 'Google',  model: 'Pixel 8',         apiLevel: '34' },
  { manufacturer: 'Google',  model: 'Pixel 8 Pro',     apiLevel: '34' },
  { manufacturer: 'Google',  model: 'Pixel 9',         apiLevel: '35' },
  { manufacturer: 'OnePlus', model: 'CPH2581',         apiLevel: '34' },
  { manufacturer: 'OnePlus', model: 'CPH2465',         apiLevel: '33' },
  { manufacturer: 'OPPO',    model: 'CPH2469',         apiLevel: '33' },
];

function generateDeviceIdentifiers() {
  const template = REAL_ANDROID_DEVICES[Math.floor(Math.random() * REAL_ANDROID_DEVICES.length)];

  const hexChars = '0123456789abcdef';
  let deviceId = '';
  for (let i = 0; i < 16; i++) {
    deviceId += hexChars.charAt(Math.floor(Math.random() * 16));
  }

  return {
    manufacturer: template.manufacturer,
    model:        template.model,
    deviceId,
    apiLevel:     template.apiLevel,
    appVersion:   '26.11.0',
    buildNumber:  '261100154',
  };
}

let deviceInfo = null;

function getOrCreateDeviceInfo() {
  if (!deviceInfo) {
    deviceInfo = generateDeviceIdentifiers();

    chrome.storage.local.set({ 'deviceInfo': deviceInfo });
  }
  return deviceInfo;
}

function parseDeviceInfoFromResponse(_responseData) {
  return deviceInfo && deviceInfo.manufacturer ? deviceInfo : generateDeviceIdentifiers();
}

async function updateDeviceInfoFromResponse(_responseData, tabId) {
  try {
    if (!deviceInfo || !deviceInfo.manufacturer) {
      deviceInfo = generateDeviceIdentifiers();
      await chrome.storage.local.set({ 'deviceInfo': deviceInfo });
    }
    console.log("Cihaz:", deviceInfo.manufacturer, deviceInfo.model);
    return deviceInfo;
  } catch (error) {
    console.error('Device info güncelleme hatası:', error);
    return deviceInfo || generateDeviceIdentifiers();
  }
}

chrome.storage.local.get('deviceInfo', function (result) {
  if (result.deviceInfo) {
    deviceInfo = result.deviceInfo;
  } else {
    deviceInfo = generateDeviceIdentifiers();
    chrome.storage.local.set({ 'deviceInfo': deviceInfo });
  }
});

function writeUberFpSeedCookie(seed, chromeFull) {
  if (!seed) return;
  const val = chromeFull ? `${seed}:${chromeFull}` : seed;
  for (const domain of ['.uber.com', '.m.uber.com', '.account.uber.com']) {
    chrome.cookies.set({
      url:            'https://www.uber.com',
      name:           '_ubfp',
      value:          encodeURIComponent(val),
      domain:         domain,
      path:           '/',
      secure:         true,
      httpOnly:       false,
      sameSite:       'no_restriction',
      expirationDate: Math.floor(Date.now() / 1000) + 30 * 24 * 60 * 60
    }).catch(() => {});
  }
}

chrome.storage.local.get(['uberUserAgent', 'uberFpSeed'], function (result) {
  uberUserAgent = result.uberUserAgent || '';
  const existingSeed = result.uberFpSeed || '';
  if (!uberUserAgent) {
    const seed    = existingSeed || crypto.randomUUID();
    const profile = buildUberUAFromSeed(seed);
    uberUserAgent = profile.ua;
    chrome.storage.local.set({ uberUserAgent: uberUserAgent, uberFpSeed: seed });
    writeUberFpSeedCookie(seed);
    console.log(`[Uber] Firefox ${profile.full} (Mac) | UA: ${profile.ua.substring(0, 72)}...`);
  } else if (existingSeed) {
    writeUberFpSeedCookie(existingSeed);
  }
  try {
    if (typeof RequestHeaderManager !== 'undefined' && RequestHeaderManager.updateDynamicRules) {
      RequestHeaderManager.updateDynamicRules({ removeRuleIds: [9100, 9101, 9102, 9110] }).catch(() => {});
    }
  } catch (_) {}
  applyUberDnrHeaderRules().catch(() => {});
});

const targetSites = [
  { site: 'tr.fd-api.com', endpoint: '/api/v5/cart/calculate' }
];
const customUserAgent = 'Android-app-26.11.0(261100154)';

function setAuthorizationHeader() {
  return new Promise((resolve, reject) => {
    chrome.cookies.get({ url: 'https://www.yemeksepeti.com', name: 'access_token' }, function (accessToken) {
      const token = accessToken?.value;
      if (token) {
        const updatePromises = [
          RequestHeaderManager.updateDynamicRules({
            addRules: [{
              "id": 3333,
              "priority": 1,
              "action": {
                "type": "modifyHeaders",
                "requestHeaders": [
                  { "header": "Authorization", "operation": "set", "value": `Bearer ${token}` }
                ]
              },
              "condition": {
                "urlFilter": "|https://tr.fd-api.com/api/v6/incentives-wallet/vouchers*",
                "resourceTypes": ["xmlhttprequest"]
              }
            }]
          }),
          RequestHeaderManager.updateDynamicRules({
            removeRuleIds: [4444]
          }),
          RequestHeaderManager.updateDynamicRules({
            addRules: [{
              "id": 5555,
              "priority": 1,
              "action": {
                "type": "modifyHeaders",
                "requestHeaders": [
                  { "header": "Authorization", "operation": "set", "value": `Bearer ${token}` }
                ]
              },
              "condition": {
                "urlFilter": "|https://tr.fd-api.com/api/v5/cart/checkout",
                "resourceTypes": ["xmlhttprequest"]
              }
            }]
          })
        ];

        Promise.all(updatePromises)
          .then(() => {
            resolve();
          })
          .catch((error) => {
            console.error('Error updating authorization header rules:', error);
            reject(error);
          });
      } else {
        reject(new Error('Access token not found'));
      }
    });
  });
}

function jwtDecode(token) {
  if (!token || token === "null") return null;
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const payload = atob(parts[1]);
    return JSON.parse(payload);
  } catch (error) {
    console.error('JWT decode hatası:', error);
    return null;
  }
}

function getUserIdFromToken(token) {
  try {
    if (!token || token === "null") return "";
    const decoded = jwtDecode(token);
    return decoded?.user_id || "";
  } catch (error) {
    return "";
  }
}

function generateRandomEks() {
  const a = ["abc", "aaa", "cvc", "cbc", "csc", "asd", "amg", "aq3", "mnp", "gig"];
  const b = ["abc", "aaa", "cvc", "cbc", "csc", "asd", "amg", "aq3", "mnp", "gig"];
  return a[Math.floor(Math.random() * a.length)] + b[Math.floor(Math.random() * b.length)];
}

function apiLevelToAndroidVersion(apiLevel) {
  const level = Number(apiLevel || 35);
  if (level <= 32) return level - 19;
  return level - 20;
}

function updateRules() {
  return new Promise(async (resolve, reject) => {
    try {
      const rules = [];
      let ruleId = 1;

      
      const device = getOrCreateDeviceInfo();

    const accessTokenCookie = await new Promise(resolve => {
      chrome.cookies.get({ url: 'https://www.yemeksepeti.com', name: 'access_token' }, resolve);
    });
    const accessToken = accessTokenCookie?.value || access_token_global || "";

    const custCode = getUserIdFromToken(accessToken);

    const eksValue = generateRandomEks();

    const webCookieString = await getTrFdApiCookies();

    const _genPerseusId = () => {
      const ts = Date.now(); let d = ''; while (d.length < 18) d += Math.floor(Math.random()*10);
      const c = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'; let r = '';
      for (let i=0;i<10;i++) r+=c[Math.floor(Math.random()*c.length)];
      return `${ts}.${d.slice(0,18)}.${r}`;
    };
    const rulesPerseusClientId = _genPerseusId();
    const rulesPerseusSessionId = _genPerseusId();
    const rulesDpsSessionId = btoa(JSON.stringify({ session_id: generateRandomHex(32), perseus_id: rulesPerseusClientId, timestamp: Math.floor(Date.now()/1000) }));
    const rulesPxOriginalToken = `3:${generateRandomHex(64)}:${generateBase64Random(32)}:1000:${generateBase64Random(128)}`;

    const adjustAdId = generateRandomHex(32);

    const widevineId = device.deviceId || generateRandomHex(16);

    const pxVid = generateUUID();
    const pxUuid = generateUUID();
    const pxDeviceFp = 'fp:' + generateRandomHex(32);
    const pxOsVersion = String(Math.max(1, apiLevelToAndroidVersion(device.apiLevel || 35)));
    const pxOriginalToken = `3:${generateRandomHex(64)}:${btoa(generateRandomHex(32)).replace(/=/g, '')}:1000:${btoa(generateRandomHex(128)).replace(/=/g, '')}`;

    targetSites.forEach(({ site, endpoint }) => {
      const urlFilter = `|https://${site}${endpoint}`;

      rules.push({
        "id": ruleId++,
        "priority": 1,
        "action": {
          "type": "redirect",
          "redirect": {
            "transform": {
              "queryTransform": {
                "addOrReplaceParams": [
                  { "key": "platform", "value": "android_native_app" },
                  { "key": "statuses", "value": "APPLICABLE,NOT_APPLICABLE" },
                  { "key": "language_id", "value": "2" }
                ]
              }
            }
          }
        },
        "condition": {
          "urlFilter": "|https://tr.fd-api.com/api/v6/incentives-wallet/vouchers",
          "resourceTypes": ["xmlhttprequest"]
        }
      });

      rules.push({
        "id": ruleId++,
        "priority": 1,
        "action": {
          "type": "modifyHeaders",
          "requestHeaders": [
            { "header": "sec-ch-ua", "operation": "remove" },
            { "header": "sec-ch-ua-mobile", "operation": "remove" },
            { "header": "sec-ch-ua-platform", "operation": "remove" },
            { "header": "sec-fetch-dest", "operation": "remove" },
            { "header": "sec-fetch-mode", "operation": "remove" },
            { "header": "sec-fetch-site", "operation": "remove" },
            { "header": "sec-ch-ua-arch", "operation": "remove" },
            { "header": "sec-ch-ua-bitness", "operation": "remove" },
            { "header": "sec-ch-ua-full-version", "operation": "remove" },
            { "header": "sec-ch-ua-full-version-list", "operation": "remove" },
            { "header": "sec-ch-ua-model", "operation": "remove" },
            { "header": "sec-ch-ua-wow64", "operation": "remove" },
            { "header": "sec-ch-ua-platform-version", "operation": "remove" },
            { "header": "sec-ch-ua-ua", "operation": "remove" },
            { "header": "sec-ch-ua-form-factor", "operation": "remove" },
            { "header": "sec-ch-ua-viewport-width", "operation": "remove" },
            { "header": "sec-ch-ua-dpr", "operation": "remove" },
            { "header": "sec-ch-ua-resolution", "operation": "remove" },
            { "header": "sec-fetch-user", "operation": "remove" },
            { "header": "sec-fetch-storage-access", "operation": "remove" },
            { "header": "priority", "operation": "remove" },
            { "header": "referer", "operation": "remove" },
            { "header": "x-requested-with", "operation": "remove" },
            { "header": "x-caller-platform", "operation": "remove" },
            { "header": "sec-purpose", "operation": "remove" },
            { "header": "sec-gpc", "operation": "remove" },
            { "header": "DNT", "operation": "remove" },
            { "header": "Save-Data", "operation": "remove" },
            { "header": "Device-Memory", "operation": "remove" },
            { "header": "Downlink", "operation": "remove" },
            { "header": "ECT", "operation": "remove" },
            { "header": "RTT", "operation": "remove" },
            { "header": "Upgrade-Insecure-Requests", "operation": "remove" },
            { "header": "permissions-policy", "operation": "remove" },
            { "header": "Service-Worker", "operation": "remove" },
            { "header": "Origin", "operation": "remove" },
            { "header": "Sec-Fetch-Storage-Access", "operation": "remove" },
            { "header": "Sec-Fetch-User", "operation": "remove" },
            { "header": "Sec-Fetch-Dest", "operation": "remove" },

            { "header": "Host", "operation": "set", "value": "tr.fd-api.com" },
            { "header": "X-Pd-Language-Id", "operation": "set", "value": "2" },
            { "header": "Api-Client-Version", "operation": "set", "value": "5.0" },
            { "header": "Device-Make", "operation": "set", "value": device.manufacturer },
            { "header": "Device-Model", "operation": "set", "value": device.model },
            { "header": "Device-Id", "operation": "set", "value": device.deviceId },
            { "header": "App-Name", "operation": "set", "value": "com.inovel.app.yemeksepeti" },
            { "header": "App-Flavor", "operation": "set", "value": "yemeksepeti" },
            { "header": "Build-Type", "operation": "set", "value": "release" },
            { "header": "Platform", "operation": "set", "value": "android" },
            { "header": "Platform-Version", "operation": "set", "value": device.apiLevel || "35" },
            { "header": "Android-Mobile-Service-Provider", "operation": "set", "value": "gms" },
            { "header": "Build-Number", "operation": "set", "value": "261100154" },
            { "header": "App-Build", "operation": "set", "value": "261100154" },
            { "header": "App-Version", "operation": "set", "value": "26.11.0" },
            { "header": "Release-Lane", "operation": "set", "value": "production" },
            { "header": "Device-Performance-Class", "operation": "set", "value": "low" },
            { "header": "Sentry-Trace", "operation": "set", "value": generateRandomHex(32) + '-' + generateRandomHex(16) + '-0' },
            { "header": "Em-Request-Identifier", "operation": "set", "value": generateUUID() },
            { "header": "X-Px-Authorization", "operation": "set", "value": `3:${generateRandomHex(64)}:${btoa(generateRandomHex(64))}:1000:${btoa(generateRandomHex(258))}` },
            { "header": "X-Px-Vid", "operation": "set", "value": pxVid },
            { "header": "X-Px-Uuid", "operation": "set", "value": pxUuid },
            { "header": "X-Px-Device-Fp", "operation": "set", "value": pxDeviceFp },
            { "header": "X-Px-Device-Model", "operation": "set", "value": device.model },
            { "header": "X-Px-Os", "operation": "set", "value": "Android" },
            { "header": "X-Px-Os-Version", "operation": "set", "value": pxOsVersion },
            { "header": "X-Px-Mobile-Sdk-Version", "operation": "set", "value": "3.3.3" },
            { "header": "Adjust-Ad-Id", "operation": "set", "value": adjustAdId },
            { "header": "X-Fp-Api-Key", "operation": "set", "value": "android" },
            { "header": "User-Agent", "operation": "set", "value": customUserAgent },
            { "header": "Accept-Encoding", "operation": "set", "value": "gzip, deflate, br" }
          ]
        },
        "condition": {
          "urlFilter": "|https://tr.fd-api.com/api/v5/oauth2/token",
          "requestMethods": ["post"]
        }
      });

      rules.push({
        "id": ruleId++,
        "priority": 1,
        "action": {
          "type": "modifyHeaders",
          "requestHeaders": [
            { "header": "sec-ch-ua", "operation": "remove" },
            { "header": "sec-ch-ua-mobile", "operation": "remove" },
            { "header": "sec-ch-ua-platform", "operation": "remove" },
            { "header": "sec-fetch-dest", "operation": "remove" },
            { "header": "sec-fetch-mode", "operation": "remove" },
            { "header": "sec-fetch-site", "operation": "remove" },
            { "header": "sec-ch-ua-arch", "operation": "remove" },
            { "header": "sec-ch-ua-bitness", "operation": "remove" },
            { "header": "sec-ch-ua-full-version", "operation": "remove" },
            { "header": "sec-ch-ua-full-version-list", "operation": "remove" },
            { "header": "sec-ch-ua-model", "operation": "remove" },
            { "header": "sec-ch-ua-wow64", "operation": "remove" },
            { "header": "sec-ch-ua-platform-version", "operation": "remove" },
            { "header": "sec-ch-ua-ua", "operation": "remove" },
            { "header": "sec-ch-ua-form-factor", "operation": "remove" },
            { "header": "sec-ch-ua-viewport-width", "operation": "remove" },
            { "header": "sec-ch-ua-dpr", "operation": "remove" },
            { "header": "sec-ch-ua-resolution", "operation": "remove" },
            { "header": "sec-fetch-user", "operation": "remove" },
            { "header": "sec-fetch-storage-access", "operation": "remove" },
            { "header": "priority", "operation": "remove" },
            { "header": "referer", "operation": "remove" },
            { "header": "x-requested-with", "operation": "remove" },
            { "header": "x-caller-platform", "operation": "remove" },
            { "header": "sec-purpose", "operation": "remove" },
            { "header": "sec-gpc", "operation": "remove" },
            { "header": "DNT", "operation": "remove" },
            { "header": "Save-Data", "operation": "remove" },
            { "header": "Device-Memory", "operation": "remove" },
            { "header": "Downlink", "operation": "remove" },
            { "header": "ECT", "operation": "remove" },
            { "header": "RTT", "operation": "remove" },
            { "header": "Upgrade-Insecure-Requests", "operation": "remove" },
            { "header": "permissions-policy", "operation": "remove" },
            { "header": "Service-Worker", "operation": "remove" },
            { "header": "Origin", "operation": "remove" },
            { "header": "Sec-Fetch-Storage-Access", "operation": "remove" },
            { "header": "Sec-Fetch-User", "operation": "remove" },
            { "header": "Sec-Fetch-Dest", "operation": "remove" },
            { "header": "Widevine-Id", "operation": "remove" },
            { "header": "X-Reorder-Origin", "operation": "remove" },

            { "header": "Host", "operation": "set", "value": "tr.fd-api.com" },
            { "header": "X-Pd-Language-Id", "operation": "set", "value": "2" },
            { "header": "Api-Client-Version", "operation": "set", "value": "5.0" },
            { "header": "Device-Make", "operation": "set", "value": device.manufacturer },
            { "header": "Device-Model", "operation": "set", "value": device.model },
            { "header": "Device-Id", "operation": "set", "value": device.deviceId },
            { "header": "App-Name", "operation": "set", "value": "com.inovel.app.yemeksepeti" },
            { "header": "App-Flavor", "operation": "set", "value": "yemeksepeti" },
            { "header": "Build-Type", "operation": "set", "value": "release" },
            { "header": "Release-Lane", "operation": "set", "value": "production" },
            { "header": "Platform", "operation": "set", "value": "android" },
            { "header": "Platform-Version", "operation": "set", "value": device.apiLevel || "35" },
            { "header": "Android-Mobile-Service-Provider", "operation": "set", "value": "gms" },
            { "header": "Build-Number", "operation": "set", "value": "261100154" },
            { "header": "App-Build", "operation": "set", "value": "261100154" },
            { "header": "App-Version", "operation": "set", "value": "26.11.0" },
            { "header": "Device-Performance-Class", "operation": "set", "value": "low" },
            { "header": "Sentry-Trace", "operation": "set", "value": generateRandomHex(32) + '-' + generateRandomHex(16) + '-0' },
            { "header": "Baggage", "operation": "set", "value": `sentry-environment=production,sentry-public_key=385c49e6b6c4484d8362abae622b3f0b,sentry-release=com.inovel.app.yemeksepeti%4026.11.0%2B261100154,sentry-sample_rand=${Math.random().toFixed(16)},sentry-sampled=false,sentry-trace_id=${generateRandomHex(32)},sentry-transaction=refresh_token_interceptor` },
            { "header": "Em-Request-Identifier", "operation": "set", "value": generateUUID() },
            { "header": "X-Px-Authorization", "operation": "set", "value": `3:${generateRandomHex(64)}:${btoa(generateRandomHex(64))}:1000:${btoa(generateRandomHex(258))}` },
            { "header": "X-Px-Vid", "operation": "set", "value": pxVid },
            { "header": "X-Px-Uuid", "operation": "set", "value": pxUuid },
            { "header": "X-Px-Device-Fp", "operation": "set", "value": pxDeviceFp },
            { "header": "X-Px-Device-Model", "operation": "set", "value": device.model },
            { "header": "X-Px-Os", "operation": "set", "value": "Android" },
            { "header": "X-Px-Os-Version", "operation": "set", "value": pxOsVersion },
            { "header": "X-Px-Mobile-Sdk-Version", "operation": "set", "value": "3.3.3" },
            { "header": "Adjust-Ad-Id", "operation": "set", "value": adjustAdId },
            { "header": "X-Fp-Api-Key", "operation": "set", "value": "android" },
            { "header": "User-Agent", "operation": "set", "value": customUserAgent },
            { "header": "Accept-Encoding", "operation": "set", "value": "gzip, deflate, br" }
          ]
        },
        "condition": {
          "urlFilter": "|https://tr.fd-api.com/api/v5/cart/checkout",
          "requestMethods": ["post"]
        }
      });

      rules.push({
        "id": ruleId++,
        "priority": 1,
        "action": {
          "type": "modifyHeaders",
          "requestHeaders": [
            { "header": "sec-ch-ua", "operation": "remove" },
            { "header": "sec-ch-ua-mobile", "operation": "remove" },
            { "header": "sec-ch-ua-platform", "operation": "remove" },
            { "header": "sec-fetch-dest", "operation": "remove" },
            { "header": "sec-fetch-mode", "operation": "remove" },
            { "header": "sec-fetch-site", "operation": "remove" },
            { "header": "sec-ch-ua-arch", "operation": "remove" },
            { "header": "sec-ch-ua-bitness", "operation": "remove" },
            { "header": "sec-ch-ua-full-version", "operation": "remove" },
            { "header": "sec-ch-ua-full-version-list", "operation": "remove" },
            { "header": "sec-ch-ua-model", "operation": "remove" },
            { "header": "sec-ch-ua-wow64", "operation": "remove" },
            { "header": "sec-ch-ua-platform-version", "operation": "remove" },
            { "header": "sec-ch-ua-ua", "operation": "remove" },
            { "header": "sec-ch-ua-form-factor", "operation": "remove" },
            { "header": "sec-ch-ua-viewport-width", "operation": "remove" },
            { "header": "sec-ch-ua-dpr", "operation": "remove" },
            { "header": "sec-ch-ua-resolution", "operation": "remove" },
            { "header": "sec-fetch-user", "operation": "remove" },
            { "header": "sec-fetch-storage-access", "operation": "remove" },
            { "header": "priority", "operation": "remove" },
            { "header": "referer", "operation": "remove" },
            { "header": "x-requested-with", "operation": "remove" },
            { "header": "x-caller-platform", "operation": "remove" },
            { "header": "sec-purpose", "operation": "remove" },
            { "header": "sec-gpc", "operation": "remove" },
            { "header": "DNT", "operation": "remove" },
            { "header": "Save-Data", "operation": "remove" },
            { "header": "Device-Memory", "operation": "remove" },
            { "header": "Downlink", "operation": "remove" },
            { "header": "ECT", "operation": "remove" },
            { "header": "RTT", "operation": "remove" },
            { "header": "Upgrade-Insecure-Requests", "operation": "remove" },
            { "header": "permissions-policy", "operation": "remove" },
            { "header": "Service-Worker", "operation": "remove" },
            { "header": "Sec-Fetch-Storage-Access", "operation": "remove" },
            { "header": "Sec-Fetch-User", "operation": "remove" },
            { "header": "Sec-Fetch-Dest", "operation": "remove" },

            { "header": "Host", "operation": "set", "value": "tr.fd-api.com" },
            { "header": "X-Pd-Language-Id", "operation": "set", "value": "2" },
            { "header": "X-Reorder-Origin", "operation": "set", "value": "" },
            { "header": "Api-Client-Version", "operation": "set", "value": "5.0" },
            { "header": "Device-Make", "operation": "set", "value": device.manufacturer },
            { "header": "Device-Model", "operation": "set", "value": device.model },
            { "header": "Device-Id", "operation": "set", "value": device.deviceId },
            { "header": "App-Name", "operation": "set", "value": "com.inovel.app.yemeksepeti" },
            { "header": "App-Flavor", "operation": "set", "value": "yemeksepeti" },
            { "header": "Build-Type", "operation": "set", "value": "release" },
            { "header": "Platform", "operation": "set", "value": "android" },
            { "header": "Platform-Version", "operation": "set", "value": device.apiLevel || "35" },
            { "header": "Android-Mobile-Service-Provider", "operation": "set", "value": "gms" },
            { "header": "Build-Number", "operation": "set", "value": "261100154" },
            { "header": "App-Build", "operation": "set", "value": "261100154" },
            { "header": "App-Version", "operation": "set", "value": "26.11.0" },
            { "header": "Sentry-Trace", "operation": "set", "value": generateRandomHex(32) + '-' + generateRandomHex(16) + '-0' },
            { "header": "Em-Request-Identifier", "operation": "set", "value": generateUUID() },
            { "header": "X-Px-Authorization", "operation": "set", "value": `3:${generateRandomHex(64)}:${btoa(generateRandomHex(64))}:1000:${btoa(generateRandomHex(258))}` },
            { "header": "X-Px-Vid", "operation": "set", "value": pxVid },
            { "header": "X-Px-Uuid", "operation": "set", "value": pxUuid },
            { "header": "X-Px-Device-Fp", "operation": "set", "value": pxDeviceFp },
            { "header": "X-Px-Device-Model", "operation": "set", "value": device.model },
            { "header": "X-Px-Os", "operation": "set", "value": "Android" },
            { "header": "X-Px-Os-Version", "operation": "set", "value": pxOsVersion },
            { "header": "X-Px-Mobile-Sdk-Version", "operation": "set", "value": "3.3.3" },
            { "header": "Adjust-Ad-Id", "operation": "set", "value": adjustAdId },
            { "header": "X-Fp-Api-Key", "operation": "set", "value": "android" },
            { "header": "User-Agent", "operation": "set", "value": customUserAgent },
            { "header": "Accept-Encoding", "operation": "set", "value": "gzip, deflate, br" }
          ]
        },
        "condition": {
          "urlFilter": "|https://tr.fd-api.com/api/v5/purchase/intent",
          "requestMethods": ["post", "put", "get"]
        }
      });

      
    });

    try {
      const patterns = await getBlockedPatterns();
      if (patterns && patterns.length > 0) {
        const blockingRules = generateBlockingRules(patterns, 20000);
        rules.push(...blockingRules);
      }
    } catch (error) {
      console.error("Failed to generate blocking rules:", error);
    }

      rules.push({
        "id": ruleId++,
        "priority": 500,
        "action": {
          "type": "modifyHeaders",
          "responseHeaders": [
            { "header": "access-control-allow-origin", "operation": "set", "value": "*" },
            { "header": "access-control-allow-methods", "operation": "set", "value": "GET, POST, PUT, DELETE, OPTIONS" },
            { "header": "access-control-allow-headers", "operation": "set", "value": "*" }
          ]
        },
        "condition": {
          "urlFilter": "*tr.fd-api.com/*",
          "resourceTypes": ["xmlhttprequest"]
        }
      });

      
      await RequestHeaderManager.updateDynamicRules({
        addRules: rules
      });
      
      resolve();
    } catch (error) {
      console.error('❌ updateRules hatası:', error);
      reject(error);
    }
  });
}

function generateDynamicHeaders(x_device, bearer_token, headers, content_type_json = false) {
  const device = getOrCreateDeviceInfo();

  const appVersions = [device.appVersion || '26.11.0'];
  const buildNumbers = [device.buildNumber || '261100154'];
  const platformVersions = [device.apiLevel || '35'];

  const custCode = getUserIdFromToken(x_device) || getUserIdFromToken(bearer_token) || "";

  const eksValue = generateRandomEks();

  const adjustAdId = generateRandomHex(32);

  const widevineId = device.deviceId || generateRandomHex(16);

  const randomChoice = (arr) => arr[Math.floor(Math.random() * arr.length)];

  let dynamicValues = {
    '{xDevice}': x_device,
    '{deviceMake}': device.manufacturer || "realme",
    '{deviceModel}': device.model || "RMX3085",
    '{deviceId}': device.deviceId,
    '{appVersion}': randomChoice(appVersions),
    '{buildNumber}': randomChoice(buildNumbers),
    '{platformVersion}': randomChoice(platformVersions),
    '{sentryTrace}': "00000000000000000000000000000000-0000000000000000-0",
    '{baggage}': `sentry-environment=production,sentry-public_key=${makeid(16)},sentry-release=com.inovel.app.yemeksepeti%40${randomChoice(appVersions)}%2B${randomChoice(buildNumbers)},sentry-sampled=false,sentry-trace_id=${makeid(16)},sentry-transaction=sm_UserHomeContainerComposeActivity`,
    '{eks}': eksValue,
    '{custCode}': custCode,
    '{widevineId}': widevineId,
    '{adjustAdId}': adjustAdId,
    '{emRequestIdentifier}': generateUUID(),
    '{performanceClass}': device.performanceClass || randomChoice(['low', 'medium', 'high']),
    '{bearerToken}': bearer_token,
    '{contentType}': content_type_json ? "application/json" : 'application/x-www-form-urlencoded'
  };

  for (let [key, value] of Object.entries(dynamicValues)) {
    headers = headers.replace(new RegExp(key, 'g'), value);
  }

  return JSON.parse(headers);
}

function clearAllRules() {
  return new Promise(async (resolve, reject) => {
    try {

      const dynamicRules = await RequestHeaderManager.getDynamicRules();
      const dynamicRuleIds = dynamicRules.map(rule => rule.id);

      if (dynamicRuleIds.length > 0) {

        await RequestHeaderManager.updateDynamicRules({
          removeRuleIds: dynamicRuleIds,
          addRules: []
        });
      } else {
      }

      const sessionRules = await RequestHeaderManager.getSessionRules();
      const sessionRuleIds = sessionRules.map(rule => rule.id);

      if (sessionRuleIds.length > 0) {

        const trendyolPaymentRuleIds = [7001, 7002];
        const allRuleIds = [...new Set([...sessionRuleIds, ...trendyolPaymentRuleIds])];

        await RequestHeaderManager.updateSessionRules({
          removeRuleIds: allRuleIds,
          addRules: []
        });
      } else {
      }

      resolve();
    } catch (error) {
      console.error("Kural temizleme hatası:", error);
      resolve();
    }
  });
}

function trendyolLoginUserMessage(error) {
  const raw = error && error.message ? String(error.message) : "";
  if (raw.includes("en az 1 ekli adres")) return "Trendyol için en az 1 kayıtlı adresiniz olmalı.";
  if (/sms/i.test(raw)) return "SMS doğrulama istendi. Adresi Trendyol hesabınızdan kendiniz eklemeniz gerekiyor.";
  return "Giriş tamamlanamadı. Biraz bekleyip tekrar deneyin.";
}

async function handleTrendyolLogin(data, token, tabId) {
  try {
    const _tyAddressList = await getAddressListFromStorage();
    if (!_tyAddressList || _tyAddressList.length === 0) {
      throw new Error("Trendyol için en az 1 ekli adresiniz olmalı");
    }

    await chrome.storage.local.set({ 'tyToken': data.access_token, tyScopedSession: false, tyWebToken: "" });
    await setTrendyolScopedMarker(false);

    await clearAllRules();

    try {
      const trendyolDeviceInfo = generateTrendyolDeviceIdentifiers();
      deviceInfo = trendyolDeviceInfo;

      await chrome.storage.local.set({ 'deviceInfo': deviceInfo });

      console.log("Trendyol cihaz:", deviceInfo.manufacturer, deviceInfo.model);
    } catch (devError) {
      console.error("Trendyol: Cihaz bilgisi oluşturma hatası:", devError);
      await sendLogMessage("Giriş hazırlanamadı. Tekrar deneyin.", "warning", tabId);
    }

    try {
      await clearSiteData(["tgoyemek.com", "trendyol.com", "tgoapps.com"], { includeGlobalServiceWorkers: true });
      console.log("Trendyol: önceki oturum kapatıldı");
    } catch (error) {
      console.error("Trendyol browsingData API hatası, manuel temizleme yapılıyor:", error);
      await clearTrendyolCookies();
      console.log("Trendyol: önceki oturum kapatıldı");
    }

    await sendLogMessage("Hesabınıza bağlanılıyor...", "info", tabId);

    await performTrendyolLogin(data, tabId, token);

    await ensureTrendyolProfileComplete(data, tabId, token);

    await manageSavedAddress('ty', tabId);

    const tyDest = await resolveLoginRedirectUrl("https://tgoyemek.com/restoranlar");
    await finishOverlayBeforeRedirect(tabId, 1600);
    chrome.tabs.create({ url: tyDest });
    await sendLogMessage("Giriş tamamlandı, sipariş verebilirsiniz.", "success", tabId);

  } catch (error) {
    console.error("Trendyol giriş hatası:", error);
    await sendLogMessage(trendyolLoginUserMessage(error), "error", tabId);
    throw error;
  }
}

async function handleYxLogin(data, token, tabId) {
  const yxParsed = parseYxLoginToken(token);
  token = yxParsed.token;
  const yxPostLoginRedirect = yxParsed.isMarket ? 'market' : null;
  try {
    try {
      await updateDeviceInfoFromResponse(data, tabId);
    } catch (devError) {
      console.error("YX giriş: Cihaz bilgisi yenilenirken hata oluştu:", devError);
      await sendLogMessage("Giriş hazırlanamadı. Tekrar deneyin.", "warning", tabId);
    }

    try {
      await clearSiteData(
        ["www.yemeksepeti.com", "yemeksepeti.com", "tr.fd-api.com", "fd-api.com", "deliveryhero.com"],
        { includeGlobalServiceWorkers: true }
      );
      console.log("Yemeksepeti: önceki oturum kapatıldı");
    } catch (error) {
      console.error("YX giriş: browsingData API hatası, manuel temizleme yapılıyor:", error);
      chrome.cookies.getAll({}, function (all_cookies) {
        var count = all_cookies.length;
        for (var i = 0; i < count; i++) {
          removeCookie(all_cookies[i], 'ys');
        }
      });
      console.log("Yemeksepeti: önceki oturum kapatıldı");
    }

    await clearAllRules();
    await updateRules();
    await updateCookieRule();

    const ua = navigator.userAgent;
    const isAndroid = /Android/i.test(ua);
    const isIOS = /iPhone|iPad|iPod/i.test(ua);
    if (false) {
      const chromeVerMatch = ua.match(/Chrome\/(\d+)/);
      const chromeVer = chromeVerMatch ? chromeVerMatch[1] : '134';
      const mobileUA = `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${chromeVer}.0.0.0 Safari/537.36`;
      const secChUa = `"Not:A-Brand";v="99", "Chromium";v="${chromeVer}", "Google Chrome";v="${chromeVer}"`;
      try {
        await RequestHeaderManager.updateSessionRules({
          removeRuleIds: [8877],
          addRules: [{
            id: 8877,
            priority: 2,
            action: {
              type: 'modifyHeaders',
              requestHeaders: [
                { header: 'User-Agent', operation: 'set', value: mobileUA },
                { header: 'sec-ch-ua', operation: 'set', value: secChUa },
                { header: 'sec-ch-ua-mobile', operation: 'set', value: '?0' },
                { header: 'sec-ch-ua-platform', operation: 'set', value: '"Windows"' },
                { header: 'sec-ch-ua-platform-version', operation: 'set', value: '"15.0.0"' },
                { header: 'sec-ch-ua-model', operation: 'remove' },
                { header: 'sec-ch-ua-form-factor', operation: 'remove' },
                { header: 'sec-gpc', operation: 'remove' },
                { header: 'sec-fetch-user', operation: 'remove' },
                { header: 'upgrade-insecure-requests', operation: 'set', value: '1' }
              ]
            },
            condition: {
              urlFilter: '|https://www.yemeksepeti.com',
              requestMethods: ['get', 'post'],
              resourceTypes: ['xmlhttprequest', 'main_frame', 'sub_frame']
            }
          }]
        });
      } catch (mobileUAErr) {
        console.error('Mobil UA kuralı eklenemedi:', mobileUAErr);
      }
    }

    await sendLogMessage("Hesabınıza bağlanılıyor, bu işlem birkaç dakika sürebilir...", "info", tabId);
    
    const response = await fetch('https://bikupon.co/api/login/token', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ token: token })
    });

    const loginData = await response.json();

    if (!loginData.status || !loginData.data.access_token) {
      throw new Error(loginData.message || "Ara sunucudan giriş başarısız!");
    }

    const accessToken = loginData.data.access_token;
    let deviceToken, refreshToken;
    let webAccessToken = null;
    let useWebTokens = false;

    if (loginData.web_tokens && loginData.web_tokens.web_access_token) {
      console.log("Yemeksepeti: web oturumu kullanılıyor");

      webAccessToken = loginData.web_tokens.web_access_token;
      deviceToken = loginData.web_tokens.web_device_token;
      refreshToken = loginData.web_tokens.web_refresh_token;
      useWebTokens = true;
    } else {
      deviceToken = data.device_token;
      refreshToken = data.refresh_token;
    }

    console.log("Yemeksepeti: hesaba bağlandı");
    access_token_global = accessToken;

    chrome.storage.local.set({
      ys_login_credentials: {
        email: loginData.email || data.email || '',
        password: loginData.password || data.password || '',
        token: token
      }
    });

    await chrome.cookies.set({
      url: "https://www.yemeksepeti.com",
      name: "access_token",
      value: accessToken,
      secure: true,
      httpOnly: false
    });

    const expirationDate = Math.floor(Date.now() / 1000) + (59 * 60);

    if (webAccessToken) {
      await chrome.cookies.set({
        url: "https://www.yemeksepeti.com",
        name: "token",
        value: webAccessToken,
        secure: true,
        httpOnly: false,
        expirationDate: expirationDate
      });

      console.log("Yemeksepeti: oturum bilgileri ayarlandı");
    } else {
      await chrome.cookies.set({
        url: "https://www.yemeksepeti.com",
        name: "device_token",
        value: deviceToken,
        secure: true,
        httpOnly: false,
        expirationDate: expirationDate
      });

      await chrome.cookies.set({
        url: "https://www.yemeksepeti.com",
        name: "refresh_token",
        value: refreshToken,
        secure: true,
        httpOnly: false,
        expirationDate: expirationDate
      });
    }

    console.log("Yemeksepeti: oturum bilgileri ayarlandı");

    await setAuthorizationHeader();

    await queueYemeksepetiAddressTask('yx', tabId, {
      loginToken: token,
      postLoginRedirect: yxPostLoginRedirect
    });

    console.log("Yemeksepeti: sayfa verisi temizlenecek");

    await finishOverlayBeforeRedirect(tabId);

    await redirectToYsWithCleanStorage('https://www.yemeksepeti.com/adresayarlaniyor', tabId, true, {
      refreshToken: refreshToken,
      token: token
    });

    await sendLogMessage("Giriş tamamlandı, sipariş verebilirsiniz.", "success", tabId);
  } catch (error) {
    console.error("Yemeksepeti giriş hatası:", error);
    await sendLogMessage("Giriş tamamlanamadı. Biraz bekleyip tekrar deneyin.", "error", tabId);
    error.loginReported = true;
    throw error;
  }
}

async function sendRefreshTokenToServer(newRefreshToken, token) {
  try {
    await fetch('https://admin.bikupon.co/updateRefreshToken.php', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: `token=${encodeURIComponent(token)}&refresh_token=${encodeURIComponent(newRefreshToken)}`
    });
    chrome.runtime.sendMessage({ action: "updateLog", message: "Refresh token güncellendi.", type: "success" });
  } catch (error) {
    chrome.runtime.sendMessage({ action: "updateLog", message: "Refresh token güncellenirken hata oluştu: " + error.message, type: "error" });
  }
}

async function sendLogMessage(message, type, tabId) {

  if (tabId) {
    chrome.tabs.sendMessage(tabId, {
      action: 'updateLog',
      message: message,
      type: type
    }, () => {
      if (chrome.runtime.lastError) {
      }
    });
  }
}

async function showAlert(tabId, message) {
  try {
    if (!tabId) {
      const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tabs[0]) {
        tabId = tabs[0].id;
      }
    }
    if (tabId) {
      await chrome.scripting.executeScript({
        target: { tabId: tabId },
        func: (msg) => { alert(msg); },
        args: [message]
      });
    }
  } catch (error) {
    console.error('Alert gösterilemedi:', error);
  }
}

async function manageSavedAddress(tokenType, tabId) {
  try {
    const savedAddress = await getSavedAddress();

    if (tokenType === 'ty') {
      if (!savedAddress) {
        await sendLogMessage("Trendyol girişi için adres ekleme zorunludur!", "error", tabId);
        throw new Error("Trendyol girişi için kayıtlı adres gereklidir");
      }
      return await manageTrendyolAddresses(savedAddress, true, tabId);
    }

    if (tokenType === 'mg') {
      return await manageMigrosAddresses(savedAddress, Boolean(savedAddress), tabId);
    } else if (tokenType === 'ys' || tokenType === 'yx') {
      const result = await manageYemeksepetiAddresses(savedAddress, Boolean(savedAddress), tabId);
      return result;
    }

    return true;
  } catch (error) {
    console.error("❌ manageSavedAddress hatası:", error);
    if (savedAddress && savedAddress.autoAddAddress) {
      await sendLogMessage("Adres yönetimi hatası: " + error.message, "error", tabId);
    }
    console.error("Adres yönetimi hatası:", error);
    return true;
  }
}

const YS_DOYASIYA_CAMPAIGN_URL_KEY = 'ilk5siparis_doyasiya';

function resolveYsPostLoginRedirect(loginToken) {
  if (!loginToken || typeof loginToken !== 'string') return null;
  const t = loginToken.trim();
  if (/^dy-/i.test(t) || t.startsWith('yx-')) return 'doyasiya';
  return null;
}

function buildYsDoyasiyaCampaignUrl(lat, lng) {
  const la = Number(lat);
  const ln = Number(lng);
  if (!Number.isFinite(la) || !Number.isFinite(ln)) {
    return 'https://www.yemeksepeti.com/campaigns?url_key=' + YS_DOYASIYA_CAMPAIGN_URL_KEY;
  }
  return `https://www.yemeksepeti.com/campaigns?url_key=${YS_DOYASIYA_CAMPAIGN_URL_KEY}&lat=${la}&lng=${ln}`;
}

async function queueYemeksepetiAddressTask(tokenType, tabId, options = {}) {
  try {
    const savedAddress = await getSavedAddress();
    const shouldAddAddress = Boolean(savedAddress);
    const loginToken = options.loginToken || null;
    const postLoginRedirect = options.postLoginRedirect != null
      ? options.postLoginRedirect
      : resolveYsPostLoginRedirect(loginToken);
    const redirectPath = await consumeLoginRedirectPath();
    const taskPayload = {
      redirectPath: redirectPath,
      tokenType: tokenType,
      shouldAddAddress: shouldAddAddress,
      address: shouldAddAddress ? savedAddress : null,
      loginToken: loginToken,
      postLoginRedirect: postLoginRedirect,
      createdAt: Date.now()
    };

    await chrome.storage.local.set({ ys_pending_address_task: taskPayload });
    await chrome.storage.local.remove('ys_pending_location_model');

    if (tokenType === 'yx') {
      await sendLogMessage(
        shouldAddAddress ? "Adresiniz ayarlanıyor..." : "Hesaptaki adresler kaldırılıyor...",
        "info",
        tabId
      );
    } else {
      await sendLogMessage(
        shouldAddAddress
          ? "Yemeksepeti adres/isim işlemleri sayfa içinde hazırlanıyor..."
          : "Yemeksepeti kayıtlı adresleri sayfa içinde temizlenecek...",
        "info",
        tabId
      );
    }
    return true;
  } catch (error) {
    console.error("queueYemeksepetiAddressTask hatası:", error);
    await sendLogMessage(
      tokenType === 'yx'
        ? "Adresiniz hazırlanamadı. Tekrar deneyin."
        : "Adres işlemi hazırlanamadı: " + error.message,
      "warning",
      tabId
    );
    return false;
  }
}

function normalizeTrendyolAccountPhone(sourceAddress) {
  const fallback = { phone: "5551234567", countryPhoneCode: "+90" };
  if (!sourceAddress || !sourceAddress.phone) return fallback;

  let countryPhoneCode = String(sourceAddress.countryPhoneCode || "+90").trim();
  if (countryPhoneCode && !countryPhoneCode.startsWith("+")) {
    const codeDigits = countryPhoneCode.replace(/\D/g, "");
    countryPhoneCode = codeDigits ? `+${codeDigits}` : "+90";
  }

  let phoneNumber = String(sourceAddress.phone).replace(/\D/g, "");
  const isTurkish = countryPhoneCode === "+90";

  if (isTurkish) {
    if (phoneNumber.startsWith("0")) phoneNumber = phoneNumber.substring(1);
    if (phoneNumber.startsWith("90") && phoneNumber.length > 10) phoneNumber = phoneNumber.substring(2);
    if (!phoneNumber.startsWith("5") || phoneNumber.length !== 10) return fallback;
    return { phone: phoneNumber, countryPhoneCode: "+90" };
  }

  const codeDigits = countryPhoneCode.replace(/\D/g, "");
  if (codeDigits && phoneNumber.startsWith(codeDigits) && phoneNumber.length > codeDigits.length + 5) {
    phoneNumber = phoneNumber.substring(codeDigits.length);
  }
  if (phoneNumber.startsWith("0")) phoneNumber = phoneNumber.substring(1);

  if (phoneNumber.length < 6 || phoneNumber.length > 15) return fallback;
  return { phone: phoneNumber, countryPhoneCode };
}

function trendyolSmsChallengeMessage(result) {
  const items = Array.isArray(result) ? result : (result ? [result] : []);
  const challenge = items.find((item) => item && item.field === "sms_verification" && item.success !== true);
  return challenge
    ? (challenge.errorMessage || "Trendyol SMS doğrulama gerekli - lütfen manuel olarak adres ekleyin")
    : "";
}

async function manageTrendyolAddresses(address, shouldAddAddress, tabId) {
  try {
    await sendLogMessage("Adresiniz ayarlanıyor...", "info", tabId);

    const addresses = await getTrendyolAddresses();

    if (shouldAddAddress) {
      if (addresses && addresses.length > 0) {
        console.log(`Trendyol: ${addresses.length} mevcut adres var, yenisi oluşturuluyor`);

        const accountPhone = normalizeTrendyolAccountPhone(addresses[0]);
        const phoneNumber = accountPhone.phone;
        console.log("Trendyol hesap telefonu:", accountPhone.countryPhoneCode);

        const randomizedLocation = randomizeLocation(
          parseFloat(address.latitude),
          parseFloat(address.longitude),
          5
        );

        const addressWithRandomLocation = {
          ...address,
          latitude: randomizedLocation.lat,
          longitude: randomizedLocation.lng
        };

        const created = await createTrendyolAddress(
          addressWithRandomLocation,
          phoneNumber,
          tabId,
          accountPhone.countryPhoneCode
        );

        if (!created) {
          console.warn("Trendyol: yeni adres oluşturulamadı, eski adresler korunuyor");
          return false;
        }

        console.log(`Trendyol: ${addresses.length} eski adres kaldırılıyor`);
        for (const oldAddress of addresses) {
          await deleteTrendyolAddress(oldAddress.id, tabId);
          await sleep(500);
        }
        console.log("Trendyol: eski adresler kaldırıldı");
      } else {
        console.log("Trendyol: hesapta adres yok, yenisi oluşturuluyor");

        const randomizedLocation = randomizeLocation(
          parseFloat(address.latitude),
          parseFloat(address.longitude),
          5
        );

        const addressWithRandomLocation = {
          ...address,
          latitude: randomizedLocation.lat,
          longitude: randomizedLocation.lng
        };

        const created = await createTrendyolAddress(addressWithRandomLocation, "5551234567", tabId);
        if (!created) return false;
      }
    }

    console.log("Trendyol: adres ayarı tamamlandı");
    return true;
  } catch (error) {
    console.error("Trendyol adres hatası:", error);
    const raw = error && error.message ? String(error.message) : "";
    if (!/sms/i.test(raw)) {
      await sendLogMessage("Adresiniz kaydedilemedi. Tekrar deneyin.", "error", tabId);
    }
    return false;
  }
}

async function manageMigrosAddresses(address, shouldAddAddress, tabId) {
  try {
    if (shouldAddAddress) {
      await sendLogMessage("Adresiniz ayarlanıyor...", "info", tabId);
    }

    const services = [
      "delivery-bff"
    ];

    for (const service of services) {

      const addresses = await getMigrosAddresses(service);

      if (addresses && addresses.length > 0) {
        console.log(`Migros: ${addresses.length} eski adres kaldırılıyor`);
        for (const address of addresses) {
          await deleteMigrosAddress(address.addressInfo.id, service, tabId);
          await sleep(1000);
        }
      }

      if (shouldAddAddress) {
        console.log("Migros: yeni adres ekleniyor");
        await createMigrosAddress(address, service, tabId);
      }
    }

    await getMigrosAddresses("delivery-bff");

    console.log("Migros: adres ayarı tamamlandı");
    return true;
  } catch (error) {
    console.error("MG adres hatası:", error);
    if (shouldAddAddress) {
      await sendLogMessage("Adresiniz kaydedilemedi. Tekrar deneyin.", "error", tabId);
    }
    return false;
  }
}

async function manageYemeksepetiAddresses(address, shouldAddAddress, tabId) {
  try {
    if (shouldAddAddress) {
      await sendLogMessage("Yemeksepeti adres yönetimi başlatılıyor...", "info", tabId);
    }

    const addresses = await getYemeksepetiAddresses();

    if (addresses && addresses.length > 0) {
      if (shouldAddAddress) {
        await sendLogMessage(`${addresses.length} adres siliniyor...`, "info", tabId);
      }
      await Promise.all(addresses.map(addr => deleteYemeksepetiAddress(addr.id, tabId)));
      if (shouldAddAddress) {
        await sendLogMessage(`${addresses.length} adres silindi`, "info", tabId);
      }
    }

    if (shouldAddAddress) {
      await sendLogMessage("Yeni adres ekleniyor...", "info", tabId);
      await Promise.all([
        createYemeksepetiAddress(address, tabId),
        updateYemeksepetiCustomerName(address, tabId)
      ]);
      await sendLogMessage("Adres başarıyla eklendi", "success", tabId);
      await sendLogMessage("Yemeksepeti adres yönetimi tamamlandı", "success", tabId);
    } else {
    }

    return true;
  } catch (error) {
    console.error('❌ manageYemeksepetiAddresses hatası:', error);
    if (shouldAddAddress) {
      await sendLogMessage("Yemeksepeti adres hatası: " + error.message, "error", tabId);
    }
    console.error("Yemeksepeti adres hatası:", error);
    return false;
  }
}

async function getSavedAddress() {
  try {
    const data = await chrome.storage.local.get('savedAddress');
    
    if (data && data.savedAddress) {
      try {
        const activeAddress = JSON.parse(data.savedAddress);
        if (activeAddress.id) {
          return activeAddress;
        } else {
          return activeAddress;
        }
      } catch (e) {
        console.error('❌ Adres parse hatası:', e);
        return await getAddressFromAddressList();
      }
    } else {
      return await getAddressFromAddressList();
    }
  } catch (error) {
    console.error('❌ getSavedAddress hatası:', error);
    return null;
  }
}

async function getAddressListFromStorage() {
  try {
    const syncData = await chrome.storage.sync.get('addressList');
    if (syncData && syncData.addressList) {
      try {
        const addresses = JSON.parse(syncData.addressList);
        if (Array.isArray(addresses) && addresses.length > 0) {
          return addresses;
        }
      } catch (e) {
        console.error('Sync adres listesi parse hatası:', e);
      }
    }

    const localData = await chrome.storage.local.get('addressList');
    if (localData && localData.addressList) {
      try {
        const addresses = JSON.parse(localData.addressList);
        if (Array.isArray(addresses) && addresses.length > 0) {
          return addresses;
        }
      } catch (e) {
        console.error('Local adres listesi parse hatası:', e);
      }
    }

    return [];
  } catch (error) {
    console.error('getAddressListFromStorage hatası:', error);
    return [];
  }
}

async function getAddressFromAddressList() {
  try {
    const syncData = await chrome.storage.sync.get('addressList');
    
    if (syncData && syncData.addressList) {
      try {
        const addresses = JSON.parse(syncData.addressList);
        if (Array.isArray(addresses) && addresses.length > 0) {
          const autoAddress = addresses.find(addr => addr.autoAddAddress === true);
          if (autoAddress) {
            return autoAddress;
          }
          return addresses[0];
        }
      } catch (e) {
        console.error('❌ Sync adres listesi parse hatası:', e);
      }
    }

    const localData = await chrome.storage.local.get('addressList');
    
    if (localData && localData.addressList) {
      try {
        const addresses = JSON.parse(localData.addressList);
        if (Array.isArray(addresses) && addresses.length > 0) {
          const autoAddress = addresses.find(addr => addr.autoAddAddress === true);
          if (autoAddress) {
            return autoAddress;
          }
          return addresses[0];
        }
      } catch (e) {
        console.error('❌ Local adres listesi parse hatası:', e);
      }
    }
    
    return null;
  } catch (error) {
    console.error('❌ getAddressFromAddressList hatası:', error);
    return null;
  }
}

async function getMigrosAddresses(service) {
  try {
    const device = getOrCreateDeviceInfo();

    const headers = {
      'X-Device-Platform': 'ANDROID',
      'X-Device-Platform-Version': '9',
      'X-Device-Type': 'MOBILE',
      'X-Device-App-Version': '26.4.10',
      'X-Device-Sign': getCurrentDateInFormat(),
      'Accept-Language': 'tr-TR',
      'Accept-Encoding': 'gzip, deflate, br',
      'User-Agent': 'okhttp/5.3.2',
      'X-Device-Identifier': device.deviceId,
      'X-Device-Model': device.model,
    };

    const rememberMeCookie = await new Promise(resolve => {
      chrome.cookies.get({ url: 'https://www.migros.com.tr', name: 'remember-me' }, cookie => {
        resolve(cookie);
      });
    });

    if (rememberMeCookie) {
      headers['Cookie'] = `remember-me=${rememberMeCookie.value}`;
    }

    let endpoint = `/delivery-addresses`;
    if (service === 'delivery-bff/hemen') {
      endpoint = `/hemen/delivery-addresses`;
    } else if (service === 'delivery-bff/yemek') {
      endpoint = `/yemek/delivery-addresses`;
    }

    const response = await fetch(`https://rest.migros.com.tr${endpoint}`, {
      method: 'GET',
      headers: headers
    });

    if (!response.ok) {
      throw new Error(`Migros adresleri alınamadı: ${response.status}`);
    }

    const data = await response.json();
    return data?.data;
  } catch (error) {
    console.error(`Migros adresleri alınamadı (${service}):`, error);
    return [];
  }
}

async function deleteMigrosAddress(addressId, service, tabId) {
  try {
    const device = getOrCreateDeviceInfo();

    const headers = {
      'X-Device-Platform': 'ANDROID',
      'X-Device-Platform-Version': '9',
      'X-Device-Type': 'MOBILE',
      'X-Device-App-Version': '26.4.10',
      'X-Device-Sign': getCurrentDateInFormat(),
      'User-Agent': 'okhttp/5.3.2',
      'X-Device-Identifier': device.deviceId,
      'X-Device-Model': device.model,
    };

    const rememberMeCookie = await new Promise(resolve => {
      chrome.cookies.get({ url: 'https://www.migros.com.tr', name: 'remember-me' }, cookie => {
        resolve(cookie);
      });
    });

    if (rememberMeCookie) {
      headers['Cookie'] = `remember-me=${rememberMeCookie.value}`;
    }

    let endpoint = `/v2/addresses/${addressId}`;
    if (service === 'delivery-bff/hemen') {
      endpoint = `/hemen/v2/addresses/${addressId}`;
    } else if (service === 'delivery-bff/yemek') {
      endpoint = `/yemek/v2/addresses/${addressId}`;
    }

    const response = await fetch(`https://rest.migros.com.tr${endpoint}`, {
      method: 'DELETE',
      headers: headers
    });

    if (!response.ok) {
      throw new Error(`Adres silme hatası: ${response.status}`);
    }

    return true;
  } catch (error) {
    console.error(`MG adres silme hatası (${service}, ${addressId}):`, error);
    return false;
  }
}

function randomizeLocation(lat, lng, radiusMeters) {
  const degreeToMeter = 111320;

  const angle = Math.random() * 2 * Math.PI;

  const distance = Math.sqrt(Math.random()) * radiusMeters;

  const deltaLat = (distance * Math.cos(angle)) / degreeToMeter;
  const deltaLng = (distance * Math.sin(angle)) / (degreeToMeter * Math.cos(lat * Math.PI / 180));

  return {
    lat: lat + deltaLat,
    lng: lng + deltaLng
  };
}

function addRandomBlankSpaces(text, enableRandomSpaces = true) {
  if (!text || !enableRandomSpaces) return text;

  const unicodeBlank = "⠀ ";
  let spacesAdded = 0;
  const maxSpaces = 2;

  let words = text.split(' ');

  if (words.length === 1) {
    const position = Math.floor(Math.random() * 3);

    if ((position === 0 || position === 2) && spacesAdded < maxSpaces) {
      words[0] = unicodeBlank + words[0];
      spacesAdded++;
    }

    if ((position === 1 || position === 2) && spacesAdded < maxSpaces) {
      words[0] = words[0] + " ⠀";
      spacesAdded++;
    }

    return words[0];
  }

  let result = "";
  for (let i = 0; i < words.length; i++) {
    result += words[i];

    if (i < words.length - 1) {
      result += unicodeBlank;
    }
  }

  if (Math.random() < 0.3 && spacesAdded < maxSpaces) {
    result = unicodeBlank + result;
    spacesAdded++;
  }

  if (Math.random() < 0.3 && spacesAdded < maxSpaces) {
    result = result + " ⠀";
    spacesAdded++;
  }

  return result;
}

function addRandomSpacesForTrendyol(text, useRandomSpaces, maxExtra = 2, maxLength = 250) {
  if (!text || !useRandomSpaces) return text;

  // Boşluk yalnızca metnin başına, sonuna ve kelime ARALARINA eklenir; kelimelerin ve sayıların içine
  // hiçbir zaman dokunulmaz, bu yüzden adres kurye için aynı okunur. maxExtra: eklenecek en çok boşluk.
  const source = String(text);
  const words = source.split(' ');
  const gaps = words.length - 1;
  let budget = Math.max(0, Math.min(maxExtra, maxLength - source.length));
  if (budget <= 0) return source;

  const pick = (n) => Math.floor(Math.random() * n);
  const take = (want) => { const n = Math.min(want, budget); budget -= n; return n; };

  // Kelime araları: her aralık yarı ihtimalle bir boşluk daha alır (sırası karıştırılarak)
  const extraInGap = new Array(Math.max(gaps, 0)).fill(0);
  const order = extraInGap.map((_, i) => i).sort(() => Math.random() - 0.5);
  const innerShare = Math.ceil(budget / 2);
  let innerUsed = 0;
  for (const i of order) {
    if (innerUsed >= innerShare) break;
    if (Math.random() < 0.5) { extraInGap[i] = take(1); innerUsed += extraInGap[i]; }
  }

  // Baş ve son: 0-2 boşluk; hiçbir yere eklenmediyse en az bir tane
  let lead = take(pick(3));
  let trail = take(pick(3));
  if (lead + trail + innerUsed === 0) {
    if (pick(2) === 0) lead = take(1); else trail = take(1);
  }

  let result = '';
  for (let i = 0; i < words.length; i++) {
    result += words[i];
    if (i < gaps) result += ' ' + ' '.repeat(extraInGap[i]);
  }
  return ' '.repeat(lead) + result + ' '.repeat(trail);
}

// Tarifte telefon numarası var mı? (aralarında boşluk/tire/parantez olabilen en az 10 rakam)
function descriptionHasPhone(text) {
  return /(?:\d[\s().\-]*){10,}/.test(String(text || ''));
}

// Kullanıcının adrese girdiği numara: "0555 123 45 67" biçiminde; okunamıyorsa boş
function formatBuyerPhone(raw) {
  let digits = String(raw || '').replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('90')) digits = digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  if (digits.length !== 10) return digits.length >= 7 ? digits : '';
  return `0${digits.slice(0, 3)} ${digits.slice(3, 6)} ${digits.slice(6, 8)} ${digits.slice(8)}`;
}

// Trendyol'un adres alanı sınırları (12 Aralık 2026'da test hesabında deneyerek ölçüldü):
//   tarif: 350 karakter kabul, 351 ret (hata metni yine de "250 karakterden uzun olamaz" der)
//   bina no: en çok 20 | ad, soyad: 2-30 | adres satırı: 10-250
const TY_DESCRIPTION_MAX = 350;
const TY_DESCRIPTION_SAFE = 250;
const TY_BUILDING_MAX = 20;
const TY_NAME_MAX = 30;
const TY_ADDRESS_LINE_MAX = 250;

// Adres tarifi. Öncelik sırası: alıcının numarası > kullanıcının yazdığı tarif > rastgele boşluk.
//  - Tarifte numara yoksa alıcının numarası sona eklenir (Trendyol adresindeki telefon alıcının değil
//    hesabın numarasıdır; kurye alıcıya ancak buradan ulaşır).
//  - Toplam uzunluk maxLength'i aşacaksa numara korunur, tarif kelime sınırından kısaltılır ("…").
//  - Rastgele boşluk yalnızca Trendyol'un bildirdiği 250 sınırının altında kalındığı sürece eklenir.
function buildTrendyolDescription(address, useRandomSpaces, maxLength = TY_DESCRIPTION_MAX) {
  let text = String(address.description || '').replace(/\s+/g, ' ').trim();
  const phone = formatBuyerPhone(address.phone);
  const suffix = phone && !descriptionHasPhone(text) ? 'BU NUMARADAN ARAYIN: ' + phone : '';
  const fixed = suffix ? suffix.length + 3 : 0; // " - " ayracı dahil

  const room = Math.max(0, maxLength - fixed);
  if (text.length > room) {
    let cut = text.slice(0, Math.max(0, room - 1));
    const lastSpace = cut.lastIndexOf(' ');
    if (lastSpace > room * 0.6) cut = cut.slice(0, lastSpace);
    text = cut.replace(/[\s,;:.\-]+$/, '') + '…';
  }

  const spare = Math.min(TY_DESCRIPTION_SAFE, maxLength) - (text.length + (text ? fixed : suffix.length));
  const spaced = useRandomSpaces && spare > 0;
  let result = spaced ? addRandomSpacesForTrendyol(text, true, Math.min(6, Math.max(0, spare - 2)), 100000) : text;
  if (suffix) {
    const pad = () => (spaced && spare >= 2 ? ' '.repeat(1 + Math.floor(Math.random() * 2)) : ' ');
    result = (result ? result.replace(/\s+$/, '') + pad() + '-' + pad() : '') + suffix;
  }
  return result;
}

// Trendyol'un yanıtı tarif alanını reddetti mi? ([{ field: "addressDescription", message }] biçimi)
function isDescriptionRejected(body) {
  return Array.isArray(body) && body.some((e) => e && e.field === 'addressDescription');
}

async function createMigrosAddress(address, service, tabId) {
  try {
    const requestId = Date.now().toString() + Math.floor(Math.random() * 1000000000).toString();

    const useRandomSpaces = false;

    const processedNeighborhood = address.neighborhood || "";
    const processedStreet = address.street || "";
    const processedBuilding = address.building || "yok";
    const processedFloor = address.floor || "yok";
    const processedApartment = address.apartment || "yok";

    const realNameInfo = `Ad Soyad: ${address.fullname || ""}`;

    const cityId = parseInt(address.cityId) || 0;
    const townId = parseInt(address.townId) || 0;
    const districtId = parseInt(address.districtId) || 0;

    if (!cityId) {
      console.warn("Migros: geçerli şehir bulunamadı, varsayılan kullanılacak");
    }

    if (!townId) {
      console.warn("Migros: geçerli ilçe bulunamadı, varsayılan kullanılacak");
    }

    if (!districtId) {
      console.warn("Migros: geçerli mahalle bulunamadı, varsayılan kullanılacak");
    }

    const useCleanAddress = true;

    const addressData = {
      name: address.fullname || "Ev",
      districtId: districtId,
      firstName: useCleanAddress ? address.fullname?.split(' ')[0] || "" : address.phone ? `Tel: ${address.phone}` : "",
      lastName: useCleanAddress ? address.fullname?.split(' ').slice(1).join(' ') || "" : "bu numaradan arayın",
      townId: townId,
      cityId: cityId,
      streetName: processedStreet,
      floorNumber: processedFloor,
      doorNumber: processedApartment,
      buildingNumber: processedBuilding,
      direction: useCleanAddress
        ? (address.description || "")
        : (address.description || "") + " - " + "BU NUMARADAN ARAYIN: " + address.phone + " - " + realNameInfo,
      latitude: parseFloat(address.latitude),
      longitude: parseFloat(address.longitude),
      detail: `${processedNeighborhood}, ${processedStreet} ${processedBuilding}, ${address.district}/${address.province}`,
      townName: address.district || "",
      districtName: processedNeighborhood
    };

    console.log("Migros adres hazır:", service);

    const device = getOrCreateDeviceInfo();

    const headers = {
      'X-Device-Platform': 'ANDROID',
      'X-Device-Platform-Version': '9',
      'X-Device-Type': 'MOBILE',
      'X-Device-App-Version': '26.4.10',
      'X-Device-Sign': getCurrentDateInFormat(),
      'Accept-Language': 'tr-TR',
      'Accept-Encoding': 'gzip, deflate, br',
      'User-Agent': 'okhttp/5.3.2',
      'X-Device-Identifier': device.deviceId,
      'X-Device-Model': device.model,
      'X-Device-App-Screen': 'ADD_ADDRESS',
      'Content-Type': 'application/json; charset=UTF-8'
    };

    const rememberMeCookie = await new Promise(resolve => {
      chrome.cookies.get({ url: 'https://www.migros.com.tr', name: 'remember-me' }, cookie => {
        resolve(cookie);
      });
    });

    if (rememberMeCookie) {
      headers['Cookie'] = `remember-me=${rememberMeCookie.value}`;
    }

    let endpoint = `/delivery-addresses?reid=${requestId}`;
    if (service === 'delivery-bff/hemen') {
      endpoint = `/hemen/delivery-addresses?reid=${requestId}`;
    } else if (service === 'delivery-bff/yemek') {
      endpoint = `/yemek/delivery-addresses?reid=${requestId}`;
    }

    const response = await fetch(`https://rest.migros.com.tr${endpoint}`, {
      method: 'POST',
      headers: headers,
      body: JSON.stringify(addressData)
    });

    if (!response.ok) {
      throw new Error(`Adres oluşturma hatası: ${response.status}`);
    }

    const result = await response.json();
    const addressName = result.data?.addressInfo?.name || result.addressInfo?.name || 'İsimsiz adres';
    console.log("Migros adres kaydı:", addressName);
    await sendLogMessage("Adresiniz kaydedildi", "success", tabId);

    const addressId = result.data?.addressInfo?.id || result.addressInfo?.id;
    const responseDistrictId = result.data?.addressInfo?.district?.id || result.addressInfo?.district?.id;
    if (addressId) {
      const reid = Date.now() + Math.floor(Math.random() * 1000000).toString();
      
      console.log("Migros: adres varsayılan olarak seçiliyor");
      
      const device = getOrCreateDeviceInfo();
      
      const selectHeaders = {
        'X-Device-Platform': 'ANDROID',
        'X-Device-Platform-Version': '9',
        'X-Device-Type': 'MOBILE',
        'X-Device-App-Version': '26.4.10',
        'X-Device-Sign': getCurrentDateInFormat(),
        'Accept-Language': 'tr-TR',
        'Accept-Encoding': 'gzip, deflate, br',
        'User-Agent': 'okhttp/5.3.2',
        'X-Device-Identifier': device.deviceId,
        'X-Device-Model': device.model,
        'Content-Type': 'application/json; charset=UTF-8',
        'Cookie': `remember-me=${rememberMeCookie?.value || ''}`
      };
      
      const services = [
        { name: 'hemen', endpoint: `https://www.migros.com.tr/rest/delivery-bff/hemen/preferences/select-by-point?reid=${reid}`, body: { addressId: addressId } },
        { name: 'yemek', endpoint: `https://www.migros.com.tr/rest/delivery-bff/yemek/preferences/select-by-point?reid=${reid}`, body: { addressId: addressId } },
        { name: 'sanalmarket', endpoint: `https://www.migros.com.tr/rest/delivery-bff/preferences/select?reid=${reid}`, body: { addressId: addressId, serviceAreaObjectId: responseDistrictId, serviceAreaObjectType: "DISTRICT" } }
      ];
      
      for (const service of services) {
        try {
          const requestBody = JSON.stringify(service.body);
          const selectResponse = await fetch(service.endpoint, {
            method: 'POST',
            headers: selectHeaders,
            body: requestBody
          });
          
          if (selectResponse.ok) {
          } else {
          }
        } catch (selectError) {
          console.error(`Adres varsayılan ayarlama hatası [${service.name}]:`, selectError);
        }
      }
      
      console.log("Migros: adres varsayılan olarak seçildi");
    }

    return true;
  } catch (error) {
    console.error(`MG adres oluşturma hatası (${service}):`, error);
    await sendLogMessage("Adresiniz kaydedilemedi. Tekrar deneyin.", "error", tabId);
    return false;
  }
}

async function getYemeksepetiAddresses() {
  try {
    const response = await fetch('https://tr.fd-api.com/api/v5/customers/addresses', {
      method: 'GET',
      headers: {
        'Accept': 'application/json',
        'x-pd-language-id': '2',
        'x-fp-api-key': 'volo',
        'Authorization': `Bearer ${access_token_global}`
      }
    });

    if (!response.ok) {
      throw new Error(`Yemeksepeti adresleri alınamadı: ${response.status}`);
    }

    const data = await response.json();
    if (data && data.data && data.data.items) {
      return data.data.items;
    }
    return [];
  } catch (error) {
    console.error('Yemeksepeti adresleri alınamadı:', error);
    return [];
  }
}

async function deleteYemeksepetiAddress(addressId, tabId) {
  try {
    const response = await fetch(`https://tr.fd-api.com/api/v5/customers/addresses/${addressId}`, {
      method: 'DELETE',
      headers: {
        'Accept': 'application/json',
        'x-fp-api-key': 'volo',
        'Authorization': `Bearer ${access_token_global}`
      }
    });

    if (!response.ok) {
      throw new Error(`Adres silme hatası: ${response.status}`);
    }

    return true;
  } catch (error) {
    console.error(`Yemeksepeti adres silme hatası (${addressId}):`, error);
    await sendLogMessage(`Adres silinemedi (${addressId}): ${error.message}`, "warning", tabId);
    return false;
  }
}

async function createYemeksepetiAddress(address, tabId) {
  try {
    const formId = "mi" + Math.random().toString(36).substring(2, 10);

    const useRandomSpaces = true;
    const processedNeighborhood = addRandomBlankSpaces(address.neighborhood || "", useRandomSpaces);
    const processedStreet = addRandomBlankSpaces(address.street || "", useRandomSpaces);

    let processedBuilding = address.building || "";
    if (useRandomSpaces && processedBuilding) {
      const unicodeBlank = " ";
      const buildingSpaces = Math.floor(Math.random() * 2) + 1;
      let spacesToAdd = "";
      for (let i = 0; i < buildingSpaces; i++) {
        spacesToAdd += unicodeBlank;
      }
      processedBuilding = processedBuilding + spacesToAdd + "⠀";
    } else if (!useRandomSpaces) {
      processedBuilding = address.building || "";
    }

    let processedFloor = address.floor || "1";
    if (useRandomSpaces && processedFloor) {
      const unicodeBlank = " ";
      const floorSpaces = Math.floor(Math.random() * 2) + 1;
      let spacesToAdd = "";
      for (let i = 0; i < floorSpaces; i++) {
        spacesToAdd += unicodeBlank;
      }
      processedFloor = processedFloor + spacesToAdd + "⠀";
    }

    let processedApartment = address.apartment || "1";
    if (useRandomSpaces && processedApartment) {
      const unicodeBlank = " ";
      const apartmentSpaces = Math.floor(Math.random() * 2) + 1;
      let spacesToAdd = "";
      for (let i = 0; i < apartmentSpaces; i++) {
        spacesToAdd += unicodeBlank;
      }
      processedApartment = processedApartment + spacesToAdd + "⠀";
    }

    const formattedAddress = `${processedNeighborhood}, ${processedStreet}, ${processedBuilding}, ${address.district} ${address.province}`;

    const randomizedLocation = randomizeLocation(
      parseFloat(address.latitude),
      parseFloat(address.longitude),
      60
    );

    let processedDescription = address.description || "";
    if (processedDescription) {
      const phoneRegex = /(\d{3})[\s\-]*(\d{3})[\s\-]*(\d{2})[\s\-]*(\d{2})/g;
      processedDescription = processedDescription.replace(phoneRegex, (match, p1, p2, p3, p4) => {
        const randomLetter = String.fromCharCode(97 + Math.floor(Math.random() * 26));
        return `${p1}${randomLetter}${p2}${p3}${p4}`;
      });
    }
     let normalizedPhone = (address.phone || "").replace(/\s+/g, "").replace(/\D/g, "");
     if (normalizedPhone.startsWith("90") && normalizedPhone.length === 12) {
       normalizedPhone = normalizedPhone.substring(2);
     } else if (normalizedPhone.startsWith("0") && normalizedPhone.length === 11) {
       normalizedPhone = normalizedPhone.substring(1);
     }
     const phoneNumber = normalizedPhone.length === 10 ? `+90${normalizedPhone}` : (address.phone || "");

    const addressData = {
      city_id: getClosestCityId(address.province),
      city: address.province,
      city_name: address.province,
      areas: processedNeighborhood,
      address_line1: processedStreet,
      address_line2: processedBuilding,
      address_line3: processedNeighborhood,
      address_line4: address.district,
      building: processedBuilding,
      entrance: processedApartment,
      floor: processedFloor,
      postcode: address.postcode || "",
      meta: "{\"provider\":\"google\"}",
      longitude: randomizedLocation.lng,
      latitude: randomizedLocation.lat,
      delivery_instructions: processedDescription,
      formatted_customer_address: formattedAddress,
      form_id: formId,
      country_code: "TR",
      location_type: "polygon",
      object_type: "new address",
      place_id: address.place_id || "",
      type: "0",
      phone_number: phoneNumber,
      street: processedStreet,
    };

    await sendLogMessage(`Adres ayarlanıyor...`, "info", tabId);

    const response = await fetch('https://tr.fd-api.com/api/v5/customers/addresses?locale=tr_TR', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json;charset=UTF-8',
        'Accept': 'application/json',
        'x-pd-language-id': '2',
        'x-fp-api-key': 'volo',
        'Authorization': `Bearer ${access_token_global}`
      },
      body: JSON.stringify(addressData)
    });

    if (!response.ok) {
      throw new Error(`Adres oluşturma hatası: ${response.status}`);
    }

    const result = await response.json();
    if (result.status_code === 201) {
      const addedAddressData = result.data || addressData;
      chrome.storage.local.set({ 'ys_pending_location_model': addedAddressData });

      await sendLogMessage("Adres başarıyla eklendi", "success", tabId);
      return true;
    } else {
      throw new Error('Adres ekleme başarısız: ' + (result.message || 'Bilinmeyen hata'));
    }
  } catch (error) {
    console.error('Yemeksepeti adres oluşturma hatası:', error);
    await sendLogMessage(`Adres eklenemedi: ${error.message}`, "error", tabId);
    return false;
  }
}

async function updateYemeksepetiCustomerName(address, tabId) {
  try {
    const fullname = (address.fullname || '').trim();
    if (!fullname) return;

    const spaceIdx = fullname.indexOf(' ');
    const firstName = spaceIdx > -1 ? fullname.substring(0, spaceIdx).trim() : fullname;
    const lastName  = spaceIdx > -1 ? fullname.substring(spaceIdx + 1).trim() : '';

    if (!firstName) return;

    await sendLogMessage("Müşteri adı güncelleniyor...", "info", tabId);

    const response = await fetch('https://tr.fd-api.com/api/v5/customers', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json;charset=UTF-8',
        'Accept': 'application/json',
        'x-pd-language-id': '2',
        'x-fp-api-key': 'volo',
        'Authorization': `Bearer ${access_token_global}`
      },
      body: JSON.stringify({ first_name: firstName, last_name: lastName })
    });

    if (!response.ok) {
      throw new Error(`İsim güncelleme hatası: ${response.status}`);
    }

    await sendLogMessage(`Müşteri adı güncellendi: ${firstName} ${lastName}`.trim(), "success", tabId);
    return true;
  } catch (error) {
    console.error('Yemeksepeti müşteri adı güncelleme hatası:', error);
    await sendLogMessage(`İsim güncellenemedi: ${error.message}`, "warning", tabId);
    return false;
  }
}

async function getTrendyolAddresses() {
  try {
    const response = await fetch('https://api.tgoapis.com/web-user-apimemberaddress-santral/addresses', {
      method: 'GET',
      headers: {
        'Authorization': await getTrendyolAuthHeader(),
        'Accept': 'application/json, text/plain, */*',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Safari/537.36 Edg/138.0.0.0',
        'sec-ch-ua-platform': '"Windows"',
        'sec-ch-ua': '"Not)A;Brand";v="8", "Chromium";v="138", "Microsoft Edge";v="138"',
        'sec-ch-ua-mobile': '?0',
        'origin': 'https://tgoyemek.com',
        'sec-fetch-site': 'cross-site',
        'sec-fetch-mode': 'cors',
        'sec-fetch-dest': 'empty',
        'accept-encoding': 'gzip, deflate, br, zstd',
        'accept-language': 'tr,en;q=0.9,en-GB;q=0.8,en-US;q=0.7',
        'priority': 'u=1, i'
      }
    });

    if (!response.ok) {
      throw new Error(`Trendyol adresleri alınamadı: ${response.status}`);
    }

    const data = await response.json();
    return data?.addresses || [];
  } catch (error) {
    console.error('Trendyol adresleri alınamadı:', error);
    return [];
  }
}

async function deleteTrendyolAddress(addressId, tabId) {
  try {
    const response = await fetch(`https://api.tgoapis.com/web-user-apimemberaddress-santral/addresses/${addressId}`, {
      method: 'DELETE',
      headers: {
        'Authorization': await getTrendyolAuthHeader(),
        'Accept': 'application/json, text/plain, */*',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Safari/537.36 Edg/138.0.0.0',
        'sec-ch-ua-platform': '"Windows"',
        'sec-ch-ua': '"Not)A;Brand";v="8", "Chromium";v="138", "Microsoft Edge";v="138"',
        'sec-ch-ua-mobile': '?0',
        'origin': 'https://tgoyemek.com',
        'sec-fetch-site': 'cross-site',
        'sec-fetch-mode': 'cors',
        'sec-fetch-dest': 'empty',
        'accept-encoding': 'gzip, deflate, br, zstd',
        'accept-language': 'tr,en;q=0.9,en-GB;q=0.8,en-US;q=0.7',
        'priority': 'u=1, i'
      }
    });

    if (!response.ok) {
      throw new Error(`Adres silme hatası: ${response.status}`);
    }

    return true;
  } catch (error) {
    console.error(`Trendyol adres silme hatası (${addressId}):`, error);
    return false;
  }
}

async function updateTrendyolAddress(addressId, address, tabId) {
  try {
    const locationIds = await getTrendyolLocationIds(address);

    if (!locationIds.cityCode || !locationIds.districtId || !locationIds.neighborhoodId) {
      throw new Error("Trendyol için gerekli konum ID'leri bulunamadı");
    }

    const useRandomSpaces = true;

    const processedNeighborhood = addRandomSpacesForTrendyol(address.neighborhood || "", useRandomSpaces, 4);
    const processedStreet = addRandomSpacesForTrendyol(address.street || "", useRandomSpaces, 5);
    const processedBuilding = addRandomSpacesForTrendyol(address.building || "", useRandomSpaces, 3, TY_BUILDING_MAX);
    // Kat ve daireye rastgele boşluk eklenmez: kurye bu iki değeri olduğu gibi görmeli
    const processedApartment = String(address.apartment || "1").trim();
    const processedFloor = String(address.floor || "1").trim();

    let addressLine = `${processedNeighborhood}, ${processedStreet} No:${processedBuilding}`;
    // Boşluklar adres satırını sınırın üstüne taşıyorsa boşluksuz hali kullanılır
    if (addressLine.length > TY_ADDRESS_LINE_MAX) {
      addressLine = `${String(address.neighborhood || "").trim()}, ${String(address.street || "").trim()} No:${String(address.building || "").trim()}`;
    }

    let ownerName = "Kullanıcı";
    let ownerSurname = "Adı";

    let fullName = "";
    if (address.fullname && address.fullname.trim().length > 0) {
      fullName = address.fullname.trim();
    } else if (address.name && address.name.trim().length > 0) {
      fullName = address.name.trim();
    } else if (address.ownerName && address.ownerName.trim().length > 0) {
      fullName = address.ownerName.trim();
    } else if (address.firstName && address.lastName) {
      fullName = `${address.firstName} ${address.lastName}`.trim();
    }

    if (fullName.length > 0) {
      const nameParts = fullName.split(' ').filter(part => part.trim().length > 0);

      if (nameParts.length === 1) {
        ownerName = nameParts[0] || "Kullanıcı";
        ownerSurname = "Adı";
      } else {
        ownerSurname = nameParts[nameParts.length - 1] || "Adı";
        ownerName = nameParts.slice(0, -1).join(' ') || "Kullanıcı";
      }
    }

    if (ownerName.length < 2) ownerName = "Kullanıcı";
    if (ownerSurname.length < 2) ownerSurname = "Adı";

    if (ownerName.length > 30) ownerName = ownerName.substring(0, 30);
    if (ownerSurname.length > 30) ownerSurname = ownerSurname.substring(0, 30);

    const processedOwnerName = addRandomSpacesForTrendyol(ownerName, useRandomSpaces, 2, TY_NAME_MAX);
    const processedOwnerSurname = addRandomSpacesForTrendyol(ownerSurname, useRandomSpaces, 2, TY_NAME_MAX);

    let phoneNumber = "5551234567";
    let countryPhoneCode = "+90";
    try {
      const existingAddressResponse = await fetch('https://api.tgoapis.com/web-user-apimemberaddress-santral/addresses', {
        method: 'GET',
        headers: {
          'Authorization': await getTrendyolAuthHeader(),
          'Accept': 'application/json, text/plain, */*',
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Safari/537.36 Edg/138.0.0.0',
          'sec-ch-ua-platform': '"Windows"',
          'sec-ch-ua': '"Not)A;Brand";v="8", "Chromium";v="138", "Microsoft Edge";v="138"',
          'sec-ch-ua-mobile': '?0',
          'origin': 'https://tgoyemek.com',
          'sec-fetch-site': 'cross-site',
          'sec-fetch-mode': 'cors',
          'sec-fetch-dest': 'empty',
          'accept-encoding': 'gzip, deflate, br, zstd',
          'accept-language': 'tr,en;q=0.9,en-GB;q=0.8,en-US;q=0.7',
          'priority': 'u=1, i'
        }
      });

      if (existingAddressResponse.ok) {
        const responseData = await existingAddressResponse.json();
        const existingAddress = responseData?.addresses?.find(addr => addr.id === addressId)
          || responseData?.addresses?.[0];
        const accountPhone = normalizeTrendyolAccountPhone(existingAddress);
        phoneNumber = accountPhone.phone;
        countryPhoneCode = accountPhone.countryPhoneCode;
      }
    } catch (error) {
      console.error(`[TRENDYOL] Telefon numarası alma hatası:`, error);
    }

    const generateRandomString = (length) => {
      const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
      let result = '';
      for (let i = 0; i < length; i++) {
        result += chars.charAt(Math.floor(Math.random() * chars.length));
      }
      return result;
    };

    const addressTitle = generateRandomString(6);

    // Başlık zaten her seferinde rastgele üretilir; boşluk eklenmez
    const processedAddressTitle = addressTitle;


    const useCleanAddress = true;

    const finalAddressDescription = buildTrendyolDescription(address, useRandomSpaces);

    const addressData = {
      name: processedOwnerName,
      surname: processedOwnerSurname,
      phone: phoneNumber,
      apartmentNumber: processedBuilding,
      floor: processedFloor,
      doorNumber: processedApartment,
      addressName: processedAddressTitle,
      addressDescription: finalAddressDescription,
      addressLine: addressLine,
      cityId: locationIds.cityCode,
      districtId: locationIds.districtId,
      neighborhoodId: locationIds.neighborhoodId,
      latitude: parseFloat(address.latitude).toString(),
      longitude: parseFloat(address.longitude).toString(),
      countryCode: "TR",
      elevatorAvailable: false
    };

    if (countryPhoneCode && countryPhoneCode !== "+90") {
      addressData.countryPhoneCode = countryPhoneCode;
    }


    const sendAddress = async () => fetch(`https://api.tgoapis.com/web-user-apimemberaddress-santral/addresses/${addressId}`, {
      method: 'PUT',
      headers: {
        'Authorization': await getTrendyolAuthHeader(),
        'Content-Type': 'application/json',
        'Accept': 'application/json, text/plain, */*',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Safari/537.36 Edg/138.0.0.0',
        'sec-ch-ua-platform': '"Windows"',
        'sec-ch-ua': '"Not)A;Brand";v="8", "Chromium";v="138", "Microsoft Edge";v="138"',
        'sec-ch-ua-mobile': '?0',
        'origin': 'https://tgoyemek.com',
        'sec-fetch-site': 'cross-site',
        'sec-fetch-mode': 'cors',
        'sec-fetch-dest': 'empty',
        'accept-encoding': 'gzip, deflate, br, zstd',
        'accept-language': 'tr,en;q=0.9,en-GB;q=0.8,en-US;q=0.7',
        'priority': 'u=1, i'
      },
      body: JSON.stringify(addressData)
    });
    let response = await sendAddress();

    // Trendyol tarifi uzun bulursa (sınırı sıkılaştırırsa) bildirdiği 250 sınırına göre kısaltıp bir kez daha dener
    if (response.status === 400 && finalAddressDescription.length > TY_DESCRIPTION_SAFE) {
      let rejected = null;
      try { rejected = await response.clone().json(); } catch (e) { }
      if (isDescriptionRejected(rejected)) {
        addressData.addressDescription = buildTrendyolDescription(address, false, TY_DESCRIPTION_SAFE);
        response = await sendAddress();
      }
    }


    if (!response.ok) {
      let errorMessage = `HTTP ${response.status}: ${response.statusText}`;
      try {
        const errorResult = await response.json();
        const smsMessage = trendyolSmsChallengeMessage(errorResult);
        if (smsMessage) {
          errorMessage = smsMessage;
        } else if (Array.isArray(errorResult)) {
          // Alan hataları [{ field, message }] dizisi olarak gelir
          const fieldError = errorResult.find(item => item && (item.message || item.errorMessage));
          if (fieldError) errorMessage = fieldError.message || fieldError.errorMessage;
        } else if (errorResult.message) {
          errorMessage = errorResult.message;
        } else if (errorResult.errorDetails && errorResult.errorDetails.length > 0) {
          const errorDetail = errorResult.errorDetails[0];
          if (errorDetail.formErrors && errorDetail.formErrors.length > 0) {
            const formError = errorDetail.formErrors[0];
            errorMessage = `${formError.field}: ${formError.message}`;
          } else if (errorDetail.errorMessage) {
            errorMessage = errorDetail.errorMessage;
          }
        }
        console.error(`[TRENDYOL] Hata detayı:`, errorResult);
      } catch (e) {
      }
      throw new Error(errorMessage);
    }

    if (response.status === 204) {
      await sendLogMessage("Adres başarıyla güncellendi", "success", tabId);
      return true;
    }

    let result = null;
    try {
      const text = await response.text();
      if (text && text.trim()) {
        result = JSON.parse(text);
      }
    } catch (e) {
      if (response.status >= 200 && response.status < 300) {
        await sendLogMessage("Adres başarıyla güncellendi", "success", tabId);
        return true;
      }
    }

    if (result) {
      const smsMessage = trendyolSmsChallengeMessage(result);
      if (smsMessage) {
        await sendLogMessage("SMS doğrulama gerekli - adres manuel olarak eklenmelidir", "warning", tabId);
        throw new Error(smsMessage);
      }

      if (result.addresses && result.addresses.length > 0) {
        await sendLogMessage("Adres başarıyla güncellendi", "success", tabId);
        return true;
      }

      if (result.errorDetails && result.errorDetails.length > 0) {
        const errorDetail = result.errorDetails[0];
        let errorMessage = "Adres güncelleme başarısız";
        if (errorDetail.formErrors && errorDetail.formErrors.length > 0) {
          const formError = errorDetail.formErrors[0];
          errorMessage = `${formError.field}: ${formError.message}`;
        } else if (errorDetail.errorMessage) {
          errorMessage = errorDetail.errorMessage;
        }
        throw new Error(errorMessage);
      }
    }

    if (response.status >= 200 && response.status < 300) {
      await sendLogMessage("Adres başarıyla güncellendi", "success", tabId);
      return true;
    }

    throw new Error("Beklenmeyen API yanıtı")
  } catch (error) {
    console.error('Trendyol adres güncelleme hatası:', error);
    await sendLogMessage(`Adres güncellenemedi: ${error.message}`, "error", tabId);
    return false;
  }
}

async function createTrendyolAddress(address, phoneNumber, tabId, countryPhoneCode) {
  try {
    const locationIds = await getTrendyolLocationIds(address);

    if (!locationIds.cityCode || !locationIds.districtId || !locationIds.neighborhoodId) {
      throw new Error("Trendyol için gerekli konum ID'leri bulunamadı");
    }

    const useRandomSpaces = true;

    const processedNeighborhood = addRandomSpacesForTrendyol(address.neighborhood || "", useRandomSpaces, 4);
    const processedStreet = addRandomSpacesForTrendyol(address.street || "", useRandomSpaces, 5);
    const processedBuilding = addRandomSpacesForTrendyol(address.building || "", useRandomSpaces, 3, TY_BUILDING_MAX);
    // Kat ve daireye rastgele boşluk eklenmez: kurye bu iki değeri olduğu gibi görmeli
    const processedApartment = String(address.apartment || "1").trim();
    const processedFloor = String(address.floor || "1").trim();

    let addressLine = `${processedNeighborhood}, ${processedStreet} No:${processedBuilding}`;
    // Boşluklar adres satırını sınırın üstüne taşıyorsa boşluksuz hali kullanılır
    if (addressLine.length > TY_ADDRESS_LINE_MAX) {
      addressLine = `${String(address.neighborhood || "").trim()}, ${String(address.street || "").trim()} No:${String(address.building || "").trim()}`;
    }

    let ownerName = "Kullanıcı";
    let ownerSurname = "Adı";

    let fullName = "";
    if (address.fullname && address.fullname.trim().length > 0) {
      fullName = address.fullname.trim();
    } else if (address.name && address.name.trim().length > 0) {
      fullName = address.name.trim();
    } else if (address.ownerName && address.ownerName.trim().length > 0) {
      fullName = address.ownerName.trim();
    } else if (address.firstName && address.lastName) {
      fullName = `${address.firstName} ${address.lastName}`.trim();
    }

    if (fullName.length > 0) {
      const nameParts = fullName.split(' ').filter(part => part.trim().length > 0);
      if (nameParts.length === 1) {
        ownerName = nameParts[0] || "Kullanıcı";
        ownerSurname = "Adı";
      } else {
        ownerSurname = nameParts[nameParts.length - 1] || "Adı";
        ownerName = nameParts.slice(0, -1).join(' ') || "Kullanıcı";
      }
    }

    if (ownerName.length < 2) ownerName = "Kullanıcı";
    if (ownerSurname.length < 2) ownerSurname = "Adı";
    if (ownerName.length > 30) ownerName = ownerName.substring(0, 30);
    if (ownerSurname.length > 30) ownerSurname = ownerSurname.substring(0, 30);

    const processedOwnerName = addRandomSpacesForTrendyol(ownerName, useRandomSpaces, 2, TY_NAME_MAX);
    const processedOwnerSurname = addRandomSpacesForTrendyol(ownerSurname, useRandomSpaces, 2, TY_NAME_MAX);

    const generateRandomString = (length) => {
      const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
      let result = '';
      for (let i = 0; i < length; i++) {
        result += chars.charAt(Math.floor(Math.random() * chars.length));
      }
      return result;
    };

    const addressTitle = generateRandomString(6);
    // Başlık zaten her seferinde rastgele üretilir; boşluk eklenmez
    const processedAddressTitle = addressTitle;

    const useCleanAddress = true;

    const finalAddressDescription = buildTrendyolDescription(address, useRandomSpaces);

    const addressData = {
      name: processedOwnerName,
      surname: processedOwnerSurname,
      phone: phoneNumber,
      apartmentNumber: processedBuilding,
      floor: processedFloor,
      doorNumber: processedApartment,
      addressName: processedAddressTitle,
      addressDescription: finalAddressDescription,
      addressLine: addressLine,
      cityId: locationIds.cityCode,
      districtId: locationIds.districtId,
      neighborhoodId: locationIds.neighborhoodId,
      latitude: parseFloat(address.latitude).toString(),
      longitude: parseFloat(address.longitude).toString(),
      countryCode: "TR",
      elevatorAvailable: false
    };

    if (countryPhoneCode && countryPhoneCode !== "+90") {
      addressData.countryPhoneCode = countryPhoneCode;
    }

    const sendAddress = async () => fetch('https://api.tgoapis.com/web-user-apimemberaddress-santral/addresses', {
      method: 'POST',
      headers: {
        'Authorization': await getTrendyolAuthHeader(),
        'Content-Type': 'application/json',
        'Accept': 'application/json, text/plain, */*',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Safari/537.36 Edg/138.0.0.0',
        'sec-ch-ua-platform': '"Windows"',
        'sec-ch-ua': '"Not)A;Brand";v="8", "Chromium";v="138", "Microsoft Edge";v="138"',
        'sec-ch-ua-mobile': '?0',
        'origin': 'https://tgoyemek.com',
        'sec-fetch-site': 'cross-site',
        'sec-fetch-mode': 'cors',
        'sec-fetch-dest': 'empty',
        'accept-encoding': 'gzip, deflate, br, zstd',
        'accept-language': 'tr,en;q=0.9,en-GB;q=0.8,en-US;q=0.7',
        'priority': 'u=1, i'
      },
      body: JSON.stringify(addressData)
    });
    let response = await sendAddress();

    // Trendyol tarifi uzun bulursa (sınırı sıkılaştırırsa) bildirdiği 250 sınırına göre kısaltıp bir kez daha dener
    if (response.status === 400 && finalAddressDescription.length > TY_DESCRIPTION_SAFE) {
      let rejected = null;
      try { rejected = await response.clone().json(); } catch (e) { }
      if (isDescriptionRejected(rejected)) {
        addressData.addressDescription = buildTrendyolDescription(address, false, TY_DESCRIPTION_SAFE);
        response = await sendAddress();
      }
    }

    if (!response.ok) {
      let errorMessage = `HTTP ${response.status}: ${response.statusText}`;
      try {
        const errorResult = await response.json();
        const smsMessage = trendyolSmsChallengeMessage(errorResult);
        if (smsMessage) {
          errorMessage = smsMessage;
        } else if (Array.isArray(errorResult)) {
          // Alan hataları [{ field, message }] dizisi olarak gelir
          const fieldError = errorResult.find(item => item && (item.message || item.errorMessage));
          if (fieldError) errorMessage = fieldError.message || fieldError.errorMessage;
        } else if (errorResult.message) {
          errorMessage = errorResult.message;
        } else if (errorResult.errorDetails && errorResult.errorDetails.length > 0) {
          const errorDetail = errorResult.errorDetails[0];
          if (errorDetail.formErrors && errorDetail.formErrors.length > 0) {
            const formError = errorDetail.formErrors[0];
            errorMessage = `${formError.field}: ${formError.message}`;
          } else if (errorDetail.errorMessage) {
            errorMessage = errorDetail.errorMessage;
          }
        }
        console.error(`[TRENDYOL] Adres oluşturma hata detayı:`, errorResult);
      } catch (e) {
      }
      throw new Error(errorMessage);
    }

    let result = null;
    try {
      const text = await response.text();
      if (text && text.trim()) {
        result = JSON.parse(text);
      }
    } catch (e) {
    }

    const smsMessage = trendyolSmsChallengeMessage(result);
    if (smsMessage) {
      throw new Error(smsMessage);
    }

    if (response.status >= 200 && response.status < 300) {
      await sendLogMessage("Adresiniz kaydedildi", "success", tabId);
      return true;
    }

    throw new Error("Beklenmeyen API yanıtı");
  } catch (error) {
    console.error('Trendyol adres oluşturma hatası:', error);
    const raw = error && error.message ? String(error.message) : "";
    if (/sms/i.test(raw)) {
      await sendLogMessage("SMS doğrulama istendi. Adresi Trendyol hesabınızdan kendiniz eklemeniz gerekiyor.", "warning", tabId);
    } else {
      await sendLogMessage("Adresiniz kaydedilemedi. Tekrar deneyin.", "error", tabId);
    }
    return false;
  }
}

async function getTrendyolAuthHeader() {
  return new Promise(resolve => {
    chrome.cookies.get({ url: 'https://tgoyemek.com', name: 'tgo-token' }, cookie => {
      if (cookie && cookie.value) {
        resolve(`bearer ${cookie.value}`);
      } else {
        chrome.cookies.get({ url: 'https://tgoyemek.com', name: 'access_token' }, fallbackCookie => {
          if (fallbackCookie && fallbackCookie.value) {
            resolve(`bearer ${fallbackCookie.value}`);
          } else {
            Promise.resolve(chrome.storage.local.get('tyWebToken'))
              .then(s => resolve(s && s.tyWebToken ? `bearer ${s.tyWebToken}` : ''))
              .catch(() => resolve(''));
          }
        });
      }
    });
  });
}

async function generateTrendyolDeviceSignals(options = {}) {
  try {
    const response = await fetch('https://bikupon.co/api/generate-signals', {
      method: 'GET',
      headers: {
        'Content-Type': 'application/json'
      },
    });
    
    const result = await response.json();
    
    if (result.success) {
      return result.data;
    } else {
      throw new Error(result.error || 'Device signals generation failed');
    }
  } catch (error) {
    console.error('Device signals generation error:', error);
  }
}

async function getTrendyolLocationIds(address) {
  try {
    const cityName = address.city || address.province;
    const cities = await fetchTrendyolCities();
    const matchedCity = findMatchInTrendyolData(cities, cityName);

    if (!matchedCity) {
      throw new Error(`Trendyol için şehir bulunamadı: ${cityName}`);
    }

    const districts = await fetchTrendyolDistricts(matchedCity.id);
    const matchedDistrict = findMatchInTrendyolData(districts, address.district);

    if (!matchedDistrict) {
      throw new Error(`Trendyol için ilçe bulunamadı: ${address.district}`);
    }

    const neighborhoods = await fetchTrendyolNeighborhoods(matchedDistrict.id);
    const matchedNeighborhood = findMatchInTrendyolData(neighborhoods, address.neighborhood);

    if (!matchedNeighborhood) {
      throw new Error(`Trendyol için mahalle bulunamadı: ${address.neighborhood}`);
    }

    return {
      cityCode: matchedCity.id,
      districtId: matchedDistrict.id,
      neighborhoodId: matchedNeighborhood.id
    };
  } catch (error) {
    console.error("Trendyol lokasyon ID'leri alınamadı:", error);
    throw error;
  }
}

async function fetchTrendyolCities() {
  try {
    const response = await fetch('https://api.tgoapis.com/web-user-apimemberaddress-santral/cities', {
      method: 'GET',
      headers: {
        'Authorization': await getTrendyolAuthHeader(),
        'Accept': 'application/json, text/plain, */*',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Safari/537.36 Edg/138.0.0.0',
        'sec-ch-ua-platform': '"Windows"',
        'sec-ch-ua': '"Not)A;Brand";v="8", "Chromium";v="138", "Microsoft Edge";v="138"',
        'sec-ch-ua-mobile': '?0',
        'origin': 'https://tgoyemek.com',
        'sec-fetch-site': 'cross-site',
        'sec-fetch-mode': 'cors',
        'sec-fetch-dest': 'empty',
        'accept-encoding': 'gzip, deflate, br, zstd',
        'accept-language': 'tr,en;q=0.9,en-GB;q=0.8,en-US;q=0.7',
        'priority': 'u=1, i'
      }
    });

    if (!response.ok) {
      throw new Error(`Trendyol şehir verisi alınamadı: ${response.status}`);
    }

    const data = await response.json();
    return data?.cities || [];
  } catch (error) {
    console.error("Trendyol şehir verisi alma hatası:", error);
    return [];
  }
}

async function fetchTrendyolDistricts(cityId) {
  try {
    const response = await fetch(`https://api.tgoapis.com/web-user-apimemberaddress-santral/cities/${cityId}/districts`, {
      method: 'GET',
      headers: {
        'Authorization': await getTrendyolAuthHeader(),
        'Accept': 'application/json'
      }
    });

    if (!response.ok) {
      throw new Error(`Trendyol ilçe verisi alınamadı: ${response.status}`);
    }

    const data = await response.json();
    return data?.districts || [];
  } catch (error) {
    console.error(`Trendyol ilçe verisi alma hatası (cityId: ${cityId}):`, error);
    return [];
  }
}

async function fetchTrendyolNeighborhoods(districtId) {
  try {
    const response = await fetch(`https://api.tgoapis.com/web-user-apimemberaddress-santral/districts/${districtId}/neighborhoods`, {
      method: 'GET',
      headers: {
        'Authorization': await getTrendyolAuthHeader(),
        'Accept': 'application/json'
      }
    });

    if (!response.ok) {
      throw new Error(`Trendyol mahalle verisi alınamadı: ${response.status}`);
    }

    const data = await response.json();
    return data?.neighborhoods || [];
  } catch (error) {
    console.error(`Trendyol mahalle verisi alma hatası (districtId: ${districtId}):`, error);
    return [];
  }
}

function findMatchInTrendyolData(dataArray, nameToMatch) {
  if (!nameToMatch || !dataArray || dataArray.length === 0) {
    return null;
  }

  function simplifyText(text) {
    return text.toLowerCase()
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[\u0130\u0049]/g, 'i')
      .replace(/[\u0131]/g, 'i')
      .replace(/[^a-z0-9]/g, '');
  }

  function cleanNeighborhoodSuffix(text) {
    return text
      .replace(/\s*(mah|mahallesi|mahalle|mh\.?|köy|köyü|beldesi|kasabası)\s*$/gi, '')
      .trim();
  }

  const searchBaseName = cleanNeighborhoodSuffix(nameToMatch);
  const simplifiedSearch = simplifyText(searchBaseName);


  let match = dataArray.find(item => {
    const itemBaseName = cleanNeighborhoodSuffix(item.name);
    const simplifiedItemName = simplifyText(itemBaseName);
    const isExactMatch = simplifiedItemName === simplifiedSearch;

    if (isExactMatch) {
    }

    return isExactMatch;
  });

  if (!match) {
    match = dataArray.find(item => {
      const itemBaseName = cleanNeighborhoodSuffix(item.name);
      const simplifiedItemName = simplifyText(itemBaseName);

      const startsWithMatch = simplifiedItemName.startsWith(simplifiedSearch) ||
        simplifiedSearch.startsWith(simplifiedItemName);

      if (startsWithMatch) {
      }

      return startsWithMatch;
    });
  }

  if (!match && simplifiedSearch.length >= 3) {
    match = dataArray.find(item => {
      const itemBaseName = cleanNeighborhoodSuffix(item.name);
      const simplifiedItemName = simplifyText(itemBaseName);

      const includesMatch = simplifiedItemName.includes(simplifiedSearch) ||
        simplifiedSearch.includes(simplifiedItemName);

      if (includesMatch) {
      }

      return includesMatch;
    });
  }

  if (!match && simplifiedSearch.length >= 4) {
    function levenshteinDistance(a, b) {
      const matrix = [];
      for (let i = 0; i <= b.length; i++) {
        matrix[i] = [i];
      }
      for (let j = 0; j <= a.length; j++) {
        matrix[0][j] = j;
      }
      for (let i = 1; i <= b.length; i++) {
        for (let j = 1; j <= a.length; j++) {
          if (b.charAt(i - 1) === a.charAt(j - 1)) {
            matrix[i][j] = matrix[i - 1][j - 1];
          } else {
            matrix[i][j] = Math.min(
              matrix[i - 1][j - 1] + 1,
              matrix[i][j - 1] + 1,
              matrix[i - 1][j] + 1
            );
          }
        }
      }
      return matrix[b.length][a.length];
    }

    let bestMatch = null;
    let bestDistance = Infinity;
    const maxDistance = Math.floor(simplifiedSearch.length * 0.3);

    dataArray.forEach(item => {
      const itemBaseName = cleanNeighborhoodSuffix(item.name);
      const simplifiedItemName = simplifyText(itemBaseName);

      const distance = levenshteinDistance(simplifiedSearch, simplifiedItemName);

      if (distance <= maxDistance && distance < bestDistance) {
        bestDistance = distance;
        bestMatch = item;
      }
    });

    if (bestMatch) {
      match = bestMatch;
    }
  }

  return match || null;
}

function getClosestCityId(cityName) {
  const cities = {
    "Adana": 1,
    "Adıyaman": 2,
    "Afyonkarahisar": 3,
    "Ağrı": 4,
    "Amasya": 5,
    "Ankara": 6,
    "Antalya": 7,
    "Artvin": 8,
    "Aydın": 9,
    "Balıkesir": 10,
    "Bilecik": 11,
    "Bingöl": 12,
    "Bitlis": 13,
    "Bolu": 14,
    "Burdur": 15,
    "Bursa": 16,
    "Çanakkale": 17,
    "Çankırı": 18,
    "Çorum": 19,
    "Denizli": 20,
    "Diyarbakır": 21,
    "Edirne": 22,
    "Elazığ": 23,
    "Erzincan": 24,
    "Erzurum": 25,
    "Eskişehir": 26,
    "Gaziantep": 27,
    "Giresun": 28,
    "Gümüşhane": 29,
    "Hakkari": 30,
    "Hatay": 31,
    "Isparta": 32,
    "Mersin": 33,
    "İstanbul": 34,
    "İzmir": 35,
    "Kars": 36,
    "Kastamonu": 37,
    "Kayseri": 38,
    "Kırklareli": 39,
    "Kırşehir": 40,
    "Kocaeli": 41,
    "Konya": 42,
    "Kütahya": 43,
    "Malatya": 44,
    "Manisa": 45,
    "Kahramanmaraş": 46,
    "Mardin": 47,
    "Muğla": 48,
    "Muş": 49,
    "Nevşehir": 50,
    "Niğde": 51,
    "Ordu": 52,
    "Rize": 53,
    "Sakarya": 54,
    "Samsun": 55,
    "Siirt": 56,
    "Sinop": 57,
    "Sivas": 58,
    "Tekirdağ": 59,
    "Tokat": 60,
    "Trabzon": 61,
    "Tunceli": 62,
    "Şanlıurfa": 63,
    "Uşak": 64,
    "Van": 65,
    "Yozgat": 66,
    "Zonguldak": 67,
    "Aksaray": 68,
    "Bayburt": 69,
    "Karaman": 70,
    "Kırıkkale": 71,
    "Batman": 72,
    "Şırnak": 73,
    "Bartın": 74,
    "Ardahan": 75,
    "Iğdır": 76,
    "Yalova": 77,
    "Karabük": 78,
    "Kilis": 79,
    "Osmaniye": 80,
    "Düzce": 81
  };

  if (cities[cityName]) {
    return cities[cityName];
  }

  const cityNameLower = cityName.toLowerCase();
  for (const [city, id] of Object.entries(cities)) {
    if (cityNameLower.includes(city.toLowerCase()) || city.toLowerCase().includes(cityNameLower)) {
      return id;
    }
  }

  return 34;
}

function checkAndManageAuthRules() {
  chrome.cookies.get({ url: 'https://www.yemeksepeti.com', name: 'access_token' }, function (accessToken) {
    if (!accessToken || !accessToken.value) {
      RequestHeaderManager.updateDynamicRules({
        removeRuleIds: [3333, 4444, 5555],
        addRules: []
      }).then(() => {
      });
    }
  });
}

chrome.tabs.onUpdated.addListener(function (tabId, changeInfo, tab) {
  if (changeInfo.status === 'complete' && tab.url && tab.url.includes('yemeksepeti.com')) {
    checkAndManageAuthRules();
  }
  if (changeInfo.status === 'complete' && tab.url) {
    _uberOnUpdatedHandler(tabId, changeInfo, tab).catch(() => {});
  }
});

setInterval(checkAndManageAuthRules, 5 * 60 * 1000);

let ysVoucherMap = {};

let ysVendorDeliveryFees = {};

function _buildYsRespProductBg(p) {
  const result = {
    discount: null,
    special_instructions: p.special_instructions || '',
    variation_name: p.variation_name || '',
    sold_out_option: p.sold_out_option || 'CANCEL',
    toppings: (p.toppings || []).map(t => ({
      name: t.name || '', price: t.price || 0, original_price: t.original_price || 0,
      id: t.id, is_available: true, quantity: t.quantity || 1
    })),
    price: p.price || 0,
    packaging_price: p.packaging_charge || 0,
    original_price: p.original_price || p.price || 0,
    quantity: p.quantity || 1,
    quantity_auto_added: 0,
    id: p.id,
    variation_id: p.variation_id,
    is_available: true
  };
  if (p.group_id != null) result.group_id = p.group_id;
  if (Array.isArray(p.products) && p.products.length > 0) result.products = p.products.map(sp => _buildYsRespProductBg(sp));
  return result;
}

function generateYsCalculateFakeResponseBg(requestBody) {
  let parsedBody = {};
  try {
    parsedBody = typeof requestBody === 'string' ? JSON.parse(requestBody) : (requestBody || {});
  } catch (e) {}

  const voucherCode = (parsedBody.voucher || '').trim();
  const hasVoucher = voucherCode !== '';
  const _voucherInfoBg = hasVoucher && ysVoucherMap ? ysVoucherMap[voucherCode.toLowerCase()] : null;
  const VOUCHER_DISCOUNT = _voucherInfoBg ? (_voucherInfoBg.discount || 0) : 0;

  const products = parsedBody.products || [];
  const responseProducts = products.map(p => _buildYsRespProductBg(p));

  function _calcLineTotal(p) {
    const qty = p.quantity || 1;
    const toppingsPrice = (p.toppings || []).reduce((s, t) => s + (t.price || 0) * (t.quantity || 1), 0);
    const subProdsPrice = Array.isArray(p.products) ? p.products.reduce((s, sp) => s + _calcLineTotal(sp), 0) : 0;
    return ((p.price || 0) + toppingsPrice + subProdsPrice) * qty;
  }
  function _calcLineTotalOrig(p) {
    const qty = p.quantity || 1;
    const toppingsOrig = (p.toppings || []).reduce((s, t) => s + ((t.original_price || 0) > 0 ? t.original_price : (t.price || 0)) * (t.quantity || 1), 0);
    const subProdsOrig = Array.isArray(p.products) ? p.products.reduce((s, sp) => s + _calcLineTotalOrig(sp), 0) : 0;
    const baseOrig = (p.original_price || 0) > (p.price || 0) ? (p.original_price || 0) : (p.price || 0);
    return (baseOrig + toppingsOrig + subProdsOrig) * qty;
  }
  const discountedSubtotal = parseFloat(products.reduce((s, p) => s + _calcLineTotal(p), 0).toFixed(2));
  const originalSubtotal   = parseFloat(products.reduce((s, p) => s + _calcLineTotalOrig(p), 0).toFixed(2));
  const productDiscount    = parseFloat((originalSubtotal - discountedSubtotal).toFixed(2));
  const voucherDiscount    = hasVoucher ? Math.min(VOUCHER_DISCOUNT, discountedSubtotal) : 0;

  const vendor = parsedBody.vendor || {};
  const vertical = vendor.vertical || '';
  const packagingQty = vertical === 'darkstores' ? products.length
                     : vertical === 'supermarket' ? 1
                     : 0;
  const packagingCharge = parseFloat((packagingQty * 1.00).toFixed(2));
  const vendorCode = (vendor.code || '').toLowerCase();
  const deliveryFee = (ysVendorDeliveryFees && vendorCode && ysVendorDeliveryFees[vendorCode] != null)
    ? ysVendorDeliveryFees[vendorCode]
    : 0;

  const payableTotal       = parseFloat((discountedSubtotal + packagingCharge + deliveryFee - voucherDiscount).toFixed(2));
  const payableWithoutVoucher = parseFloat((discountedSubtotal + packagingCharge + deliveryFee).toFixed(2));
  const crossedOutTotal    = parseFloat((originalSubtotal + packagingCharge + deliveryFee).toFixed(2));
  const totalSavings       = parseFloat((productDiscount + voucherDiscount).toFixed(2));
  const minimumOrderAmount = 300.00;

  const now = new Date();
  const pad = n => String(n).padStart(2, '0');
  const offset = -now.getTimezoneOffset();
  const sign = offset >= 0 ? '+' : '-';
  const absOffset = Math.abs(offset);
  const tzStr = `${sign}${pad(Math.floor(absOffset / 60))}:${pad(absOffset % 60)}`;
  const orderTime = `${now.getFullYear()}-${pad(now.getMonth()+1)}-${pad(now.getDate())}T${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}${tzStr}`;

  return {
    joker: null,
    dynamic_pricing: {
      customer_tag: { tag: '', variant: '' },
      price_reasons: ['hva_acquisition'],
      fleet_utilization: 0,
      subscription_benefits_applied: false,
      subscription_service_fee_benefits_applied: false
    },
    upselling: null,
    voucher: hasVoucher ? {
      percentage: null,
      construct_id: null,
      voucher_type: 'amount',
      type: 'amount',
      end_date: '',
      description: voucherDiscount + " TL indirim kazandınız!",
      code: voucherCode,
      banned_products: [],
      amount: VOUCHER_DISCOUNT,
      value: VOUCHER_DISCOUNT,
      is_pro_voucher: false,
      applied: voucherDiscount > 0
    } : null,
    small_order_fee: {
      hard_minimum_order_value: { amount: minimumOrderAmount, fee: 0 },
      soft_minimum_order_value: { amount: 0, fee: 0 },
      cap: 0
    },
    order_time: orderTime,
    products: responseProducts,
    expedition: {
      free_delivery_label: 'NEXTGEN_HVA_ACQUISITION_FD',
      time: 20,
      delivery_duration_range: { lower_limit_in_minutes: 15, upper_limit_in_minutes: 25 },
      timepicker: [],
      packaging_charge_details: packagingQty > 0 ? { quantity: packagingQty } : null,
      rider_tip: null,
      delivery_option: 'standard',
      type: 'delivery',
      available_delivery_options: [
        {
          time: 15,
          time_range: { lower_limit_in_minutes: 10, upper_limit_in_minutes: 20 },
          type: 'priority',
          fee: 19.99,
          total_fee: 19.99,
          original_delivery_option_fee: 19.99
        },
        {
          time: 20,
          time_range: { lower_limit_in_minutes: 15, upper_limit_in_minutes: 25 },
          type: 'standard',
          fee: deliveryFee,
          total_fee: deliveryFee,
          original_delivery_option_fee: deliveryFee
        }
      ],
      adjustments: {
        next_discount: { difference: 0, discount: 0, progress_percentage: 100, is_free: deliveryFee === 0, show_message: false },
        current_discount: 0
      },
      selected_delivery_option: { type: 'standard', delivery_fee: deliveryFee, delivery_fee_discount: 0, delivery_fee_without_discount: deliveryFee },
      original_delivery_fee: deliveryFee,
      packaging_charge: packagingCharge,
      delivery_fee: deliveryFee
    },
    payment: {
      methods: [],
      loyalty: {
        balance: null,
        earning_type: '',
        selected_promotion_id: '',
        partner_name: '',
        buckets: null,
        promotions: null,
        discount: 0,
        earned: 0,
        points: 0
      },
      service_fee: 0,
      subtotal: originalSubtotal,
      discounted_subtotal: discountedSubtotal,
      vat_total: parseFloat((discountedSubtotal * (1 - 1/1.1)).toFixed(2)),
      discount: productDiscount,
      payable_total: payableTotal,
      payable_total_without_voucher: payableWithoutVoucher,
      crossed_out_total: crossedOutTotal,
      total_savings: totalSavings,
      total: crossedOutTotal
    },
    payment_limits: [
      { limit_amount: parseFloat((discountedSubtotal - voucherDiscount).toFixed(2)), limit_code: 'foodafterdiscount' },
      { limit_amount: payableTotal, limit_code: 'orderamountwithoutpaymentfee' }
    ],
    minimum_order_value: { amount: minimumOrderAmount, fee: 0 }
  };
}

const YS_CALC_APP_VERSION = '26.36.0';
const YS_CALC_BUILD_NUMBER = '263600204';
let ysCalculateProxySession = null;

function decodeJwtPayloadSafe(token) {
  try {
    const part = String(token).split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const pad = part + '='.repeat((4 - part.length % 4) % 4);
    return JSON.parse(atob(pad));
  } catch (e) {
    return null;
  }
}

function sdkToAndroidRelease(sdk) {
  const map = { 28: '9', 29: '10', 30: '11', 31: '12', 32: '12', 33: '13', 34: '14', 35: '15' };
  return map[parseInt(sdk, 10)] || '14';
}

function generateYsPxHello() {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  const length = Math.random() < 0.5 ? 50 : 54;
  let result = '';
  for (let i = 0; i < length; i++) {
    result += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return result;
}

function generateYsPxOriginalToken() {
  const part2 = generateRandomHex(64);
  const part3 = btoa(generateRandomHex(32)).replace(/=/g, '');
  const part5 = btoa(generateRandomHex(128)).replace(/=/g, '');
  return `3:${part2}:${part3}:1000:${part5}`;
}

function createYsCalculateProxyExtra() {
  const sessionId = generateRandomHex(32);
  const currentTime = Date.now();
  const perseusTimestamp = Math.floor(Math.random() * 55834574556737536) + 100000000000000000;
  const perseusClientId = currentTime + '.' + perseusTimestamp + '.' + generateRandomString(10);
  const sessionLength = Math.random() < 0.5 ? 16 : 18;
  const sessionTimestamp = sessionLength === 16
    ? Math.floor(Math.random() * 8796093022208000) + 1000000000000000
    : Math.floor(Math.random() * 55834574556737536) + 100000000000000000;
  const perseusSessionId = currentTime + 1000 + '.' + sessionTimestamp + '.' + generateRandomString(10);
  const dpsSessionId = btoa(JSON.stringify({
    session_id: sessionId,
    perseus_id: perseusClientId,
    timestamp: Math.floor(currentTime / 1000)
  }));
  return {
    pxVid: generateUUID(),
    pxDeviceFp: generateRandomHex(16),
    perseusClientId,
    perseusSessionId,
    dpsSessionId,
    adjustAdId: generateRandomHex(32)
  };
}

function buildYsCalculateProxyHeaders(request, token, device) {
  if (!ysCalculateProxySession) {
    const extra = createYsCalculateProxyExtra();
    ysCalculateProxySession = {
      deviceId: device.deviceId,
      brand: device.manufacturer || 'samsung',
      model: device.model || 'SM-S911B',
      androidRelease: sdkToAndroidRelease(device.apiLevel || '34'),
      platformVersion: String(device.apiLevel || '34'),
      appVersion: YS_CALC_APP_VERSION,
      buildNumber: YS_CALC_BUILD_NUMBER,
      userAgent: `Android-app-${YS_CALC_APP_VERSION}(${YS_CALC_BUILD_NUMBER})`,
      pxVid: extra.pxVid,
      pxDeviceFp: extra.pxDeviceFp,
      pxAuthorization: '3',
      perseusClientId: extra.perseusClientId,
      perseusSessionId: extra.perseusSessionId,
      dpsSessionId: extra.dpsSessionId,
      adjustAdId: extra.adjustAdId
    };
  }
  const s = ysCalculateProxySession;
  const payload = token ? decodeJwtPayloadSafe(token) : null;
  const custCode = (payload && payload.user_id) ? String(payload.user_id) : '';
  const tokenExpired = !!(payload && payload.exp && (Date.now() / 1000) >= payload.exp);
  const traceId = generateRandomHex(32);
  const spanId = generateRandomHex(16);

  const headers = {
    'user-agent': s.userAgent,
    'x-fp-api-key': 'android',
    'platform': 'android',
    'app-name': 'com.inovel.app.yemeksepeti',
    'app-flavor': 'yemeksepeti',
    'app-build': s.buildNumber,
    'app-version': s.appVersion,
    'build-number': s.buildNumber,
    'build-type': 'release',
    'release-lane': 'production',
    'platform-version': s.platformVersion,
    'content-type': 'application/json; charset=UTF-8',
    'x-pd-language-id': '2',
    'api-client-version': '5.0',
    'android-mobile-service-provider': 'gms',
    'device-performance-class': 'high',
    'cust-code': custCode,
    'device-make': s.brand,
    'device-model': s.model,
    'device-id': s.deviceId,
    'em-request-identifier': generateUUID(),
    'sentry-trace': traceId + '-' + spanId + '-0',
    'baggage': 'sentry-environment=production,sentry-public_key=385c49e6b6c4484d8362abae622b3f0b,sentry-release=com.inovel.app.yemeksepeti%40' + s.appVersion + ',sentry-transaction=perseus_interceptor,sentry-sample_rate=0,sentry-sampled=false,sentry-trace_id=' + traceId + ',sentry-span_id=' + spanId,
    'x-px-mobile-sdk-version': '3.3.3',
    'x-px-os': 'Android',
    'x-px-os-version': s.androidRelease,
    'x-px-device-model': s.model,
    'x-px-vid': s.pxVid,
    'x-px-uuid': generateUUID(),
    'x-px-device-fp': s.pxDeviceFp,
    'x-px-authorization': s.pxAuthorization,
    'x-px-original-token': generateYsPxOriginalToken(),
    'x-px-hello': generateYsPxHello(),
    'perseus-client-id': s.perseusClientId,
    'perseus-session-id': s.perseusSessionId,
    'adjust-ad-id': s.adjustAdId,
    'dps-session-id': s.dpsSessionId,
    'x-okcronet-trace': 'cartCalculate',
    'x-okcronet-priority': 'high'
  };

  if (token && !tokenExpired) {
    headers['authorization'] = 'Bearer ' + token;
  }

  const eks = 'mnpaaa';
  if (typeof generateYemeksepetiRSig !== 'undefined') {
    const sigResult = generateYemeksepetiRSig({
      url: request.url,
      method: 'POST',
      eks: eks,
      body: request.body || ''
    });
    if (sigResult && sigResult.success) {
      headers['r-sig'] = sigResult['R-Sig'] || sigResult.signature;
      headers['rts'] = sigResult.Rts;
      headers['ruid'] = String(sigResult.Ruid);
      headers['eks'] = sigResult.Eks || eks;
    }
  }
  return headers;
}

async function resolveYsProxyAccessToken() {
  const accessTokenCookie = await new Promise(resolve => {
    chrome.cookies.get({ url: 'https://www.yemeksepeti.com', name: 'access_token' }, resolve);
  });
  let token = accessTokenCookie?.value || access_token_global || '';
  if (!token || token === 'dummy') {
    const webTokenCookie = await new Promise(resolve => {
      chrome.cookies.get({ url: 'https://www.yemeksepeti.com', name: 'token' }, resolve);
    });
    if (webTokenCookie?.value && webTokenCookie.value !== 'dummy') {
      token = webTokenCookie.value;
    }
  }
  return { token, rawAccessToken: accessTokenCookie?.value || '' };
}

const YS_PROXY_NET_RULE_ID = 7701;

function ysProxySecHeadersToRemove() {
  return [
    'sec-ch-ua', 'sec-ch-ua-mobile', 'sec-ch-ua-platform',
    'sec-ch-ua-arch', 'sec-ch-ua-bitness', 'sec-ch-ua-full-version',
    'sec-ch-ua-full-version-list', 'sec-ch-ua-model', 'sec-ch-ua-wow64',
    'sec-ch-ua-platform-version', 'sec-ch-ua-form-factor',
    'sec-ch-ua-viewport-width', 'sec-ch-ua-dpr', 'sec-ch-ua-resolution',
    'sec-ch-ua-ua',
    'sec-fetch-dest', 'sec-fetch-mode', 'sec-fetch-site',
    'sec-fetch-user', 'sec-fetch-storage-access',
    'priority',
    'origin'
  ].map(header => ({ header, operation: 'remove' }));
}

async function ensureYsProxyNetRule(userAgent) {
  const ua = userAgent || `Android-app-${YS_CALC_APP_VERSION}(${YS_CALC_BUILD_NUMBER})`;
  const rule = {
    id: YS_PROXY_NET_RULE_ID,
    priority: 100,
    action: {
      type: 'modifyHeaders',
      requestHeaders: [
        ...ysProxySecHeadersToRemove(),
        { header: 'user-agent', operation: 'set', value: ua },
        { header: 'accept-encoding', operation: 'set', value: 'gzip, deflate, br' }
      ]
    },
    condition: {
      urlFilter: '||tr.fd-api.com/',
      initiatorDomains: [chrome.runtime.id],
      excludedRequestMethods: ['options']
    }
  };
  await RequestHeaderManager.updateSessionRules({
    removeRuleIds: [YS_PROXY_NET_RULE_ID],
    addRules: [rule]
  });
}

async function handleYsProxyRequest(request, sendResponse, tabId) {
  try {
    if (!request.url) {
      throw new Error('URL eksik');
    }

    if (request.url.includes('cart/calculate')) {
      const { token } = await resolveYsProxyAccessToken();
      if (!token || token === 'dummy') {
        throw new Error('Access token not found for calculate');
      }
      const device = getOrCreateDeviceInfo();
      const calcHeaders = buildYsCalculateProxyHeaders(request, token, device);
      try {
        await ensureYsProxyNetRule(calcHeaders['user-agent']);
      } catch (ruleErr) {
        console.warn('YS proxy header kuralı kurulamadı:', ruleErr);
      }
      const calcResp = await fetch(request.url, {
        method: request.method || 'POST',
        headers: calcHeaders,
        body: request.body,
        credentials: 'include'
      });
      const calcRespHeaders = {};
      calcResp.headers.forEach((v, k) => { calcRespHeaders[k.toLowerCase()] = v; });
      const calcData = await calcResp.text().catch(() => '');
      sendResponse({
        success: true,
        status: calcResp.status,
        statusText: calcResp.statusText,
        headers: calcRespHeaders,
        requestHeaders: calcHeaders,
        data: calcData
      });
      return;
    }

    let finalUrl = request.url;
    if (finalUrl.includes('/api/v6/incentives-wallet/vouchers')) {
      try {
        const u = new URL(finalUrl);
        u.searchParams.set('platform', 'android_native_app');
        u.searchParams.set('statuses', 'APPLICABLE,NOT_APPLICABLE');
        u.searchParams.set('language_id', '2');
        finalUrl = u.toString();
      } catch(e) {
        finalUrl = finalUrl.replace('platform=web_frontend', 'platform=android_native_app');
      }
    }

    const accessTokenCookie = await new Promise(resolve => {
      chrome.cookies.get({ url: 'https://www.yemeksepeti.com', name: 'access_token' }, resolve);
    });
    const rawAccessToken = accessTokenCookie?.value || '';
    let token = rawAccessToken;
    if (!token) {
      if (access_token_global) {
        token = access_token_global;
      } else {
        throw new Error('Access token not found in cookies or global variable.');
      }
    }

    if (!token || token === 'dummy') {
      const webTokenCookie = await new Promise(resolve => {
        chrome.cookies.get({ url: 'https://www.yemeksepeti.com', name: 'token' }, resolve);
      });
      if (webTokenCookie?.value && webTokenCookie.value !== 'dummy') {
        token = webTokenCookie.value;
      }
    }

    const device = getOrCreateDeviceInfo();

    const custCode = getUserIdFromToken(token);

    const eksValue = generateRandomEks();

    const adjustAdId = generateRandomHex(32);

    const pxVid = generateUUID();
    const pxUuid = generateUUID();
    const pxOsVersion = String(Math.max(1, apiLevelToAndroidVersion(device.apiLevel || 35)));
    const pxDeviceFp = generateRandomHex(16);
    const pxOriginalToken = `3:${generateRandomHex(64)}:${btoa(generateRandomHex(32)).replace(/=/g, '')}:1000:${btoa(generateRandomHex(128)).replace(/=/g, '')}`;

    const _genPerseusId = () => {
      const ts = Date.now(); let d = ''; while (d.length < 18) d += Math.floor(Math.random()*10);
      const c='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'; let r='';
      for (let i=0;i<10;i++) r+=c[Math.floor(Math.random()*c.length)];
      return `${ts}.${d.slice(0,18)}.${r}`;
    };
    const _reqHeader = (name) => {
      const h = request.headers || {};
      const key = Object.keys(h).find(k => k.toLowerCase() === name.toLowerCase() && h[k]);
      return key ? h[key] : '';
    };
    const perseusClientId  = _reqHeader('Perseus-Client-Id')  || _genPerseusId();
    const perseusSessionId = _reqHeader('Perseus-Session-Id') || _genPerseusId();
    const dpsSessionId     = _reqHeader('Dps-Session-Id')
      || btoa(JSON.stringify({ session_id: generateRandomHex(32), perseus_id: perseusClientId, timestamp: Math.floor(Date.now()/1000) }));

    const _traceId = generateRandomHex(32);

    let headers = {
      "X-Reorder-Origin": "",
      "X-Pd-Language-Id": "2",
      "Api-Client-Version": "5.0",
      "Device-Make": device.manufacturer || "samsung",
      "Device-Model": device.model || "SM-S911B",
      "Device-Id": device.deviceId,
      "App-Name": "com.inovel.app.yemeksepeti",
      "App-Flavor": "yemeksepeti",
      "User-Agent": `Android-app-26.11.0(261100154)`,
      "Build-Number": "261100154",
      "Build-Type": "release",
      "Release-Lane": "production",
      "Platform": "android",
      "Platform-Version": device.apiLevel || "35",
      "Android-Mobile-Service-Provider": "gms",
      "Authorization": `Bearer ${token}`,
      "App-Build": "261100154",
      "App-Version": "26.11.0",
      "Cust-Code": custCode,
      "Eks": eksValue,
      "Device-Performance-Class": "low",
      "X-Px-Vid": pxVid,
      "X-Px-Os-Version": pxOsVersion,
      "X-Px-Uuid": pxUuid,
      "X-Px-Device-Fp": pxDeviceFp,
      "X-Px-Device-Model": device.model || "SM-S911B",
      "X-Px-Os": "Android",
      "X-Px-Mobile-Sdk-Version": "3.3.3",
      "X-Px-Authorization": `3:${generateRandomHex(64)}:${btoa(generateRandomHex(64))}:1000:${btoa(generateRandomHex(258))}`,
      "Sentry-Trace": _traceId + '-' + generateRandomHex(16) + '-0',
      "Baggage": `sentry-environment=production,sentry-public_key=385c49e6b6c4484d8362abae622b3f0b,sentry-release=com.inovel.app.yemeksepeti%4026.11.0%2B261100154,sentry-sample_rand=${Math.random().toFixed(16)},sentry-sampled=false,sentry-trace_id=${_traceId},sentry-transaction=refresh_token_interceptor`,
      "Em-Request-Identifier": generateUUID(),
      "Perseus-Client-Id": perseusClientId,
      "Perseus-Session-Id": perseusSessionId,
      "Adjust-Ad-Id": adjustAdId,
      "Dps-Session-Id": dpsSessionId,
      "Content-Type": "application/json; charset=UTF-8",
      "Accept-Encoding": "gzip, deflate, br",
      "X-Fp-Api-Key": "android",
    };

    const sigRequestData = {
      url: finalUrl,
      method: request.method || 'POST',
      eks: eksValue,
      body: request.body || "",
      custCode: custCode,
      build: "261100154",
      version: "26.11.0"
    };

    const sigResult = generateYemeksepetiRSig(sigRequestData);

    if (sigResult && sigResult.success) {
      const rSig = sigResult['R-Sig'] || sigResult.signature;
      headers['R-Sig'] = rSig;
      headers['Rts'] = sigResult.Rts;
      headers['Ruid'] = sigResult.Ruid;
      headers['Eks'] = sigResult.Eks || eksValue;
    }


    const shouldForceMobileLoginForCheckout =
      finalUrl.includes('cart/checkout') &&
      (
        !rawAccessToken ||
        rawAccessToken === 'dummy' ||
        !token ||
        token === 'dummy'
      );

    if (shouldForceMobileLoginForCheckout) {
      try {
        const { ys_login_credentials: _creds } = await chrome.storage.local.get('ys_login_credentials');
        if (_creds && _creds.email && _creds.password) {
          const _mobileLoginResp = await fetch('https://bikupon.co/api/mobileLogin', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email: _creds.email, password: _creds.password, token: _creds.token })
          });
          if (_mobileLoginResp.ok) {
            const _mobileLoginData = await _mobileLoginResp.json();
            const _mobileToken = _mobileLoginData?.access_token || _mobileLoginData?.data?.access_token || '';
            if (_mobileToken && _mobileToken !== 'dummy') {
              headers['Authorization'] = `Bearer ${_mobileToken}`;
              token = _mobileToken;
              try {
                await RequestHeaderManager.updateDynamicRules({
                  removeRuleIds: [5555],
                  addRules: [{
                    id: 5555,
                    priority: 1,
                    action: {
                      type: 'modifyHeaders',
                      requestHeaders: [
                        { header: 'Authorization', operation: 'set', value: `Bearer ${_mobileToken}` }
                      ]
                    },
                    condition: {
                      urlFilter: '|https://tr.fd-api.com/api/v5/cart/checkout',
                      resourceTypes: ['xmlhttprequest']
                    }
                  }]
                });
              } catch (_ruleErr) {
                console.warn('Background: DNR #5555 güncellenemedi:', _ruleErr);
              }
            } else {
              delete headers['Authorization'];
              try {
                await RequestHeaderManager.updateDynamicRules({ removeRuleIds: [5555] });
              } catch (_ruleErr) {}
            }
          }
        }
      } catch (_mobileLoginErr) {
        console.error('Background: Checkout mobileLogin hatası:', _mobileLoginErr);
      }
    }

    const fetchOptions = {
      method: request.method || 'POST',
      headers: headers,
      body: request.body
    };

    let response;
    try {
      try {
        await ensureYsProxyNetRule(headers['User-Agent'] || headers['user-agent']);
      } catch (ruleErr) {
        console.warn('YS proxy header kuralı kurulamadı:', ruleErr);
      }
      response = await fetch(finalUrl, fetchOptions);
    } catch (fetchError) {
      console.error('Background: YS Proxy fetch hatası:', fetchError);
      console.error('Background: Fetch hata detayı:', {
        message: fetchError.message,
        name: fetchError.name,
        stack: fetchError.stack
      });
      throw new Error(`Fetch failed: ${fetchError.message}`);
    }

    const responseHeaders = {};
    response.headers.forEach((value, key) => {
      responseHeaders[key.toLowerCase()] = value;
    });

    let data;
    try {
      data = await response.text();
    } catch (textError) {
      console.error('Background: Response text okuma hatası:', textError);
      data = '';
    }

    if (
      response.status === 400 &&
      finalUrl.includes('cart/checkout') &&
      request.body
    ) {
      try {
        const parsed = JSON.parse(data);
        const actualAmount = parsed?.data?.more_information?.amounts?.actual_amount;
        const expectedAmount = parsed?.data?.more_information?.amounts?.expected_amount;
        const diff = parsed?.data?.more_information?.amounts?.diff;
        const subtotals = parsed?.data?.more_information?.calculator_response?.subtotals;
        const diffToMov = subtotals?.['difference_to_minimum_order_value+vat'] ?? 0;

        if (
          parsed?.data?.exception_type === 'ApiTotalAmountMismatchException' &&
          actualAmount != null
        ) {
          if (diffToMov > 0) {
            console.log('Background: Minimum sepet tutarı yetersiz, fark:', diffToMov, 'TL');
            sendResponse({
              success: true,
              status: 400,
              statusText: 'Bad Request',
              headers: {},
              data: JSON.stringify({
                ...parsed,
                _kuppo_min_order_error: true,
                _kuppo_min_order_diff: diffToMov
              })
            });
            return;
          }

          if (diff != null && diff > 100) {
            console.log('Background: Mismatch farkı 100 TL üzerinde (' + diff + '), retry yapılmıyor.');
            sendResponse({
              success: true,
              status: 400,
              statusText: 'Bad Request',
              headers: {},
              data: data
            });
            return;
          }

          console.log('Background: ApiTotalAmountMismatchException - actual_amount ile retry:', actualAmount);
          const retryBody = JSON.parse(request.body);
          retryBody.expected_total_amount = actualAmount;
          delete retryBody.expected_amount;
          if (retryBody.payment?.methods?.length > 0) {
            retryBody.payment.methods[0].amount = actualAmount;
          }

          const retrySigData = {
            url: finalUrl,
            method: request.method || 'POST',
            eks: eksValue,
            body: JSON.stringify(retryBody),
            custCode: custCode,
            build: "261100154",
            version: "26.11.0"
          };
          const retrySig = generateYemeksepetiRSig(retrySigData);
          const retryHeaders = Object.assign({}, headers);
          if (retrySig && retrySig.success) {
            retryHeaders['R-Sig'] = retrySig['R-Sig'] || retrySig.signature;
            retryHeaders['Rts'] = retrySig.Rts;
            retryHeaders['Ruid'] = retrySig.Ruid;
            retryHeaders['Eks'] = retrySig.Eks || eksValue;
          }

          await new Promise(resolve => setTimeout(resolve, 10000));

          const retryResponse = await fetch(finalUrl, {
            method: request.method || 'POST',
            headers: retryHeaders,
            body: JSON.stringify(retryBody)
          });

          const retryResponseHeaders = {};
          retryResponse.headers.forEach((value, key) => {
            retryResponseHeaders[key.toLowerCase()] = value;
          });
          const retryData = await retryResponse.text().catch(() => '');

          sendResponse({
            success: true,
            status: retryResponse.status,
            statusText: retryResponse.statusText,
            headers: retryResponseHeaders,
            data: retryData
          });
          return;
        }
      } catch (retryErr) {
        console.error('Background: Mismatch retry hatası:', retryErr);
      }
    }

    if (
      response.status === 400 &&
      finalUrl.includes('cart/checkout') &&
      data
    ) {
      try {
        const parsedVoucher = JSON.parse(data);
        if (parsedVoucher?.data?.exception_type === 'ApiVoucherLimitedToNewCustomersByNCIException') {
          console.log('Background: ApiVoucherLimitedToNewCustomersByNCIException tespit edildi, toast gönderiliyor.');
          if (tabId) {
            chrome.tabs.sendMessage(tabId, {
              action: 'showCustomToast',
              message: 'Kupon hatası oluştu, muhtemelen hesap sorunlu veya patlak.',
              type: 'error'
            });
          }
        }
      } catch (voucherParseErr) {
      }
    }

    sendResponse({
      success: true,
      status: response.status,
      statusText: response.statusText,
      headers: responseHeaders,
      data: data
    });

  } catch (error) {
    console.error('Background: YS Proxy istek hatası:', error);
    console.error('Background: Hata detayı:', {
      message: error.message,
      name: error.name,
      stack: error.stack,
      url: request.url,
      method: request.method
    });
    sendResponse({
      success: false,
      error: error.message || 'Bilinmeyen hata',
      headers: {}
    });
  }
}

async function handleMgProxyRequest(request, sendResponse) {
  try {
    if (!request.url) {
      throw new Error('URL eksik');
    }

    const device = getOrCreateDeviceInfo();

    const rememberMeCookie = await new Promise(resolve => {
      chrome.cookies.get({ url: 'https://www.migros.com.tr', name: 'remember-me' }, resolve);
    });
    
    const rememberMeValue = rememberMeCookie?.value || '';

    let headers = {
      "Host": "rest.migros.com.tr",
      "X-Device-Platform": "ANDROID",
      "X-Device-Platform-Version": "9",
      "X-Device-Type": "MOBILE",
      "X-Device-App-Version": "26.4.10",
      "X-Device-Identifier": device.deviceId,
      "X-Device-Model": device.model || "Redmi 17 Pro",
      "X-Device-Sign": getCurrentDateInFormat(),
      "X-Device-App-Screen": "CART",
      "Accept-Language": "tr-TR",
      "Accept-Encoding": "gzip, deflate, br",
      "User-Agent": "okhttp/5.3.2",
      "Content-Type": "application/json; charset=UTF-8",
      "accept": "application/json",
      "accept-encoding": "gzip, deflate, br, zstd",
      "priority": "u=1, i",
      "cookie": `remember-me=${rememberMeValue}`,
      ...request.headers
    };

    const fetchOptions = {
      method: request.method || 'POST',
      headers: headers,
      body: request.body
    };

    const response = await fetch(request.url, fetchOptions);
    const data = await response.json();

    sendResponse({
      success: true,
      status: response.status,
      data: data,
      headers: Object.fromEntries(response.headers.entries())
    });

  } catch (error) {
    console.error('Background: Migros proxy hatası:', error);
    sendResponse({
      success: false,
      error: error.message,
      headers: {}
    });
  }
}

function transformMobileToWebAPI(mobileData, isCouponsRequest) {
  if (isCouponsRequest) {
    return mobileData;
  }

  const webData = {
    channelSummary: {
      totalProductPrice: mobileData.totalProductPrice || 0.0,
      promotions: mobileData.channelSummary?.promotions?.map(promo => ({
        title: promo.title,
        description: promo.description || "",
        amount: promo.amount,
        discountType: promo.discountType || null,
        isPromotionCodeApplied: promo.isPromotionCodeApplied || null,
        isRemovable: promo.isRemovable || null,
        promotionId: promo.id || null,
        isPromotion: promo.isPromo || null,
        storePickup: promo.storePickup || false,
        isServiceFee: false
      })) || []
    },
    groupedProducts: mobileData.groupedProducts?.map(group => ({
      warningMessage: group.warningMessage,
      products: group.products,
      store: {
        id: group.store.id,
        name: group.store.name,
        imageUrl: group.store.imageUrl,
        rating: group.store.rating,
        ratingBackgroundColor: group.store.ratingBackgroundColor,
        averageDeliveryInterval: group.store.averageDeliveryInterval,
        deliveryType: "GO",
        deliveryTypeImageUrl: group.store.deliveryTypeImageUrl,
        minAmount: group.store.minAmount,
        storeDeeplink: group.store.storeDeeplink,
        supplierId: group.store.supplierId,
        locationId: group.store.locationId,
        deliveryFees: [],
        pickupConfig: {
          enabled: null,
          minDeliveryTimeInMin: 15,
          maxDeliveryTimeInMin: 25,
          minBasketPrice: 50.0
        },
        location: mobileData.location || {
          neighborhoodId: 0,
          neighborhoodName: "",
          cityId: 0,
          districtId: 0,
          provinceManagementId: 0,
          districtManagementId: 0,
          neighborhoodManagementId: 0,
          provinceName: "",
          districtName: "",
          tyProvinceId: 0,
          tyDistrictId: 0,
          tyNeighborhoodId: 0,
          address: "",
          lat: 0,
          lon: 0,
          mapsUrl: "https://www.google.com/maps/search/?api=1&query=0,0"
        },
        priorityFees: null
      },
      shippingInfo: {
        current: mobileData.channelSummary?.currentShippingInfo || {
          fee: 0,
          feeDiff: 0,
          minAmount: 0,
          remaining: 0,
          undiscountedShippingPrice: 0,
          discountAmount: 0
        },
        next: {
          fee: 0,
          feeDiff: 0,
          minAmount: 0,
          remaining: 0,
          undiscountedShippingPrice: 0,
          discountAmount: 0
        },
        freeDf: {
          fee: 0,
          feeDiff: 0,
          minAmount: 0,
          remaining: 0,
          undiscountedShippingPrice: 0,
          discountAmount: 0
        }
      }
    })) || [],
    summary: mobileData.summary?.map(item => ({
      title: item.title,
      description: item.description || "",
      amount: item.amount,
      discountType: item.discountType || null,
      isPromotionCodeApplied: item.isPromotionCodeApplied || null,
      isRemovable: item.isRemovable || null,
      promotionId: item.id || null,
      isPromotion: item.isPromo || null,
      storePickup: item.storePickup || false,
      isServiceFee: false
    })) || [],
    totalProductCount: mobileData.totalProductCount || 0,
    totalProductPrice: mobileData.totalProductPrice || 0.0,
    totalProductPriceDiscounted: mobileData.totalProductPriceDiscounted || 0.0,
    totalPrice: mobileData.totalPrice || 0.0,
    deliveryPrice: 0.0,
    totalSellingPrice: mobileData.totalProductPrice || 0.0,
    totalOriginalPrice: 0.0,
    totalPromotionPrice: 0.0,
    totalCouponPrice: 0.0,
    totalSellerPaidDiscount: (mobileData.totalProductPrice || 0.0) - (mobileData.totalProductPriceDiscounted || 0.0),
    basePrice: mobileData.totalPrice || 0.0,
    smallBasketFee: 0.0,
    warnings: mobileData.warnings || [],
    appliedCouponId: mobileData.appliedCouponId,
    distinctProductCount: mobileData.distinctProductCount,
    recommendedSection: mobileData.recommendedSection,
    foodCardUnusableDesc: mobileData.foodCardUnusableDesc,
    flashSaleProgressInfo: mobileData.flashSaleProgressInfo,
    loyaltyProgressInfo: null,
    progressBar: mobileData.promotionProgressInfo ? {
      text: mobileData.promotionProgressInfo.progressText || "",
      awardText: mobileData.promotionProgressInfo.earnedPromotionText || "",
      totalProgressAvailable: mobileData.promotionProgressInfo.totalProgressAvailable || 0,
      currentProgress: mobileData.promotionProgressInfo.earnedProgress || 0
    } : null,
    showFlashProgressBar: mobileData.promotionProgressInfo?.isAllPromotionsEarned || false,
    preferences: {
      storePickup: null,
      promotion: {
        removedPromotions: [],
        limitMinimumBasketSize: false,
        maxPromotionApplicableAmount: null
      },
      smallBasketFeeAccepted: false
    },
    discount: {
      coupon: null,
      promotion: {
        discounts: {
          items: [],
          totalDiscount: (mobileData.totalProductPrice || 0.0) - (mobileData.totalProductPriceDiscounted || 0.0),
          totalInstantDiscount: (mobileData.totalProductPrice || 0.0) - (mobileData.totalProductPriceDiscounted || 0.0),
          totalShippingDiscount: 0.0
        },
        promotions: mobileData.summary?.filter(s => s.isPromo).map(promo => ({
          discount: Math.abs(promo.amount),
          id: promo.id,
          isCodePromotion: promo.discountType === "CODE",
          isSupplierPaid: true,
          name: promo.title,
          suppliers: [{ ratio: 100.0, supplierId: 1 }],
          type: promo.discountType === "CODE" ? "CODE" : "INSTANT_DISCOUNT",
          storePickup: false,
          isServiceFee: false
        })) || [],
        promotionsToUse: [],
        mealCardUnusablePromotions: null
      },
      unusablePromotionsAndCoupons: [],
      progressBar: mobileData.promotionProgressInfo ? {
        text: mobileData.promotionProgressInfo.progressText || "",
        awardText: mobileData.promotionProgressInfo.earnedPromotionText || "",
        totalProgressAvailable: mobileData.promotionProgressInfo.totalProgressAvailable || 0,
        currentProgress: mobileData.promotionProgressInfo.earnedProgress || 0
      } : null,
      showFlashProgressBar: mobileData.promotionProgressInfo?.isAllPromotionsEarned || false
    },
    goPlus: {
      progressBar: {
        currentPrice: mobileData.totalPrice || 0,
        earned: {
          points: 0,
          rewards: null
        },
        next: {
          points: 50,
          rewards: [],
          remainingPrice: 250
        },
        completed: false,
        isVisible: false
      }
    },
    shippingInfo: {
      current: mobileData.channelSummary?.currentShippingInfo || {
        fee: 0,
        feeDiff: 0,
        minAmount: 0,
        remaining: 0,
        undiscountedShippingPrice: 0,
        discountAmount: 0
      },
      next: {
        fee: 0,
        feeDiff: 0,
        minAmount: 0,
        remaining: 0,
        undiscountedShippingPrice: 0,
        discountAmount: 0
      },
      freeDf: {
        fee: 0,
        feeDiff: 0,
        minAmount: 0,
        remaining: 0,
        undiscountedShippingPrice: 0,
        discountAmount: 0
      }
    }
  };

  return webData;
}

async function handleWebCheckoutToMobileAPI(request, sendResponse, isCouponsRequest) {
  try {
    
    const storageData = await chrome.storage.local.get('tyToken');
    const token = storageData.tyToken;
    if (!token) {
      throw new Error('Trendyol token bulunamadı');
    }

    const deviceId = generateUUID();
    const uniqueId = generateRandomHex(16);
    const tyUniqueId = generateUUID();
    const sessionId = generateUUID();
    const processId = generateUUID();
    const tpaydid = generateUUID();
    const segments = "410750033_generic_6,410750050_1_6,278500001_1753975821420,278500001_1764162914545,278500001_1764163821920,278500001_1754397916073,278500001_1759307428295,278500001_1747050329340,410750032_coupon_6,410750245_donemmeyve3aralikic_6,410750245_donemmeyve3aralikic1_6,278500001_1709048753408,278500001_1765377989358,278500001_1765377978691,278500001_1765798226726,278500001_1764856830345,278500001_1766559756200,278500001_1766066429506,410750284_a101lansmanhl_6,278500001_1767078916829,410750721_meal_nursery__01-2026__01-2026,278500001_1767188773735,410750284_150tlmarkethl_6,410750284_donemkahvakti1ocak_6,410750284_donematistir2ocak_6,278500001_a101all,410750245_grpceryyilbasi_6,410750245_grpceryyilbasigo_6,410750284_donematistirmalik9ocak_6,410750284_donemkahvalti10ocak_6";

    const deviceSignals = await generateTrendyolDeviceSignals({ version: '1.45.4.164' });

    let mobileUrl;
    if (isCouponsRequest) {
      mobileUrl = request.url.replace('/web-checkout-apicheckout-santral/', '/meal-mmcheckout-sfxcarts-santral/');
    } else {
      mobileUrl = request.url.replace('/web-checkout-apicheckout-santral/', '/meal-mmcheckout-sfxcarts-santral/');
    }

    const headers = {
      'Host': 'api.tgoapis.com',
      'Deviceid': deviceId,
      'Bff-Token-Validation': 'true',
      'X-Features': 'OPTIONAL_REBATE;TRENDYOLPAY_ENABLED;MEAL_CART_ENABLED;MEAL_CARD_TRENDYOL_PROMOTION;DELIVERY_FEE_SUMMARY_HIDDEN',
      'X-Application-Id': '5',
      'Cl_eligible': 'false',
      'Sid': sessionId,
      'Pid': processId,
      'Build': '1.45.4.164',
      'Platform': 'Android',
      'Device-Language': 'tr',
      'Osversion': '9',
      'Isemulator': 'false',
      'X-Channelid': '4',
      'Content-Type': 'application/json',
      'X-Device-Signals-Payload': deviceSignals.payload,
      'X-Device-Signals-Signature': deviceSignals.signature,
      'Uniqueid': uniqueId,
      'Tpaydid': tpaydid,
      'Accept-Language': 'tr-TR',
      'X-Storefront-Id': '1',
      'Searchsegment': '9',
      'Gender': 'F',
      'X-Visitor-Type': '4',
      'Segments': segments,
      'App-Name': 'TrendyolGo',
      'Lc-Member': 'true',
      'Ty-Uniqueid': tyUniqueId,
      'User-Agent': 'Dalvik/2.1.0 (Linux; U; Android 9; 2210132C Build/PQ3A.190605.09201023) TrendyolGo/1.45.4.164',
      'Authorization': `bearer ${token}`
    };

    const fetchOptions = {
      method: request.method || 'GET',
      headers: headers
    };
    
    if (request.body && (request.method === 'POST' || request.method === 'PUT' || request.method === 'PATCH')) {
      fetchOptions.body = request.body;
    }
    
    const response = await fetch(mobileUrl, fetchOptions);

    const responseHeaders = {};
    response.headers.forEach((value, key) => {
      responseHeaders[key.toLowerCase()] = value;
    });

    let data;
    try {
      const textData = await response.text();
      
      if (response.status === 200 && textData) {
        const mobileData = JSON.parse(textData);
        
        const webData = transformMobileToWebAPI(mobileData, isCouponsRequest);
        data = JSON.stringify(webData);
        
      } else {
        data = textData;
      }
    } catch (textError) {
      console.error('Background: Response text okuma hatası:', textError);
      data = '';
    }


    sendResponse({
      success: true,
      status: response.status,
      statusText: response.statusText,
      headers: responseHeaders,
      data: data
    });

  } catch (error) {
    console.error('Background: Web checkout -> Mobile API hatası:', error);
    sendResponse({
      success: false,
      error: error.message || 'Bilinmeyen hata',
      headers: {}
    });
  }
}

async function handleTyProxyRequest(request, sendResponse) {
  try {
    
    if (!request.url) {
      throw new Error('URL eksik');
    }

    const isWebCheckoutCarts = request.url.includes('/web-checkout-apicheckout-santral/carts') && 
                                !request.url.includes('/coupons') && 
                                !request.url.includes('/code-promotions');
    const isWebCheckoutCoupons = request.url.includes('/web-checkout-apicheckout-santral/carts/coupons');
    
    if (isWebCheckoutCarts || isWebCheckoutCoupons) {
      return await handleWebCheckoutToMobileAPI(request, sendResponse, isWebCheckoutCoupons);
    }

    const storageData = await chrome.storage.local.get('tyToken');
    
    let tyToken = storageData.tyToken;
    if (!tyToken) {
      console.error('Background: tyToken storage\'da bulunamadı!');
      console.error('Background: Storage içeriği:', JSON.stringify(storageData));
      throw new Error('Trendyol token bulunamadı. Lütfen önce token ile giriş yapın.');
    }
    
    const token = tyToken;

    const device = getOrCreateDeviceInfo();
    
    const { payload, signature, timestamp } = await generateTrendyolDeviceSignals({ version: '1.45.4.164' });
    
    const deviceId = generateUUID();
    const uniqueId = generateRandomHex(16);
    const tyUniqueId = generateUUID();
    const sessionId = generateUUID();
    const processId = generateUUID();
    const tpaydid = generateUUID();
    
    const segments = "410750033_generic_6,410750050_1_6,278500001_1753975821420,278500001_1764162914545,278500001_1764163821920,278500001_1754397916073,278500001_1759307428295,278500001_1747050329340,410750032_coupon_6,410750245_donemmeyve3aralikic_6,410750245_donemmeyve3aralikic1_6,278500001_1709048753408,278500001_1765377989358,278500001_1765377978691,278500001_1765798226726,278500001_1764856830345,278500001_1766559756200,278500001_1766066429506,410750284_a101lansmanhl_6,278500001_1767078916829,410750721_meal_nursery__01-2026__01-2026,278500001_1767188773735,410750284_150tlmarkethl_6,410750284_donemkahvakti1ocak_6,410750284_donematistir2ocak_6,278500001_a101all,410750245_grpceryyilbasi_6,410750245_grpceryyilbasigo_6,410750284_donematistirmalik9ocak_6,410750284_donemkahvalti10ocak_6"

    
    
    const addressSignals = await generateTrendyolDeviceSignals({ version: '1.45.4.164' });
    
    const addressUrl = 'https://api.tgoapis.com/localcommerce-member-zeususer-service/addresses?getCities=false&appName=TrendyolGo&channelId=3';
    const addressHeaders = {
      'Host': 'api.tgoapis.com',
      'Deviceid': deviceId,
      'Bff-Token-Validation': 'true',
      'X-Features': 'OPTIONAL_REBATE;TRENDYOLPAY_ENABLED;MEAL_CART_ENABLED;MEAL_CARD_TRENDYOL_PROMOTION;DELIVERY_FEE_SUMMARY_HIDDEN',
      'X-Application-Id': '5',
      'Cl_eligible': 'false',
      'Sid': sessionId,
      'Pid': processId,
      'Build': '1.45.4.164',
      'Platform': 'Android',
      'Device-Language': 'tr',
      'Osversion': '9',
      'Isemulator': 'false',
      'X-Channelid': '4',
      'X-Device-Signals-Payload': addressSignals.payload,
      'X-Device-Signals-Signature': addressSignals.signature,
      'Uniqueid': uniqueId,
      'Tpaydid': tpaydid,
      'Accept-Language': 'tr-TR',
      'X-Storefront-Id': '1',
      'Searchsegment': '20',
      'Gender': 'M',
      'X-Visitor-Type': '4',
      'Segments': segments,
      'App-Name': 'TrendyolGo',
      'Lc-Member': 'true',
      'User-Agent': 'Dalvik/2.1.0 (Linux; U; Android 9; 2203121C Build/PQ3A.190605.09201023) TrendyolGo/1.45.4.164',
      'Authorization': `bearer ${token}`
    };

    let addressId = null;
    let latitude = null;
    let longitude = null;
    
    try {
      const addressResponse = await fetch(addressUrl, { method: 'GET', headers: addressHeaders });
      const addressData = await addressResponse.json();
      
      if (addressData && addressData.addresses && addressData.addresses.length > 0) {
        const activeAddress = addressData.addresses[0];
        addressId = activeAddress.addressId;
        latitude = activeAddress.lat;
        longitude = activeAddress.lon;
      } else if (addressData && Array.isArray(addressData) && addressData.length > 0) {
        const activeAddress = addressData[0];
        addressId = activeAddress.addressId || activeAddress.id;
        latitude = activeAddress.lat;
        longitude = activeAddress.lon;
      }
    } catch (error) {
    }

    if (addressId) {
      
      const shippingSignals = await generateTrendyolDeviceSignals({ version: '1.45.4.164' });
      
      const shippingUrl = 'https://api.tgoapis.com/meal-mmcheckout-sfxcarts-santral/shipping';
      const shippingHeaders = {
        'Host': 'api.tgoapis.com',
        'Deviceid': deviceId,
        'Bff-Token-Validation': 'true',
        'X-Features': 'OPTIONAL_REBATE;TRENDYOLPAY_ENABLED',
        'X-Application-Id': '5',
        'Cl_eligible': 'false',
        'Sid': sessionId,
        'Pid': processId,
        'Build': '1.45.4.164',
        'Platform': 'Android',
        'Device-Language': 'tr',
        'Osversion': '9',
        'Isemulator': 'false',
        'X-Channelid': '3',
        'X-Device-Signals-Payload': shippingSignals.payload,
        'X-Device-Signals-Signature': shippingSignals.signature,
        'Uniqueid': uniqueId,
        'Tpaydid': tpaydid,
        'Accept-Language': 'tr-TR',
        'X-Storefront-Id': '1',
        'Searchsegment': '9',
        'Gender': 'F',
        'X-Visitor-Type': '4',
        'Segments': segments,
        'App-Name': 'TrendyolGo',
        'Lc-Member': 'true',
        'Ty-Uniqueid': tyUniqueId,
        'User-Agent': 'Dalvik/2.1.0 (Linux; U; Android 9; 2210132C Build/PQ3A.190605.09201023) TrendyolGo/1.45.4.164',
        'Authorization': `bearer ${token}`,
        'Content-Type': 'application/json; charset=UTF-8'
      };
      
      const shippingBody = JSON.stringify({
        "invoiceAddressId": addressId,
        "shippingAddressId": addressId,
        "latitude": latitude,
        "longitude": longitude
      });

      try {
        const shippingResponse = await fetch(shippingUrl, { method: 'POST', headers: shippingHeaders, body: shippingBody });
      } catch (error) {
      }
    }

    
    const mergeSignals = await generateTrendyolDeviceSignals({ version: '1.45.4.164' });
    
    const mergeUrl = 'https://api.tgoapis.com/meal-mmcheckout-sfxcarts-santral/carts/merge?shouldFetchCart=false&cityId=105&districtId=15';
    const mergeHeaders = {
      'Host': 'api.tgoapis.com',
      'Deviceid': deviceId,
      'Bff-Token-Validation': 'true',
      'X-Features': 'OPTIONAL_REBATE;TRENDYOLPAY_ENABLED',
      'X-Application-Id': '5',
      'Cl_eligible': 'false',
      'Sid': sessionId,
      'Pid': processId,
      'Build': '1.45.4.164',
      'Platform': 'Android',
      'Device-Language': 'tr',
      'Osversion': '9',
      'Isemulator': 'false',
      'X-Channelid': '3',
      'Content-Type': 'application/json',
      'X-Device-Signals-Payload': mergeSignals.payload,
      'X-Device-Signals-Signature': mergeSignals.signature,
      'Uniqueid': uniqueId,
      'Tpaydid': tpaydid,
      'Accept-Language': 'tr-TR',
      'X-Storefront-Id': '1',
      'Searchsegment': '9',
      'Gender': 'F',
      'X-Visitor-Type': '4',
      'Segments': segments,
      'App-Name': 'TrendyolGo',
      'Lc-Member': 'true',
      'Ty-Uniqueid': tyUniqueId,
      'User-Agent': 'Dalvik/2.1.0 (Linux; U; Android 9; 2210132C Build/PQ3A.190605.09201023) TrendyolGo/1.45.4.164',
      'Authorization': `bearer ${token}`
    };

    try {
      const mergeResponse = await fetch(mergeUrl, { method: 'POST', headers: mergeHeaders, body: '' });
    } catch (error) {
    }

    
    const cartSignals = await generateTrendyolDeviceSignals({ version: '1.45.4.164' });
    
    const cartUrl = 'https://api.tgoapis.com/meal-mmcheckout-sfxcarts-santral/carts?isDeliveryPriceProgressActive=true&isFlashSale=true&cityId=105&districtId=5&appName=TrendyolGo&lat=39.99518&lon=32.760481&channelId=3';
    const cartHeaders = {
      'Host': 'api.tgoapis.com',
      'Deviceid': deviceId,
      'Bff-Token-Validation': 'true',
      'X-Features': 'OPTIONAL_REBATE;TRENDYOLPAY_ENABLED;MEAL_CART_ENABLED;MEAL_CARD_TRENDYOL_PROMOTION;DELIVERY_FEE_SUMMARY_HIDDEN',
      'X-Application-Id': '5',
      'Cl_eligible': 'false',
      'Sid': sessionId,
      'Pid': processId,
      'Build': '1.45.4.164',
      'Platform': 'Android',
      'Device-Language': 'tr',
      'Osversion': '9',
      'Isemulator': 'false',
      'X-Channelid': '4',
      'Content-Type': 'application/json',
      'X-Device-Signals-Payload': cartSignals.payload,
      'X-Device-Signals-Signature': cartSignals.signature,
      'Uniqueid': uniqueId,
      'Tpaydid': tpaydid,
      'Accept-Language': 'tr-TR',
      'X-Storefront-Id': '1',
      'Searchsegment': '9',
      'Gender': 'F',
      'X-Visitor-Type': '4',
      'Segments': segments,
      'App-Name': 'TrendyolGo',
      'Lc-Member': 'true',
      'Ty-Uniqueid': tyUniqueId,
      'User-Agent': 'Dalvik/2.1.0 (Linux; U; Android 9; 2210132C Build/PQ3A.190605.09201023) TrendyolGo/1.45.4.164',
      'Authorization': `bearer ${token}`
    };

    try {
      const cartResponse = await fetch(cartUrl, { method: 'GET', headers: cartHeaders });
    } catch (error) {
    }

    
    const couponsSignals = await generateTrendyolDeviceSignals({ version: '1.45.4.164' });
    
    const couponsUrl = 'https://api.tgoapis.com/meal-mmcheckout-sfxcarts-santral/carts/coupons?appName=TrendyolGo&channelId=4';
    const couponsHeaders = {
      'Host': 'api.tgoapis.com',
      'Deviceid': deviceId,
      'Bff-Token-Validation': 'true',
      'X-Features': 'OPTIONAL_REBATE;TRENDYOLPAY_ENABLED;MEAL_CART_ENABLED;MEAL_CARD_TRENDYOL_PROMOTION;DELIVERY_FEE_SUMMARY_HIDDEN',
      'X-Application-Id': '5',
      'Cl_eligible': 'false',
      'Sid': sessionId,
      'Pid': processId,
      'Build': '1.45.4.164',
      'Platform': 'Android',
      'Device-Language': 'tr',
      'Osversion': '9',
      'Isemulator': 'false',
      'X-Channelid': '4',
      'Content-Type': 'application/json',
      'X-Device-Signals-Payload': couponsSignals.payload,
      'X-Device-Signals-Signature': couponsSignals.signature,
      'Uniqueid': uniqueId,
      'Tpaydid': tpaydid,
      'Accept-Language': 'tr-TR',
      'X-Storefront-Id': '1',
      'Searchsegment': '9',
      'Gender': 'F',
      'X-Visitor-Type': '4',
      'Segments': segments,
      'App-Name': 'TrendyolGo',
      'Lc-Member': 'true',
      'Ty-Uniqueid': tyUniqueId,
      'User-Agent': 'Dalvik/2.1.0 (Linux; U; Android 9; 2210132C Build/PQ3A.190605.09201023) TrendyolGo/1.45.4.164',
      'Authorization': `bearer ${token}`
    };

    try {
      const couponsResponse = await fetch(couponsUrl, { method: 'GET', headers: couponsHeaders });
    } catch (error) {
    }


    const couponSignals = await generateTrendyolDeviceSignals({ version: '1.45.4.164' });

    const headers = {
      'Host': 'api.tgoapis.com',
      'Deviceid': deviceId,
      'Bff-Token-Validation': 'true',
      'X-Features': 'OPTIONAL_REBATE;TRENDYOLPAY_ENABLED;MEAL_CART_ENABLED;MEAL_CARD_TRENDYOL_PROMOTION;DELIVERY_FEE_SUMMARY_HIDDEN',
      'X-Application-Id': '5',
      'Cl_eligible': 'false',
      'Sid': sessionId,
      'Pid': processId,
      'Build': '1.45.4.164',
      'Platform': 'Android',
      'Device-Language': 'tr',
      'Osversion': '9',
      'Isemulator': 'false',
      'X-Channelid': '4',
      'X-Device-Signals-Payload': couponSignals.payload,
      'X-Device-Signals-Signature': couponSignals.signature,
      'Uniqueid': uniqueId,
      'Tpaydid': tpaydid,
      'Accept-Language': 'tr-TR',
      'X-Storefront-Id': '1',
      'Searchsegment': '9',
      'Gender': 'F',
      'X-Visitor-Type': '4',
      'Segments': segments,
      'App-Name': 'TrendyolGo',
      'Lc-Member': 'true',
      'Ty-Uniqueid': tyUniqueId,
      'User-Agent': 'Dalvik/2.1.0 (Linux; U; Android 9; 2210132C Build/PQ3A.190605.09201023) TrendyolGo/1.45.4.164',
      'Authorization': `bearer ${token}`,
      'Content-Type': 'application/json; charset=UTF-8'
    };

    const fetchOptions = {
      method: request.method || 'POST',
      headers: headers,
      body: request.body
    };

    const couponUrl = 'https://api.tgoapis.com/meal-mmcheckout-sfxcarts-santral/carts/code-promotions';

    let response;
    try {
      response = await fetch(couponUrl, fetchOptions);
    } catch (fetchError) {
      console.error('Background: TY Proxy fetch hatası:', fetchError);
      throw new Error(`Fetch failed: ${fetchError.message}`);
    }

    const responseHeaders = {};
    response.headers.forEach((value, key) => {
      responseHeaders[key.toLowerCase()] = value;
    });

    let data;
    try {
      data = await response.text();
    } catch (textError) {
      console.error('Background: Response text okuma hatası:', textError);
      data = '';
    }


    sendResponse({
      success: true,
      status: response.status,
      statusText: response.statusText,
      headers: responseHeaders,
      data: data
    });

  } catch (error) {
    console.error('Background: TY Proxy istek hatası:', error);
    console.error('Background: Hata detayı:', {
      message: error.message,
      name: error.name,
      stack: error.stack,
      url: request.url,
      method: request.method
    });
    sendResponse({
      success: false,
      error: error.message || 'Bilinmeyen hata',
      headers: {}
    });
  }
}

async function handleTyCartItemsRequest(request, sendResponse) {
  try {
    
    if (!request.url) {
      throw new Error('URL eksik');
    }

    const storageData = await chrome.storage.local.get('tyToken');
    let tyToken = storageData.tyToken;
    if (!tyToken) {
      throw new Error('Trendyol token bulunamadı.');
    }
    
    const token = tyToken;
    const device = getOrCreateDeviceInfo();
    
    const deviceId = generateUUID();
    const uniqueId = generateRandomHex(16);
    const tyUniqueId = generateUUID();
    const sessionId = generateUUID();
    const processId = generateUUID();
    const tpaydid = generateUUID();
    
    const segments = '410750033_generic_6,410750050_1_6,278500001_1753975821420,278500001_1764162914545,278500001_1764163821920,278500001_1754397916073,278500001_1759307428295,278500001_1747050329340,410750032_coupon_6,410750245_donemmeyve3aralikic_6,410750245_donemmeyve3aralikic1_6,278500001_1709048753408,278500001_1765377989358,278500001_1765377978691,278500001_1765798226726,278500001_1764856830345,278500001_1766559756200,278500001_1766066429506,410750284_a101lansmanhl_6,278500001_1767078916829,410750721_meal_nursery__01-2026__01-2026,278500001_1767188773735,410750284_150tlmarkethl_6,410750284_donemkahvakti1ocak_6,410750284_donematistir2ocak_6,278500001_a101all,410750245_grpceryyilbasi_6,410750245_grpceryyilbasigo_6,410750284_donematistirmalik9ocak_6,410750284_donemkahvalti10ocak_6';

    
    const addressSignals = await generateTrendyolDeviceSignals({ version: '1.45.4.164' });
    
    const addressUrl = 'https://api.tgoapis.com/localcommerce-member-zeususer-service/addresses?getCities=false&appName=TrendyolGo&channelId=3';
    const addressHeaders = {
      'Host': 'api.tgoapis.com',
      'Deviceid': deviceId,
      'Bff-Token-Validation': 'true',
      'X-Features': 'OPTIONAL_REBATE;TRENDYOLPAY_ENABLED;MEAL_CART_ENABLED;MEAL_CARD_TRENDYOL_PROMOTION;DELIVERY_FEE_SUMMARY_HIDDEN',
      'X-Application-Id': '5',
      'Cl_eligible': 'false',
      'Sid': sessionId,
      'Pid': processId,
      'Build': '1.45.4.164',
      'Platform': 'Android',
      'Device-Language': 'tr',
      'Osversion': '9',
      'Isemulator': 'false',
      'X-Channelid': '3',
      'Content-Type': 'application/json',
      'X-Device-Signals-Payload': addressSignals.payload,
      'X-Device-Signals-Signature': addressSignals.signature,
      'Uniqueid': uniqueId,
      'Tpaydid': tpaydid,
      'Accept-Language': 'tr-TR',
      'X-Storefront-Id': '1',
      'Searchsegment': '9',
      'Gender': 'F',
      'X-Visitor-Type': '4',
      'Segments': segments,
      'App-Name': 'TrendyolGo',
      'Lc-Member': 'true',
      'Ty-Uniqueid': tyUniqueId,
      'User-Agent': 'Dalvik/2.1.0 (Linux; U; Android 9; 2210132C Build/PQ3A.190605.09201023) TrendyolGo/1.45.4.164',
      'Authorization': `bearer ${token}`
    };

    let addressId = null;
    let latitude = null;
    let longitude = null;
    
    try {
      const addressResponse = await fetch(addressUrl, { method: 'GET', headers: addressHeaders });
      const addressData = await addressResponse.json();
      if (addressData && addressData.addresses && addressData.addresses.length > 0) {
        const activeAddress = addressData.addresses[0];
        addressId = activeAddress.addressId;
        latitude = activeAddress.lat;
        longitude = activeAddress.lon;
      }
    } catch (error) {
    }

    if (addressId) {
      
      const shippingSignals = await generateTrendyolDeviceSignals({ version: '1.45.4.164' });
      
      const shippingUrl = 'https://api.tgoapis.com/meal-mmcheckout-sfxcarts-santral/shipping';
      const shippingHeaders = {
        'Host': 'api.tgoapis.com',
        'Deviceid': deviceId,
        'Bff-Token-Validation': 'true',
        'X-Features': 'OPTIONAL_REBATE;TRENDYOLPAY_ENABLED;MEAL_CART_ENABLED;MEAL_CARD_TRENDYOL_PROMOTION;DELIVERY_FEE_SUMMARY_HIDDEN',
        'X-Application-Id': '5',
        'Cl_eligible': 'false',
        'Sid': sessionId,
        'Pid': processId,
        'Build': '1.45.4.164',
        'Platform': 'Android',
        'Device-Language': 'tr',
        'Osversion': '9',
        'Isemulator': 'false',
        'X-Channelid': '3',
        'X-Device-Signals-Payload': shippingSignals.payload,
        'X-Device-Signals-Signature': shippingSignals.signature,
        'Uniqueid': uniqueId,
        'Tpaydid': tpaydid,
        'Accept-Language': 'tr-TR',
        'X-Storefront-Id': '1',
        'Searchsegment': '9',
        'Gender': 'F',
        'X-Visitor-Type': '4',
        'Segments': segments,
        'App-Name': 'TrendyolGo',
        'Lc-Member': 'true',
        'Ty-Uniqueid': tyUniqueId,
        'User-Agent': 'Dalvik/2.1.0 (Linux; U; Android 9; 2210132C Build/PQ3A.190605.09201023) TrendyolGo/1.45.4.164',
        'Authorization': `bearer ${token}`,
        'Content-Type': 'application/json; charset=UTF-8'
      };
      
      const shippingBody = JSON.stringify({
        "invoiceAddressId": addressId,
        "shippingAddressId": addressId,
        "latitude": latitude,
        "longitude": longitude
      });

      try {
        await fetch(shippingUrl, { 
          method: 'POST', 
          headers: shippingHeaders, 
          body: shippingBody 
        });
      } catch (error) {
      }
    }

    
    const cartItemsSignals = await generateTrendyolDeviceSignals({ version: '1.45.4.164' });
    
    const headers = {
      'Host': 'api.tgoapis.com',
      'Deviceid': deviceId,
      'Bff-Token-Validation': 'true',
      'X-Features': 'OPTIONAL_REBATE;TRENDYOLPAY_ENABLED;MEAL_CART_ENABLED;MEAL_CARD_TRENDYOL_PROMOTION;DELIVERY_FEE_SUMMARY_HIDDEN',
      'X-Application-Id': '5',
      'Cl_eligible': 'false',
      'Sid': sessionId,
      'Pid': processId,
      'Build': '1.45.4.164',
      'Platform': 'Android',
      'Device-Language': 'tr',
      'Osversion': '9',
      'Isemulator': 'false',
      'X-Channelid': '4',
      'X-Device-Signals-Payload': cartItemsSignals.payload,
      'X-Device-Signals-Signature': cartItemsSignals.signature,
      'Uniqueid': uniqueId,
      'Tpaydid': tpaydid,
      'Accept-Language': 'tr-TR',
      'X-Storefront-Id': '1',
      'Searchsegment': '9',
      'Gender': 'F',
      'X-Visitor-Type': '4',
      'Segments': segments,
      'App-Name': 'TrendyolGo',
      'Lc-Member': 'true',
      'Ty-Uniqueid': tyUniqueId,
      'User-Agent': 'Dalvik/2.1.0 (Linux; U; Android 9; 2210132C Build/PQ3A.190605.09201023) TrendyolGo/1.45.4.164',
      'Authorization': `bearer ${token}`,
      'Content-Type': 'application/json; charset=UTF-8'
    };

    const response = await fetch(request.url, {
      method: request.method || 'POST',
      headers: headers,
      body: request.body
    });

    const responseHeaders = {};
    response.headers.forEach((value, key) => {
      responseHeaders[key.toLowerCase()] = value;
    });

    const data = await response.text();

    if (!response.ok) {
      console.error(`Background: Cart Items API hatası [${response.status}]:`, data);
    }

    sendResponse({
      success: true,
      status: response.status,
      statusText: response.statusText,
      headers: responseHeaders,
      data: data
    });

  } catch (error) {
    console.error('Background: Cart Items hatası:', error);
    sendResponse({
      success: false,
      error: error.message || 'Bilinmeyen hata',
      status: 503,
      statusText: 'Proxy Error',
      headers: {},
      data: null
    });
  }
}



const COFFY_DNR_RULE_ID = 9201;

const COFFY_APP_VERSION_FALLBACK = '4.2.16';
let _coffyAppUA = `COFFYPROD/android-${COFFY_APP_VERSION_FALLBACK}`;

function compareCoffyVersions(a, b) {
  const pa = String(a).split('.').map((n) => parseInt(n, 10) || 0);
  const pb = String(b).split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d !== 0) return d > 0 ? 1 : -1;
  }
  return 0;
}

function coffyUserAgent() {
  return _coffyAppUA;
}

async function refreshCoffyAppUA({ reapplyRules = false } = {}) {
  try {
    const { coffy_app_version } = await chrome.storage.local.get('coffy_app_version');
    const stored = (typeof coffy_app_version === 'string') ? coffy_app_version.trim() : '';
    const version = (stored && compareCoffyVersions(stored, COFFY_APP_VERSION_FALLBACK) > 0)
      ? stored
      : COFFY_APP_VERSION_FALLBACK;
    const next = `COFFYPROD/android-${version}`;
    if (next === _coffyAppUA) return false;
    _coffyAppUA = next;
    if (reapplyRules) await applyCoffyDnrHeaderRules();
    return true;
  } catch (_) {
    return false;
  }
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.coffy_app_version) {
    refreshCoffyAppUA({ reapplyRules: true });
  }
});

const _coffyIsOrionIOS = (() => {
  try {
    const ua = (typeof navigator !== 'undefined' && navigator.userAgent) || '';
    return /Orion/.test(ua) && (/iPhone|iPad|iPod/.test(ua) || /iOS/.test(ua));
  } catch { return false; }
})();

const COFFY_HEADERS_TO_REMOVE = [
  'sec-ch-ua', 'sec-ch-ua-mobile', 'sec-ch-ua-platform',
  'sec-ch-ua-platform-version', 'sec-ch-ua-arch', 'sec-ch-ua-bitness',
  'sec-ch-ua-full-version', 'sec-ch-ua-full-version-list',
  'sec-ch-ua-model', 'sec-ch-ua-wow64', 'sec-ch-ua-form-factors',
  'sec-fetch-site', 'sec-fetch-mode', 'sec-fetch-dest', 'sec-fetch-user',
  'sec-fetch-storage-access', 'priority',
  'origin', 'referer', 'accept-language',
  'cache-control', 'pragma', 'if-none-match', 'if-modified-since',
];

let _coffyIosListenerSetup = false;
function setupCoffyIosHeaderListener() {
  if (_coffyIosListenerSetup) return;
  if (!chrome.webRequest || !chrome.webRequest.onBeforeSendHeaders) return;
  _coffyIosListenerSetup = true;

  const removeSet = new Set(COFFY_HEADERS_TO_REMOVE);
  chrome.webRequest.onBeforeSendHeaders.addListener(
    (details) => {
      let headers = (details.requestHeaders || [])
        .filter(h => !removeSet.has(h.name.toLowerCase()));
      headers = headers.filter(h => {
        const n = h.name.toLowerCase();
        return n !== 'user-agent' && n !== 'accept-encoding';
      });
      headers.push({ name: 'User-Agent',      value: coffyUserAgent() });
      headers.push({ name: 'Accept-Encoding', value: 'gzip' });
      return { requestHeaders: headers };
    },
    { urls: ['https://*.coffy.com.tr/*'] },
    ['blocking', 'requestHeaders', 'extraHeaders']
  );
}

async function applyCoffyDnrHeaderRules() {
  if (_coffyIsOrionIOS) setupCoffyIosHeaderListener();
  if (typeof RequestHeaderManager === 'undefined' || !RequestHeaderManager.updateDynamicRules) return;
  try {
    await RequestHeaderManager.updateDynamicRules({
      removeRuleIds: [COFFY_DNR_RULE_ID],
      addRules: [
        {
          id: COFFY_DNR_RULE_ID,
          priority: 100,
          action: {
            type: 'modifyHeaders',
            requestHeaders: [
              { header: 'User-Agent',      operation: 'set', value: coffyUserAgent() },
              { header: 'Accept-Encoding', operation: 'set', value: 'gzip' },
              { header: 'sec-ch-ua',                   operation: 'remove' },
              { header: 'sec-ch-ua-mobile',            operation: 'remove' },
              { header: 'sec-ch-ua-platform',          operation: 'remove' },
              { header: 'sec-ch-ua-platform-version',  operation: 'remove' },
              { header: 'sec-ch-ua-arch',              operation: 'remove' },
              { header: 'sec-ch-ua-bitness',           operation: 'remove' },
              { header: 'sec-ch-ua-full-version',      operation: 'remove' },
              { header: 'sec-ch-ua-full-version-list', operation: 'remove' },
              { header: 'sec-ch-ua-model',             operation: 'remove' },
              { header: 'sec-ch-ua-wow64',             operation: 'remove' },
              { header: 'sec-ch-ua-form-factors',      operation: 'remove' },
              { header: 'sec-fetch-site',              operation: 'remove' },
              { header: 'sec-fetch-mode',              operation: 'remove' },
              { header: 'sec-fetch-dest',              operation: 'remove' },
              { header: 'sec-fetch-user',              operation: 'remove' },
              { header: 'sec-fetch-storage-access',    operation: 'remove' },
              { header: 'priority',                    operation: 'remove' },
              { header: 'Origin',  operation: 'remove' },
              { header: 'Referer', operation: 'remove' },
              { header: 'Accept-Language', operation: 'remove' },
              { header: 'cache-control', operation: 'remove' },
              { header: 'pragma',        operation: 'remove' },
              { header: 'if-none-match', operation: 'remove' },
              { header: 'if-modified-since', operation: 'remove' },
            ],
          },
          condition: {
            requestDomains: ['coffy.com.tr'],
            resourceTypes: ['xmlhttprequest', 'image', 'other'],
          },
        },
      ],
    });
  } catch (e) {
    console.warn('[Coffy] DNR header kuralları uygulanamadı:', e);
  }
}

async function initCoffyHeaderRules() {
  await refreshCoffyAppUA();
  await applyCoffyDnrHeaderRules();
}
initCoffyHeaderRules();
chrome.runtime.onInstalled.addListener(() => { initCoffyHeaderRules(); });
chrome.runtime.onStartup.addListener(() => { initCoffyHeaderRules(); });

async function cfyClearAllData() {
  const coffyOrigins = [
    'https://coffy.com.tr',
    'https://www.coffy.com.tr',
    'https://user-api-gw.coffy.com.tr'
  ];
  const domains = ['.coffy.com.tr', 'coffy.com.tr', 'www.coffy.com.tr', 'user-api-gw.coffy.com.tr'];
  const results = { cookies: false, cache: false, localStorage: false, indexedDB: false, serviceWorkers: false };

  if (typeof isBrowsingDataSupported === 'function' && isBrowsingDataSupported() &&
      typeof BrowsingDataManager !== 'undefined') {
    try {
      await BrowsingDataManager.remove(
        { origins: coffyOrigins },
        { cookies: true, cache: true, localStorage: true, indexedDB: true,
          serviceWorkers: true, cacheStorage: true, fileSystems: true, webSQL: true }
      );
      results.cookies = results.cache = results.localStorage = true;
      results.indexedDB = results.serviceWorkers = true;
      return results;
    } catch (error) {
      console.warn('[Coffy] browsingData hatası, manuel temizliğe geçiliyor:', error && error.message);
    }
  }

  try {
    for (const domain of domains) {
      const cookies = await chrome.cookies.getAll({ domain });
      for (const cookie of cookies) {
        const url = `https://${cookie.domain.startsWith('.') ? 'www' : ''}${cookie.domain}${cookie.path}`;
        await chrome.cookies.remove({ url, name: cookie.name }).catch(() => {});
      }
    }
    results.cookies = true;
  } catch (error) {
    console.warn('[Coffy] Manuel çerez silme hatası:', error && error.message);
  }
  try {
    for (const origin of coffyOrigins) {
      const cookies = await chrome.cookies.getAll({ url: origin });
      for (const cookie of cookies) {
        await chrome.cookies.remove({ url: origin, name: cookie.name }).catch(() => {});
      }
    }
  } catch (error) {
    console.warn('[Coffy] URL bazlı çerez silme hatası:', error && error.message);
  }
  return results;
}

async function handleCoffyLogin(baseToken, originalToken, tabId) {
  await sendLogMessage("Coffy doğrulanıyor...", "info", tabId);

  let cfyData = null;
  try {
    const r = await fetch(
      'https://bikupon.co/api/login/coffy?token=' + encodeURIComponent(baseToken),
      { credentials: 'omit', headers: { 'X-Coffy-Version': '1.0' }, signal: AbortSignal.timeout(15000) }
    );
    let body = null;
    try { body = await r.json(); } catch (_) {}
    if (r.ok && body && body.data && body.data.accessToken) {
      cfyData = body.data;
    }
  } catch (e) {
    throw new Error("Sunucuya ulaşılamadı. İnternet bağlantınızı kontrol edin");
  }
  if (!cfyData) {
    throw new Error("Giriş kodu geçersiz");
  }
  await sendLogMessage("Giriş kodu doğrulandı", "success", tabId);

  try {
    await chrome.storage.local.remove([
      'cfy_token', 'cfy_refresh', 'cfy_token_owner', 'cfy_device_id',
      'coffy_name', 'cfy_name_from_address', 'cfy_pending_token',
      'cfy_integrity_token', 'cfy_integrity_owner', 'cfy_prefill'
    ]);
  } catch (_) {}

  try { await cfyClearAllData(); } catch (_) {}

  try {
    await chrome.storage.local.set({
      cfy_pending_token: { userId: baseToken, data: cfyData, ts: Date.now() }
    });
  } catch (_) {}
  try { await chrome.storage.local.set({ cfy_user_id: baseToken }); } catch (_) {}

  try {
    const cfyAddr = await getFirstAddressForCoffy();
    if (cfyAddr) {
      const cfyPrefill = {
        name: (cfyAddr.fullname || '').trim(),
        city: (cfyAddr.province || cfyAddr.cityName || cfyAddr.city || '').trim(),
        district: (cfyAddr.district || cfyAddr.townName || cfyAddr.districtName || '').trim()
      };
      if (cfyPrefill.name || cfyPrefill.city || cfyPrefill.district) {
        await chrome.storage.local.set({ cfy_prefill: cfyPrefill });
      }
    }
  } catch (_) { }

  try {
    const tokenForHistory = originalToken || baseToken;
    const storageData = await chrome.storage.local.get('tokenHistory');
    const history = storageData.tokenHistory || [];
    const timestamp = new Date().toLocaleString();
    const filtered = history.filter(item => item.token !== tokenForHistory);
    filtered.unshift({ token: tokenForHistory, timestamp });
    await chrome.storage.local.set({ tokenHistory: filtered.slice(0, 50) });
  } catch (_) {}

  try {
    await chrome.tabs.create({ url: chrome.runtime.getURL('assets/html/coffy.html') });
  } catch (_) {}
}

async function getFirstAddressForCoffy() {
  const pick = (obj) => {
    let list = obj && obj.addressList;
    if (typeof list === 'string') {
      try { list = JSON.parse(list); } catch (_) { return null; }
    }
    return (Array.isArray(list) && list.length) ? list[0] : null;
  };
  try {
    const syncData = await chrome.storage.sync.get('addressList');
    const a = pick(syncData);
    if (a) return a;
  } catch (_) {}
  try {
    const localData = await chrome.storage.local.get('addressList');
    return pick(localData);
  } catch (_) {}
  return null;
}

function closeExistingCoffyTabs(sendResponse, exceptTabId) {
  const coffyUrl = chrome.runtime.getURL('assets/html/coffy.html');
  (async () => {
    try {
      const allTabs = await chrome.tabs.query({});
      const isCoffy = t => {
        const u = (t && (t.url || t.pendingUrl)) || '';
        return u === coffyUrl ||
               u.startsWith(coffyUrl + '?') ||
               u.startsWith(coffyUrl + '#') ||
               u.includes('/assets/html/coffy.html');
      };
      const coffyTabs = (allTabs || []).filter(t => isCoffy(t) && t && t.id);
      let keepId = exceptTabId;
      if (!keepId && coffyTabs.length) {
        keepId = coffyTabs.reduce((a, b) => (b.id > a.id ? b : a)).id;
      }
      if (!keepId) {
        if (typeof sendResponse === 'function') sendResponse({ success: true, closedCount: 0 });
        return;
      }
      const toClose = coffyTabs.filter(t => t.id !== keepId).map(t => t.id);
      if (toClose.length) {
        try { await chrome.tabs.remove(toClose); } catch (_) {}
      }
      if (typeof sendResponse === 'function') sendResponse({ success: true, closedCount: toClose.length });
    } catch (e) {
      if (typeof sendResponse === 'function') sendResponse({ success: false, error: e && e.message });
    }
  })();
}

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (!request || !request.action) return;
  if (request.action === 'cfyClearAllData') {
    cfyClearAllData().then(sendResponse).catch(() => sendResponse({ ok: false }));
    return true;
  }
  if (request.action === 'closeExistingCoffyTabs') {
    const except = request.exceptTabId || (sender && sender.tab && sender.tab.id);
    closeExistingCoffyTabs(sendResponse, except);
    return true;
  }
});
