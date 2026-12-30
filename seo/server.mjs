import { LEGACY_CATEGORIES, normalizeCategory } from '../public/catalog-categories.js';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { SITE, LOGO, CHOOSER_URL, CATEGORIES, categoryUrl, productUrl, pageMetadata, plainText, escapeHtml as esc, safeJson, safeImage, productSchema, organizationSchema, breadcrumbs } from './shared.mjs';

const FIELDS = 'id,title,description,category,images,price,promotional_price,stock,is_kit,kit_type,variants,created_at';
const ALIASES = {
  '/public/politicas.html': '/politicas.html',
  '/public/termos-de-uso.html': '/politicas.html#termos',
  '/termos-de-uso.html': '/politicas.html#termos',
  '/public/trocas-e-devolucoes.html': '/politicas.html#trocas',
  '/trocas-e-devolucoes.html': '/politicas.html#trocas',
  '/politica-de-envio': '/politicas.html#envio',
};

// Only the same public, anonymous catalog access already used by the storefront.
// No privileged key, user session, order, cart or account data is read here.
export function createCatalogLoader({ sourceHtml, fetchImpl = fetch, ttl = 30000, now = Date.now }) {
  const url = sourceHtml.match(/const SUPABASE_URL\s*=\s*"([^"]+)"/)?.[1];
  const key = sourceHtml.match(/const SUPABASE_ANON_KEY\s*=\s*"([^"]+)"/)?.[1];
  let cached, expires = 0, pending;
  return async function loadCatalog() {
    if (cached && now() < expires) return cached;
    if (pending) return pending;
    pending = (async () => {
      if (!url || !key) throw new Error('Public catalog configuration unavailable');
      const products = [];
      for (let offset = 0; ; offset += 500) {
        const endpoint = new URL('/rest/v1/products', url);
        endpoint.search = new URLSearchParams({ select: FIELDS, is_active: 'eq.true', b2b_category: 'eq.loja', order: 'created_at.desc,id.desc', offset: String(offset), limit: '500' }).toString();
        const response = await fetchImpl(endpoint, { headers: { apikey: key }, signal: AbortSignal.timeout(4000) });
        if (!response.ok) throw new Error(`Public catalog unavailable (${response.status})`);
        const batch = await response.json();
        if (!Array.isArray(batch)) throw new Error('Invalid public catalog response');
        products.push(...batch);
        if (batch.length < 500) break;
        if (offset >= 49500) throw new Error('Catalog exceeds sitemap capacity');
      }
      cached = products;
      expires = now() + ttl;
      return products;
    })();
    try { return await pending; } finally { pending = null; }
  };
}

// Published reviews only (the same rows the product page shows). No user id or e-mail is read.
const REVIEW_FIELDS = 'id,product_id,reviewer_name,rating,comment,created_at';
export function createReviewsLoader({ sourceHtml, fetchImpl = fetch, ttl = 300000, now = Date.now }) {
  const url = sourceHtml.match(/const SUPABASE_URL\s*=\s*"([^"]+)"/)?.[1];
  const key = sourceHtml.match(/const SUPABASE_ANON_KEY\s*=\s*"([^"]+)"/)?.[1];
  let cached, expires = 0;
  return async function loadReviews() {
    if (cached && now() < expires) return cached;
    if (!url || !key) throw new Error('Public reviews configuration unavailable');
    const reviews = [];
    for (let offset = 0; ; offset += 1000) {
      const endpoint = new URL('/rest/v1/product_reviews', url);
      endpoint.search = new URLSearchParams({ select: REVIEW_FIELDS, is_artificial: 'eq.false', order: 'created_at.desc,id.desc', offset: String(offset), limit: '1000' }).toString();
      const response = await fetchImpl(endpoint, { headers: { apikey: key }, signal: AbortSignal.timeout(6000) });
      if (!response.ok) throw new Error(`Public reviews unavailable (${response.status})`);
      const batch = await response.json();
      if (!Array.isArray(batch)) throw new Error('Invalid public reviews response');
      reviews.push(...batch);
      if (batch.length < 1000) break;
      if (offset >= 99000) throw new Error('Too many reviews for one feed');
    }
    cached = reviews;
    expires = now() + ttl;
    return reviews;
  };
}

const xmlText = value => esc(String(value ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, ''));
// Google Merchant Center product reviews feed (schema 2.3). Google requires review text,
// so rating-only reviews stay on the site but are left out of the feed.
export function reviewsFeed(products, reviews) {
  const byId = new Map(products.map(p => [String(p.id), p]));
  const items = reviews.flatMap(r => {
    const p = byId.get(String(r.product_id));
    const rating = Number(r.rating);
    const content = String(r.comment ?? '').trim();
    const time = new Date(r.created_at);
    if (!p || !content || !Number.isInteger(rating) || rating < 1 || rating > 5 || Number.isNaN(time.getTime())) return [];
    const name = plainText(r.reviewer_name) || 'Cliente';
    return [`<review><review_id>${xmlText(r.id)}</review_id><reviewer><name is_anonymous="true">${xmlText(name)}</name></reviewer><review_timestamp>${time.toISOString()}</review_timestamp><content>${xmlText(content)}</content><review_url type="group">${xmlText(productUrl(p.id))}</review_url><ratings><overall min="1" max="5">${rating}</overall></ratings><products><product><product_ids><skus><sku>${xmlText(p.id)}</sku></skus><brands><brand>FreoFigures</brand></brands></product_ids><product_name>${xmlText(plainText(p.title))}</product_name><product_url>${xmlText(productUrl(p.id))}</product_url></product></products><is_spam>false</is_spam><collection_method>post_fulfillment</collection_method></review>`];
  });
  return `<?xml version="1.0" encoding="UTF-8"?>\n<feed xmlns:vc="http://www.w3.org/2007/XMLSchema-versioning" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:noNamespaceSchemaLocation="http://www.google.com/shopping/reviews/schema/product/2.3/product_reviews.xsd"><version>2.3</version><publisher><name>FreoFigures</name></publisher><reviews>${items.join('')}</reviews></feed>`;
}

function jsonLd(id, data) { return `<script id="${id}" type="application/ld+json">${safeJson(data)}</script>`; }
export function addHead(html, { title, description, url, image }, schemas = []) {
  const head = `<title>${esc(title)}</title>
    <meta name="description" content="${esc(description)}">
    <link rel="canonical" href="${esc(url)}">
    <meta name="robots" content="index,follow,max-image-preview:large">
    <meta property="og:type" content="website"><meta property="og:locale" content="pt_BR">
    <meta property="og:site_name" content="FreoFigures">
    <meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(description)}">
    <meta property="og:url" content="${esc(url)}"><meta property="og:image" content="${esc(image || LOGO)}">
    <meta name="twitter:card" content="summary_large_image">
    ${jsonLd('organization-structured-data', organizationSchema)}${schemas.join('')}`;
  return html.replace(/<title>[\s\S]*?<\/title>/i, head);
}

function categoryLinks() {
  return Object.entries(CATEGORIES).map(([key, entry]) => `<a href="${esc(categoryUrl(key))}">${esc(entry[0])}</a>`).join(' · ');
}
function fallbackShell(content, id = '') {
  return `<section ${id ? `id="${id}"` : ''} style="max-width:1152px;margin:auto;padding:32px 24px;font-family:Arial,sans-serif;line-height:1.6"><a href="/">FreoFigures</a>${content}<nav aria-label="Categorias">${categoryLinks()}</nav><p><a href="/b2b.html">Soluções B2B para empresas</a> · <a href="/stls.html">Arquivos STL e 3MF</a> · <a href="/faq.html">Dúvidas frequentes</a> · <a href="/politicas.html">Políticas e atendimento</a></p></section>`;
}
export function renderHome(html, products, category, chooser = false) {
  const meta = pageMetadata(category, chooser);
  const selected = chooser ? [] : category === 'kit_fixo' ? products.filter(p => p.is_kit && p.kit_type === 'fixed')
    : category ? products.filter(p => !p.is_kit && normalizeCategory(p.category) === category) : products.slice(0, 4);
  const cards = selected.map(p => `<li><a href="${esc(productUrl(p.id))}">${esc(p.title)}</a></li>`).join('');
  const choices = chooser ? `<ul>${['games', 'religioso', 'feito_por_voces'].map(key => `<li><a href="${esc(categoryUrl(key))}">${esc(CATEGORIES[key][0])}</a></li>`).join('')}</ul><p><a href="${esc(categoryUrl('kit_fixo'))}">Kits prontos</a> · <a href="/montar-kit.html">Montar kit</a></p>` : '';
  const content = fallbackShell(`<h1>${esc(meta.title)}</h1><p>${esc(meta.description)}</p>${choices}<ul>${cards}</ul>`);
  return addHead(html, meta, category ? [jsonLd('breadcrumb-structured-data', breadcrumbs(category))] : [])
    .replace('<div id="root"></div>', `<div id="root">${content}</div>`);
}
export function renderProduct(html, p) {
  const schema = productSchema(p);
  const money = value => Number(value).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const priceText = schema.offers?.['@type'] === 'Offer' ? money(schema.offers.price) : schema.offers?.['@type'] === 'AggregateOffer' ? `${money(schema.offers.lowPrice)} a ${money(schema.offers.highPrice)}, conforme a opção` : '';
  const meta = { title: `${plainText(p.title)} | FreoFigures`, description: plainText(p.description).slice(0, 180) || `Conheça ${plainText(p.title)} na FreoFigures. Confira as opções disponíveis.`, url: productUrl(p.id), image: safeImage(p.images?.[0]) };
  const variants = (Array.isArray(p.variants) ? p.variants : []).filter(v => v.name && Array.isArray(v.options)).map(v => `<p>${esc(v.name)}: ${v.options.map(o => esc(typeof o === 'object' ? o.name : o)).join(', ')}</p>`).join('');
  const summary = fallbackShell(`<h1>${esc(p.title)}</h1>${meta.image ? `<img src="${esc(meta.image)}" alt="${esc(p.title)}" width="320" style="max-width:100%;height:auto">` : ''}<p>${esc(priceText)}</p><p style="white-space:pre-line">${esc(plainText(p.description))}</p>${variants}<p>${Number(p.stock) > 0 ? 'Em estoque' : 'Fora de estoque'}</p>`, 'seo-product-summary');
  return addHead(html, meta, [jsonLd('product-structured-data', schema), jsonLd('breadcrumb-structured-data', breadcrumbs(p.category, p))])
    .replace('<main id="page-content"', () => `${summary}\n<main id="page-content"`)
    .replace('<div id="root"></div>', () => `<div id="root">${summary}</div>`);
}
export function sitemap(products) {
  const categories = Object.keys(CATEGORIES).filter(key => key === 'kit_fixo' ? products.some(p => p.is_kit && p.kit_type === 'fixed') : products.some(p => !p.is_kit && normalizeCategory(p.category) === key));
  const urls = [`${SITE}/`, CHOOSER_URL, `${SITE}/b2b.html`, `${SITE}/stls.html`, `${SITE}/faq.html`, `${SITE}/politicas.html`, ...categories.map(categoryUrl), ...products.map(p => productUrl(p.id))];
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${[...new Set(urls)].map(url => `<url><loc>${esc(url)}</loc></url>`).join('')}</urlset>`;
}

// A linha religiosa tem página própria, com as mesmas URLs públicas da loja.
export const isReligiousProduct = p => p?.category === 'religioso' && !p.is_kit;
const RELIGIOUS_PAGES = new Set(['festas', 'pecas', 'dedicatoria', 'entrar', 'conta', 'sacola', 'pagamento', 'pedido', 'impressao']);
export const RELIGIOUS_PATH = /^\/religioso(?:\/([a-z]+))?\/?$/;
export function createSeoMiddleware({ root, outputDir, loadCatalog, loadReviews = async () => [], read = readFile, development = false }) {
  const templates = new Map();
  async function template(file) {
    const location = development ? path.join(root, file.endsWith('.html') ? file : `public/${file}`) : path.join(outputDir, file);
    if (development || !templates.has(file)) templates.set(file, await read(location, 'utf8'));
    return templates.get(file);
  }
  return async (req, res, next) => {
    if (!['GET', 'HEAD'].includes(req.method)) return next();
    const url = new URL(req.url || '/', SITE), pathname = url.pathname;
    const send = (status, type, body) => {
      res.statusCode = status;
      res.setHeader('Content-Type', `${type}; charset=utf-8`);
      res.setHeader('Cache-Control', 'no-cache');
      res.end(req.method === 'HEAD' ? undefined : body);
    };
    if (pathname === '/' && LEGACY_CATEGORIES.includes(url.searchParams.get('categoria'))) {
      url.searchParams.set('categoria', 'games');
      res.setHeader('Location', '/' + url.search); return send(301, 'text/plain', 'Moved permanently');
    }
    if (pathname === '/' && url.searchParams.get('categoria') === 'Todos') {
      url.searchParams.delete('categoria');
      url.searchParams.set('categorias', '1');
      res.setHeader('Location', '/' + url.search); return send(301, 'text/plain', 'Moved permanently');
    }
    if (Object.hasOwn(ALIASES, pathname)) {
      res.setHeader('Location', ALIASES[pathname]); return send(301, 'text/plain', 'Moved permanently');
    }
    if (/^\/(admin(?:\/|$)|auth(?:\/|$)|(?:login|cadastro|checkout|dashboard|meus-pedidos|obrigado|excluir-conta|minhas-criacoes|b2b-conta)\.html$)/.test(pathname)) {
      res.setHeader('X-Robots-Tag', 'noindex');
      return next();
    }
    if (pathname === '/robots.txt') return send(200, 'text/plain', `User-agent: *\nAllow: /\n\nSitemap: ${SITE}/sitemap.xml\n`);
    if (pathname === '/sitemap.xml') {
      try { return send(200, 'application/xml', sitemap(await loadCatalog())); }
      catch { res.setHeader('Retry-After', '60'); return send(503, 'text/plain', 'Sitemap temporariamente indisponível.'); }
    }
    if (pathname === '/avaliacoes-google.xml') {
      res.setHeader('X-Robots-Tag', 'noindex');
      try { const [products, reviews] = await Promise.all([loadCatalog(), loadReviews()]); return send(200, 'application/xml', reviewsFeed(products, reviews)); }
      catch { res.setHeader('Retry-After', '300'); return send(503, 'text/plain', 'Feed de avaliações temporariamente indisponível.'); }
    }
    const religious = pathname.match(RELIGIOUS_PATH);
    if (religious) {
      const page = religious[1];
      if (!page) {
        url.searchParams.set('categoria', 'religioso');
        res.setHeader('Location', '/' + url.search); return send(301, 'text/plain', 'Moved permanently');
      }
      if (!['festas', 'pecas'].includes(page)) res.setHeader('X-Robots-Tag', 'noindex');
      try { return send(RELIGIOUS_PAGES.has(page) ? 200 : 404, 'text/html', await template('religioso.html')); } catch (error) { return next(error); }
    }
    const isHome = pathname === '/' || pathname === '/index.html';
    const isProduct = pathname === '/produto';
    if (!isHome && !isProduct) return next();
    try {
      const category = url.searchParams.get('categoria');
      const html = await template(isProduct ? 'produto' : category === 'religioso' ? 'religioso.html' : 'index.html');
      const chooser = !category && url.searchParams.get('categorias') === '1';
      const invalidCategory = category !== null && !Object.hasOwn(CATEGORIES, category);
      const id = url.searchParams.get('id');
      if (isProduct && (!id || !/^[a-zA-Z0-9-]{1,80}$/.test(id))) return send(404, 'text/html', html);
      try {
        const products = await loadCatalog();
        if (isProduct) {
          const p = products.find(p => String(p.id) === id);
          if (!p) return send(404, 'text/html', html);
          // classico=1 mantém a página anterior, que tem o formulário de avaliação.
          const page = isReligiousProduct(p) && url.searchParams.get('classico') !== '1' ? await template('religioso.html') : html;
          return send(200, 'text/html', renderProduct(page, p));
        }
        if (invalidCategory) res.setHeader('X-Robots-Tag', 'noindex');
        return send(200, 'text/html', renderHome(html, products, invalidCategory ? null : category, chooser));
      } catch {
        // An upstream outage must not prevent the existing client-side shop from opening.
        // Serve its original template without stale stock/prices or incorrect 404 responses.
        return send(200, 'text/html', isProduct ? html : renderHome(html, [], invalidCategory ? null : category, chooser));
      }
    } catch (error) { next(error); }
  };
}

export function religiousDevMiddleware(loadCatalog) {
  return async (req, _res, next) => {
    const url = new URL(req.url || '/', SITE);
    let religious = RELIGIOUS_PATH.test(url.pathname) || (url.pathname === '/' && url.searchParams.get('categoria') === 'religioso');
    if (url.pathname === '/produto' && url.searchParams.get('classico') !== '1') {
      try { religious = isReligiousProduct((await loadCatalog()).find(p => String(p.id) === url.searchParams.get('id'))); } catch { /* mantém a página padrão */ }
    }
    if (religious) req.url = '/religioso.html' + url.search;
    next();
  };
}
export function seoPlugin() {
  let config;
  async function setup(server, development) {
    const sourceHtml = await readFile(path.join(config.root, 'index.html'), 'utf8');
    server.middlewares.use(createSeoMiddleware({ root: config.root, outputDir: path.resolve(config.root, config.build.outDir), development, loadCatalog: createCatalogLoader({ sourceHtml }), loadReviews: createReviewsLoader({ sourceHtml }) }));
  }
  return { name: 'freo-seo', configResolved(value) { config = value; },
    // Em desenvolvimento só a escolha da página religiosa é reproduzida; o HTML segue pelo Vite.
    async configureServer(server) {
      const sourceHtml = await readFile(path.join(config.root, 'index.html'), 'utf8');
      server.middlewares.use(religiousDevMiddleware(createCatalogLoader({ sourceHtml })));
    },
    // Vite handles transformations/HMR in development. Production HTML is served by preview.
    async configurePreviewServer(server) { await setup(server, false); },
  };
}
