// The stage can run trip flows with test identities, but must not send real
// verification messages or use commercial integrations inherited from hosting.
const STAGING_WORKER_HOST = 'mishwar-api-staging.abduuallah3.workers.dev';
const STAGING_HOSTS = new Set([
  STAGING_WORKER_HOST,
  'mishwar-captain-staging.vercel.app',
]);
const PROVIDER_BINDINGS = [
  'AUTHENTICA_API_KEY', 'AUTHENTICA_TEMPLATE_ID',
  'TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN', 'TWILIO_PROXY_SERVICE_SID',
  'RESEND_API_KEY', 'MISHWAR_EMAIL_FROM',
  'MOYASAR_PUBLIC_KEY', 'MOYASAR_SECRET_KEY', 'MOYASAR_WEBHOOK_SECRET',
  'GOOGLE_MAPS_BROWSER_KEY', 'TOMTOM_API_KEY', 'TOMTOM_MAPS_BROWSER_KEY',
  'ABLY_API_KEY', 'VAPID_PRIVATE_JWK', 'VAPID_PUBLIC_KEY', 'VAPID_SUBJECT',
  'FCM_SERVICE_ACCOUNT_JSON',
];

export function isCanonicalStagingWorker(request) {
  return new URL(request.url).hostname === STAGING_WORKER_HOST;
}

export function isIsolatedStage(env, request) {
  return env.MISHWAR_STAGING === '1' || (request && STAGING_HOSTS.has(new URL(request.url).hostname));
}

function dedicatedStageRoute(value) {
  if (typeof value !== 'string' || !value.trim()) return undefined;
  try {
    const endpoint = new URL(value);
    if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password || endpoint.search || endpoint.hash ||
        ['router.project-osrm.org', 'routing.openstreetmap.de'].includes(endpoint.hostname.replace(/\.$/, ''))) return undefined;
    return endpoint.href;
  } catch { return undefined; }
}

function dedicatedStageKey(value) {
  return typeof value === 'string' && value.length >= 32 ? value : undefined;
}

export function isolatedStageBindings(env) {
  const result = {
    ...env,
    MISHWAR_STAGING: '1',
    OSRM_BASE_URL: dedicatedStageRoute(env.MISHWAR_STAGING_OSRM_BASE_URL),
    OSRM_FALLBACK_URL: undefined,
    REQUIRE_COMMERCIAL_ROUTES: 'false',
    RIDER_SERVICE_KEY: dedicatedStageKey(env.MISHWAR_STAGING_RIDER_KEY),
    ADMIN_SERVICE_KEY: dedicatedStageKey(env.MISHWAR_STAGING_ADMIN_KEY),
    ALLOW_PUBLIC_ROUTE_QUOTES: 'false',
    TOMTOM_ENABLED: 'false', MOYASAR_ENABLED: 'false', APPLE_PAY_ENABLED: 'false',
    SCHEDULER_ENABLED: 'false', NATIVE_PUSH_ENABLED: 'false',
  };
  for (const key of PROVIDER_BINDINGS) delete result[key];
  return result;
}
