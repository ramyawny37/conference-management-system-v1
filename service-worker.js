const APP_VERSION = '3.6.4';
const DEVELOPMENT_PROJECT_REF = 'gppwltrifgfxrkzvvxoe';
const DEVELOPMENT_PATH = '/conference-management-system-development-preview/';
const IS_DEVELOPMENT = self.location.pathname.indexOf(DEVELOPMENT_PATH) === 0 ||
  self.location.pathname.indexOf('/conference-management-system-v1' + DEVELOPMENT_PATH) === 0;
const CACHE_NAMESPACE = IS_DEVELOPMENT
  ? 'cms:development:' + DEVELOPMENT_PROJECT_REF + ':'
  : '';
const CACHE_PREFIX = CACHE_NAMESPACE + 'conference-manager-core-';
const CACHE_REVISION = IS_DEVELOPMENT
  ? 'development-source-2a7fa1519303-design-foundation-v1'
  : 'production-3-6-4-notification-mobile-v2';
// Reinstall the Development worker for the canonical Reservations runtime and Communications center navigation.
const CACHE_NAME = CACHE_PREFIX + 'v' + APP_VERSION + '-' + CACHE_REVISION;
const CORE_ASSETS = [
  './',
  './index.html',
  './design-system-reference.html',
  './shared-design-tokens.css?rev=platform-design-tokens-v8',
  './fonts/tajawal-arabic-400-normal.woff2',
  './fonts/tajawal-latin-400-normal.woff2',
  './fonts/tajawal-arabic-500-normal.woff2',
  './fonts/tajawal-latin-500-normal.woff2',
  './fonts/tajawal-arabic-700-normal.woff2',
  './fonts/tajawal-latin-700-normal.woff2',
  './fonts/tajawal-arabic-800-normal.woff2',
  './fonts/tajawal-latin-800-normal.woff2',
  './style.css?rev=conference-cleanup-v123',
  './canonical-platform-shell.css?rev=platform-header-mobile-v4',
  './modules/reservations/reservations-module.css?rev=source-2a7fa1519303',
  './js/application-routing.js?rev=application-route-memory-v1',
  './js/storage/environment-namespace.js',
  './js/storage/indexeddb.js?rev=single-local-persistence-v1',
  './js/storage/storage-repository.js?rev=house-template-local-authority-v1',
  './js/storage/full-backup.js?rev=restore-verification-v1',
  './js/supabase/public-config.js',
  './js/platform-reference-data.js?rev=platform-reference-data-v1',
  './js/supabase/runtime-config.js',
  './js/supabase/device-storage-namespace.js?rev=project-device-storage-isolation-v1',
  './js/supabase/device-session.js?rev=reservations-error-envelope-issue18-v1',
  './js/supabase/conference-device-operation-contract.js?rev=permission-audit-closure-v1',
  './js/supabase/warehouse-device-operation-contract.js?rev=beneficiary-account-v3',
  './js/supabase/platform-device-operation-contract.js?rev=canonical-bundle-v1',
  './js/supabase/warehouse-transport.js?rev=phase-w1-v1',
  './js/supabase/client.js?rev=target-device-argument-preservation-v1',
  './js/supabase/auth.js?rev=account-session-identity-v1',
  './js/platform-integration.js?rev=live-sync-v6',
  './js/platform-home-dashboard.js?rev=unified-platform-state-home-v4',
  './js/supabase/canonical-conference-discovery.js?rev=conference-house-link-repair-v3',
  './js/supabase/canonical-conference-transport.js?rev=p6i-b2-v1',
  './js/supabase/canonical-conference-restaurant.js?rev=p6i-b3-v1',
  './js/supabase/canonical-template-library.js?rev=canonical-template-read-write-v2',
  './js/supabase/conference-canonical-bundle.js?rev=canonical-bundle-v1',
  './modules/reservations/reservations-module.js?rev=source-2a7fa1519303',
  './js/supabase/system-access-service.js?rev=conference-create-authorization-v1',
  './js/sync/diagnostics-privacy-policy.js?rev=platform-capability-authority-v1',
  './js/sync/access-diagnostics-ui.js?rev=platform-first-login-coordinator-v1',
  './js/supabase/device-identity.js?rev=project-device-storage-isolation-v1',
  './js/supabase/device-enrollment.js?rev=account-scoped-device-key-selection-v1',

  './js/supabase/device-authorization-administration-service.js?rev=canonical-owner-passkey-gate-v2',

  './js/sync/device-authorization-administration-ui.js?rev=canonical-owner-passkey-gate-v2',
  './js/sync/startup-conference-discovery.js?rev=shared-template-library-v1',
  './js/sync/conference-locks.js?rev=conference-lock-release-diagnostics-v1',
  './js/sync/conference-edit-lock-manager.js?rev=canonical-conference-id-v1',
  './js/sync/template-diagnostic-export.js?rev=house-template-local-authority-v1',
  './js/sync/sync-settings-ui.js?rev=platform-first-login-coordinator-v1',
  './js/supabase/first-system-bootstrap-service.js?rev=first-owner-bootstrap-hardening-v1',
  './js/sync/startup-access-gate.js?rev=conference-canonical-refresh-v1',
  './js/sync/conference-activation-authorization.js?rev=canonical-conference-id-v1',
  './js/sync/user-management-read-service.js?rev=platform-administration-unification-v2',
  './js/sync/user-management-ui.js?rev=platform-admin-security-retirement-v1',
  './js/sync/module-permission-administration-service.js?rev=platform-administration-unification-v2',
  './js/sync/module-permission-administration-ui.js?rev=beneficiary-account-v2',
  './js/sync/platform-administration-ui.js?rev=platform-admin-security-retirement-v1',
  './js/sync/conference-linking-attempt-store.js',
  './js/sync/discovered-conference-open-service.js?rev=conference-open-scoped-state-v2',
  './utils.js',
  './core.js?rev=conference-legacy-functional-cutover-v1',
  './people.js?rev=canonical-conference-schema-v1',
  './houses.js?rev=template-floor-conference-sync-v1',
  './transport.js?rev=conference-legacy-functional-cutover-v1',
  './houseTemplates.js?rev=conference-settings-canonical-retirement-v1',
  './state.js?rev=houses-floor-type-filter-v1',
  './js/conference/accounts.js?rev=development-3-4-0-platform-foundation-v1',
  './js/conference-template-houses-editor.js?rev=conference-settings-canonical-retirement-v1',
  './cards.js?rev=canonical-cards-no-legacy-people-v1',
  './libs/xlsx.full.min.js',
  './libs/supabase.js?rev=supabase-js-2-112-4-local-v1',
  './js/ui-icons.js?rev=warehouse-original-shell-round1-v6',
  './js/warehouse/format.js?rev=warehouse-format-v1',
  './js/warehouse/dashboard.js?rev=warehouse-dashboard-v4',
  './js/warehouse/current-store-context.js?rev=warehouse-current-store-context-v1',
  './js/warehouse/entry-kit.js?rev=warehouse-entry-kit-v1',
  './js/warehouse/historical-operations.js?rev=warehouse-issue-entry-v12',
  './js/warehouse/receipt-entry.js?rev=warehouse-receipt-entry-v1',
  './js/warehouse/transfer-entry.js?rev=warehouse-transfer-entry-v1',
  './js/warehouse/adjustment-entry.js?rev=warehouse-adjustment-entry-v1',
  './js/warehouse/party-management.js?rev=warehouse-party-management-v4',
  './js/warehouse/account-views.js?rev=warehouse-account-views-v3',
  './js/warehouse/beneficiary-accounts.js?rev=warehouse-beneficiary-accounts-v7',
  './js/warehouse/supplier-accounts.js?rev=warehouse-supplier-accounts-v4',
  './js/warehouse/reports.js?rev=warehouse-reports-v10',
  './js/warehouse/remaining-operations.js?rev=bulk-ux-v18',
  './js/warehouse/workspace.js?rev=bulk-ux-v30',
  './script.js?rev=conference-cleanup-v123',
  './version.js',
  './pwa.js?rev=notification-realtime-loop-guard-v1',
  './libs/html2canvas.min.js',
  './assets/logo.jpg',
  './assets/make-a-difference-logo-v2.png',
  './icons/icon-192x192-v3.png',
  './icons/icon-512x512-v3.png',
  './icons/icon-maskable-512-v3.png',
  './icons/apple-touch-icon-180x180-v3.png',
  './icons/icon-152x152-v3.png',
  './icons/icon-96x96-v3.png',
  './icons/favicon-32x32-v3.png'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => {
        console.log('Opened cache');
        return cache.addAll(CORE_ASSETS.map(asset => new Request(asset, { cache: 'reload' })));
      })
      .catch(error => {
        return caches.delete(CACHE_NAME).then(() => {
          throw error;
        });
      })
  );
});

function handleNavigationRequest(request) {
  const homeCacheKey = './';

  return fetch(request,{cache:'no-store'})
    .then(response => {
      const responseUrl = new URL(response.url);
      const canCacheResponse = response.ok &&
        responseUrl.origin === self.location.origin;

      if (!canCacheResponse) {
        return response;
      }

      const responseToCache = response.clone();
      return caches.open(CACHE_NAME)
        .then(cache => cache.put(homeCacheKey, responseToCache))
        .catch(() => null)
        .then(() => response);
    })
    .catch(() => {
      return caches.open(CACHE_NAME)
        .then(cache => cache.match(homeCacheKey));
    });
}

function developmentNetworkFirst(request) {
  return fetch(new Request(request,{cache:'no-store'}))
    .then(response => {
      if (!response || !response.ok) return response;
      const responseToCache=response.clone();
      return caches.open(CACHE_NAME)
        .then(cache => cache.put(request,responseToCache))
        .catch(() => null)
        .then(() => response);
    })
    .catch(() => caches.open(CACHE_NAME).then(cache => cache.match(request)));
}

function productionPublicConfigNetworkOnly(request) {
  return fetch(new Request(request,{cache:'no-store'}))
    .then(response => response)
    .catch(() => new Response('',{
      status:503,
      statusText:'Production configuration unavailable',
      headers:{'Cache-Control':'no-store'}
    }));
}

self.addEventListener('fetch', event => {
  const request = event.request;
  const requestUrl = new URL(request.url);

  if (
    request.method !== 'GET' ||
    (requestUrl.protocol !== 'http:' && requestUrl.protocol !== 'https:') ||
    requestUrl.origin !== self.location.origin
  ) {
    return;
  }

  // Development Preview must load its own deployed files directly. Intercepting
  // every asset through the worker can stall a reload while a new release is
  // activating and also hides network failures behind stale cache responses.
  if (IS_DEVELOPMENT) {
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith(handleNavigationRequest(request));
    return;
  }

  if (IS_DEVELOPMENT && requestUrl.pathname === '/manifest.json') {
    event.respondWith(
      Promise.resolve(new Response(JSON.stringify({
        name: 'Integrated Management Platform Development',
        short_name: 'Platform Dev',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        theme_color: '#123E7A',
        background_color: '#123E7A'
      }), {
        status: 200,
        headers: { 'Content-Type': 'application/manifest+json', 'Cache-Control':'no-store' }
      }))
    );
    return;
  }

  if (IS_DEVELOPMENT) {
    event.respondWith(developmentNetworkFirst(request));
    return;
  }

  if (requestUrl.pathname.endsWith('/js/supabase/public-config.js')) {
    event.respondWith(productionPublicConfigNetworkOnly(request));
    return;
  }

  event.respondWith(
    caches.open(CACHE_NAME).then(cache => {
      return cache.match(request).then(response => {
        return response || fetch(request);
      });
    })
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(cacheNames => {
      return Promise.all(
        cacheNames.map(cacheName => {
          if (cacheName.startsWith(CACHE_PREFIX) && cacheName !== CACHE_NAME) {
            return caches.delete(cacheName);
          }
        })
      ).then(() => self.clients.claim());
    })
  );
});

self.addEventListener('push',event=>{let data={};try{data=event.data?event.data.json():{}}catch(error){}const notificationEventId=String(data.notificationEventId||'').trim();const title=String(data.title||'منظومة الإدارة المتكاملة');const options={body:String(data.body||'لديك إشعار جديد'),icon:'./icons/icon-192x192-v3.png',badge:'./icons/icon-96x96-v3.png',data:{notificationEventId,url:String(data.url||'./')},tag:notificationEventId?'platform-notification:'+notificationEventId:'platform-notification',renotify:false};event.waitUntil(Promise.all([self.registration.showNotification(title,options),clients.matchAll({type:'window',includeUncontrolled:true}).then(list=>{list.forEach(client=>client.postMessage({action:'platformNotification',notificationEventId,type:String(data.type||''),url:String(data.url||'./')}));})]));});
self.addEventListener('notificationclick',event=>{event.notification.close();const rawUrl=String(event.notification.data&&event.notification.data.url||'./');const target=new URL(rawUrl,self.registration.scope).href;event.waitUntil(clients.matchAll({type:'window',includeUncontrolled:true}).then(list=>{const targetScope=new URL(self.registration.scope).pathname;const scopedClient=list.find(client=>{try{return new URL(client.url).pathname.indexOf(targetScope)===0}catch(error){return false}});if(scopedClient&&'focus' in scopedClient){scopedClient.navigate(target);return scopedClient.focus()}return clients.openWindow?clients.openWindow(target):null}))});
self.addEventListener('message', event => {
  if (!event.data || !event.data.action) return;

  if (event.data.action === 'skipWaiting') {
    event.waitUntil(self.skipWaiting());
    return;
  }

  if (event.data.action === 'getVersion' && event.ports && event.ports[0]) {
    event.ports[0].postMessage({
      action: 'versionInfo',
      version: APP_VERSION
    });
    return;
  }

  if (event.data.action === 'getUpdateDiagnostics' && event.ports && event.ports[0]) {
    event.ports[0].postMessage({
      action:'updateDiagnostics',
      version:APP_VERSION,
      cacheRevision:CACHE_REVISION,
      cacheName:CACHE_NAME
    });
  }
});
