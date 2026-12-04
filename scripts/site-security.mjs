import {createHash} from 'node:crypto';

export function contentSecurityPolicy(html) {
  const hashes=new Set();
  for(const [,attrs,body] of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)) {
    if(/\bsrc\s*=/i.test(attrs)||!body.trim())continue;
    hashes.add(`'sha256-${createHash('sha256').update(body.replace(/\r\n?/g,'\n')).digest('base64')}'`);
  }
  return ["default-src 'self'",`script-src 'self' 'wasm-unsafe-eval' ${[...hashes].join(' ')}`.trim(),"script-src-attr 'none'","style-src 'self' 'unsafe-inline'","img-src 'self' https: data: blob:","font-src 'self' data:","connect-src 'self' blob:","media-src 'self' blob: data:","worker-src 'self' blob:","frame-src 'self' blob:","object-src 'none'","base-uri 'none'","form-action 'self'"].join('; ');
}

export function secureHTML(html) {
  html=html.replace(/<meta data-site-security="csp"[^>]*>\s*/gi,'');
  const policy=contentSecurityPolicy(html).replaceAll('&','&amp;').replaceAll('"','&quot;');
  const meta=`<meta data-site-security="csp" http-equiv="Content-Security-Policy" content="${policy}">`;
  // Put the policy before scripts, styles, and other resource requests.
  return html.replace(/<head\b[^>]*>/i,head=>head+meta);
}
