(function() {
  'use strict';


  if (!window.migrosKupon) {
    try {
      window.migrosKupon = {
          appliedCouponData: null,
          currentService: null,
          validDiscountId: null,
          originalCouponId: null,
          couponUIContainer: null,
          originalPrice: null
      };
    } catch(e) {}
  }

  try {
    GM_addStyle(couponUIStyles);
  } catch (error) {
    console.error('CSS ekleme hatası:', error);
  }

  function monitorPageChanges() {
      const _PAYMENT_SUMMARY_SEL = 'fe-line-checkout-price-summary, fe-line-checkout-summary-desktop';
      let lastUrl = location.href;
      let uiAddAttempted = false;

      const observer = new MutationObserver((mutations) => {
          let paymentSummaryAppeared = false;
          for (const mutation of mutations) {
              if (mutation.type === 'childList' && mutation.addedNodes.length > 0) {
                  for (const node of mutation.addedNodes) {
                      if (node.nodeType === Node.ELEMENT_NODE) {
                           if (node.matches && (node.matches(_PAYMENT_SUMMARY_SEL) || node.querySelector(_PAYMENT_SUMMARY_SEL))) {
                               paymentSummaryAppeared = true;
                               break;
                           }
                      }
                  }
              }
              if (paymentSummaryAppeared) break;
          }


          if (lastUrl !== location.href || paymentSummaryAppeared) {
              lastUrl = location.href;
              uiAddAttempted = false;

              if (!location.href.includes('/odeme/')) {
                  clearAppliedCouponUI(true);
                  if (window.migrosKupon.couponUIContainer) {
                      window.migrosKupon.couponUIContainer.remove();
                      window.migrosKupon.couponUIContainer = null;
                  }
              }
          }

          if (!uiAddAttempted && location.href.includes('/odeme/')) {
               const paymentSummaryAvailable = document.querySelector('fe-line-checkout-price-summary, fe-line-checkout-summary-desktop');
               if (paymentSummaryAvailable && !document.getElementById('migros-coupon-container')) {
                  addCouponUI();
                  uiAddAttempted = true;
              } else if (!paymentSummaryAvailable) {
               }
          }
      });

      if (document.body) observer.observe(document.body, { childList: true, subtree: true });

      if (location.href.includes('/odeme/')) {
          setTimeout(() => {
               if (!document.getElementById('migros-coupon-container')) {
                    addCouponUI();
                    uiAddAttempted = true;
               }
          }, 2000);
      }
  }

  function removePWAManifestLinks() {
      const manifestLinks = document.querySelectorAll('link[rel="manifest"], link[href*="manifest.json"], link[href*="ngsw.json"]');
      manifestLinks.forEach(link => {
          link.remove();
      });
      
      const observer = new MutationObserver((mutations) => {
          mutations.forEach((mutation) => {
              mutation.addedNodes.forEach((node) => {
                  if (node.nodeType === Node.ELEMENT_NODE) {
                      if (node.tagName === 'LINK' && 
                          (node.rel === 'manifest' || 
                           node.href.includes('manifest.json') || 
                           node.href.includes('ngsw.json'))) {
                          node.remove();
                      }
                      
                      const manifestLinks = node.querySelectorAll && node.querySelectorAll('link[rel="manifest"], link[href*="manifest.json"], link[href*="ngsw.json"]');
                      if (manifestLinks) {
                          manifestLinks.forEach(link => {
                              link.remove();
                          });
                      }
                  }
              });
          });
      });
      
      if (document.head) {
          observer.observe(document.head, { childList: true, subtree: true });
      } else {
          document.addEventListener('DOMContentLoaded', () => {
              if (document.head) observer.observe(document.head, { childList: true, subtree: true });
          }, { once: true });
      }
  }

  if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', removePWAManifestLinks);
  } else {
      removePWAManifestLinks();
  }

  if (!window._kuppoHistoryOverrideActive) {
    window._kuppoHistoryOverrideActive = true;
    const _origPush = history.pushState;
    const _origReplace = history.replaceState;
    history.pushState = function() {
      _origPush.apply(history, arguments);
      window.postMessage({ source: 'MIGROS_KUPON_EXTENSION', action: 'spaNavigate', url: location.href }, '*');
    };
    history.replaceState = function() {
      _origReplace.apply(history, arguments);
      window.postMessage({ source: 'MIGROS_KUPON_EXTENSION', action: 'spaNavigate', url: location.href }, '*');
    };
    window.addEventListener('popstate', function() {
      window.postMessage({ source: 'MIGROS_KUPON_EXTENSION', action: 'spaNavigate', url: location.href }, '*');
    });
  }

  if (document.readyState === 'complete' || document.readyState === 'interactive') {
      monitorPageChanges();
  } else {
      window.addEventListener('load', function() {
          monitorPageChanges();
      });
  }

  if (!window._kuppoProxyListenerActive) {
    window._kuppoProxyListenerActive = true;
    window.addEventListener('message', function(event) {
      if (event.source !== window || !event.data || event.data.source !== 'MIGROS_KUPON_EXTENSION_CONTENT') {
        return;
      }
      
      if (event.data.action === 'proxyResponse') {
        const { requestId, response } = event.data;
        
        if (response && !response.headers) {
            response.headers = {};
        }
        
        if (window.migrosKupon && window.migrosKupon.xhrCallbacks && window.migrosKupon.xhrCallbacks[requestId]) {
          window.migrosKupon.xhrCallbacks[requestId](response);
        }
        
        if (window.migrosKupon && window.migrosKupon.fetchCallbacks && window.migrosKupon.fetchCallbacks[requestId]) {
          window.migrosKupon.fetchCallbacks[requestId](response);
        }
      }
    });
  }

})();
