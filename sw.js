/* sw.js
   AI Recap Service Worker

   ရည်ရွယ်ချက်:
   1. App ကို installable ဖြစ်စေမယ်
   2. Cache အဟောင်းတွေ မကပ်စေဘဲ code အသစ်ကို မြန်မြန် load ဖြစ်စေမယ်
   3. Request တွေကို service worker က မဖမ်းဘဲ browser/network ကို ပုံမှန်အတိုင်းပဲ ပေးမယ်
   4. APK/WebView ထဲမှာ refresh လုပ်တဲ့အခါ cache အဟောင်းတွေ ရှင်းလို့ရစေမယ်

   မှတ်ချက်:
   - Offline mode မထောက်ပံ့ပါ
   - App files တွေကို cache မလုပ်ပါ
   - Deploy အသစ်တင်ပြီး app ထဲမှာ code အဟောင်းကပ်နေတဲ့ ပြဿနာကို လျှော့ပေးဖို့ ရည်ရွယ်ပါတယ်
*/

const SW_VERSION = "ai-recap-sw-2026-12-08-01";

self.addEventListener("install", function () {
  self.skipWaiting();
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    (async function () {
      try {
        if (self.caches) {
          const cacheKeys = await caches.keys();

          await Promise.all(
            cacheKeys.map(function (key) {
              return caches.delete(key);
            })
          );
        }
      } catch (error) {
        console.warn("Service worker cache cleanup failed:", error);
      }

      try {
        await self.clients.claim();
      } catch (error) {
        console.warn("Service worker clients claim failed:", error);
      }

      try {
        const clients = await self.clients.matchAll({
          type: "window",
          includeUncontrolled: true
        });

        clients.forEach(function (client) {
          client.postMessage({
            type: "SW_ACTIVATED",
            version: SW_VERSION
          });
        });
      } catch (error) {
        console.warn("Service worker client message failed:", error);
      }
    })()
  );
});

self.addEventListener("fetch", function () {
  /*
    အရေးကြီး:
    ဒီမှာ event.respondWith() မခေါ်ပါ။

    အကျိုးရလဒ်:
    - request အားလုံးကို browser/WebView က network ဆီ ပုံမှန်အတိုင်းပို့မယ်
    - service worker cache ကြောင့် code အဟောင်း မကပ်တော့ပါ
    - Cloudflare Workers / Vercel / static hosting ဘက်က newest file ကို load လုပ်နိုင်မယ်
  */
});

self.addEventListener("message", function (event) {
  const data = event.data || {};

  if (data.type === "SKIP_WAITING") {
    self.skipWaiting();
    return;
  }

  if (data.type === "CLEAR_CACHE") {
    event.waitUntil(
      (async function () {
        try {
          const cacheKeys = await caches.keys();

          await Promise.all(
            cacheKeys.map(function (key) {
              return caches.delete(key);
            })
          );

          if (event.source) {
            event.source.postMessage({
              type: "CACHE_CLEARED",
              version: SW_VERSION
            });
          }
        } catch (error) {
          if (event.source) {
            event.source.postMessage({
              type: "CACHE_CLEAR_FAILED",
              error: error && error.message ? error.message : String(error)
            });
          }
        }
      })()
    );
  }
});
