
'use strict';

function isTokenEndpoint(url) {
  return url && (url.includes('users/tokens'));
}

function isLogoutEndpoint(url) {
  return url && (url.includes('auth/exit') || url.includes('users/closed-accounts') || url.includes('users/registration-blocks'));
}

function isScreenViewsEndpoint(url) {
  return url && url.includes('screen-views');
}

function isServiceWorkerFile(url) {
  return url && (
    url.includes('ngsw-worker.js') ||
    url.includes('/ngsw-worker.js') ||
    url.endsWith('ngsw-worker.js')
  );
}

function isPWAManifestFile(url) {
  return url && (
    url.includes('manifest.json') ||
    url.includes('/manifest.json') ||
    url.endsWith('manifest.json') ||
    url.includes('ngsw.json') ||
    url.includes('/ngsw.json') ||
    url.endsWith('ngsw.json') ||
    url.includes('ngsw.json?ngsw-cache-bust=') || url.includes("cookie-settings")
  );
}

function isProfileIconFile(url) {
  return url && (
    url.includes('profilim_icon_s.webp') ||
    url.includes('/profilim_icon_s.webp') ||
    url.endsWith('profilim_icon_s.webp')
  );
}

function isCheckoutScreensEndpoint(url) {
  return url && (
    url.includes('/checkouts/screens/single') || 
    url.includes('/checkouts/screens/hexapolygons') || 
    url.includes('/checkouts/screens/schedules')
  );
}

function isCustomTextsEndpoint(url) {
  return false;
  return (url && url.includes('custom-texts')) || url.includes('homepage/visibility');
}

function isYsProxyEndpoint(url) {
  return url && (
    url.includes('tr.fd-api.com/api/v5/purchase/intent') ||
    url.includes('tr.fd-api.com/api/v5/cart/checkout') ||
    url.includes('tr.fd-api.com/api/v5/cart/calculate') ||
    url.includes('tr.fd-api.com/api/v6/incentives-wallet/vouchers')
  );
}

function isYemekSepetiCalculateEndpoint(url) {
  return url && (
    url.includes('tr.fd-api.com/api/v5/cart/calculate') &&
    window.location.hostname.includes('yemeksepeti.com')
  );
}

function isYemekSepetiVouchersEndpoint(url) {
  return url && (
    url.includes('tr.fd-api.com/api/v6/incentives-wallet/vouchers') &&
    window.location.hostname.includes('yemeksepeti.com')
  );
}

function isPerseusAnalyticsEndpoint(url) {
  return url && (
    url.includes('perseus-productanalytics.deliveryhero.net') ||
    url.includes('/v1/insert/pandora/hit')
  );
}

function isMgProxyEndpoint(url) {
  return url && url.includes('rest.migros.com.tr') && (
    url.includes('/checkouts/screens/single') ||
    url.includes('/checkouts/screens/hexapolygons') ||
    url.includes('/checkouts/screens/schedules')
  );
}

function isTyProxyEndpoint(url) {
  return url && url.includes('api.tgoapis.com') && (
    url.includes('/meal-mmcheckout-sfxcarts-santral/carts/code-promotions') ||
    url.includes('/web-checkout-apicheckout-santral/carts/code-promotions') ||
    url.includes('/web-checkout-apicheckout-santral/carts/coupons') ||
    url.includes('/web-checkout-apicheckout-santral/carts')
  );
}

function isAnalyticsOrTrackingEndpoint(url) {
  if (!url) return false;
  
  const blockedPatterns = [
    "px-cloud.net",
    "sentry.io",
    "usercentrics.eu",
    "tvsquared.com",
    "icg-in.com",
    "braze.com",
    "api/v2/collector",
    "trackjs.com",
    "xhr/b/s",
    "cdn-cgi/rum",
    "px-cdn.net",
    "perseus-productanalytics",
    "/v5/action-log",
    "pxchk.net",
    "hotjar.io",
    "hotjar.com",
    "datadoghq.eu",
    "hexagon-analytics",
    "qualtrics.com",
    "datadog",
    "browser-intake-datadoghq.eu",
    "deliveryhero.com/api/logs",
    "bruce-ys-tr.production.eu.fintech.deliveryhero.com/api/logs",
    "at-display-eu.deliveryhero.io",
    "disco.deliveryhero.io/up-and-cross-sell",
    "action-log.yemeksepeti.com",
    "/v1/insert/pandora/hit",
    "perseus-productanalytics.deliveryhero.net",
    "conn-check.icg-in.info",
    "pagespeed.deliveryhero.net",
    "browser-http-intake.logs.datadoghq.eu/v1",
    "browser-http-intake",
    "browser-http-intake.logs.datadoghq.eu",
    "yemeksepeti.com/cdn-cgi/rum"
];
  
  return blockedPatterns.some(pattern => url.includes(pattern));
}
