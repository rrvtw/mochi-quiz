'use strict';

function resolvePublicUrl(req) {
  const env = process.env.PUBLIC_URL;
  if (env && String(env).trim()) return String(env).trim().replace(/\/+$/, '');
  const xfProto = req.headers['x-forwarded-proto'];
  const proto = String((Array.isArray(xfProto) ? xfProto[0] : xfProto) || req.protocol || 'http')
    .split(',')[0]
    .trim();
  const xfHost = req.headers['x-forwarded-host'];
  const host = String((Array.isArray(xfHost) ? xfHost[0] : xfHost) || req.headers.host || 'localhost')
    .split(',')[0]
    .trim();
  return `${proto}://${host}`;
}

module.exports = { resolvePublicUrl };
