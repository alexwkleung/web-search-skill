// Runs in the search results page. web.mjs and python/web.py both evaluate it as
// `(<this file>)(max, engine)`, engine being 'duckduckgo' or 'brave'.
//
// Structure-agnostic on purpose: every visible link, filtered, deduped, two per host. No
// result-card selectors, so a redesign degrades quality instead of silently emptying the results.
(max, engine) => {
  const clean = s => (s || '').replace(/\s+/g, ' ').trim();
  // A page's header, footer and navigation are never results. Brave's footer link to its security
  // page otherwise reads as one, and counts toward the results that decide whether to fall back.
  const chrome = el => !!el.closest('header,footer,nav,[role=banner],[role=contentinfo],[role=navigation]');
  const visible = el => {
    const r = el.getBoundingClientRect();
    const st = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && st.display !== 'none' && st.visibility !== 'hidden';
  };
  const own =
    engine === 'duckduckgo' ? /(^|\.)(duckduckgo\.com|duck\.com|duck\.ai)$/ : /(^|\.)(brave\.com|brave\.app)$/;
  // DuckDuckGo's HTML version links every result through duckduckgo.com/l/ with the real address
  // in the `uddg` parameter, so it is decoded here without following the redirect.
  const unwrap = u => {
    if (engine !== 'duckduckgo' || !/(^|\.)duckduckgo\.com$/.test(u.hostname) || u.pathname !== '/l/') return u;
    try { return new URL(u.searchParams.get('uddg') || ''); } catch { return u; }
  };
  // Brave ends some result anchors with a date line, which would otherwise be read as the title.
  const dateLine =
    /^(?:(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.? \d{1,2},? \d{4}|\d+ (?:second|minute|hour|day|week|month|year)s? ago)$/i;
  const titleOf = a => {
    const lines = (a.innerText || '').split('\n').map(clean).filter(Boolean);
    const named = lines.filter(l => !dateLine.test(l));
    return named.length ? named[named.length - 1] : '';
  };
  const snippetFor = (a, title) => {
    const anchorText = clean(a.innerText || '');
    let node = a.parentElement;
    for (let depth = 0; node && depth < 4; depth++, node = node.parentElement) {
      if (node.querySelectorAll('a[href]').length > 3) break;
      const full = clean(node.innerText || '');
      if (full.length <= anchorText.length + 40) continue;
      const body = clean(full.split(anchorText).join(' ').split(title).join(' '));
      if (body.length >= 20) return body.slice(0, 300);
    }
    return '';
  };
  // DuckDuckGo makes the description a link of its own to the same page, so the result's container
  // holds several links and the snippet walk stops short of it. The longest prose among a page's
  // other links is then its description. Prose, not an address: a URL as link text has no spaces.
  const descriptions = new Map();
  for (const a of document.querySelectorAll('a[href]')) {
    const text = clean(a.innerText || '');
    if ((text.match(/ /g) || []).length < 4 || !visible(a) || chrome(a)) continue;
    let u;
    try { u = unwrap(new URL(a.href)); } catch { continue; }
    const key = u.hostname + u.pathname;
    if (text.length > (descriptions.get(key) || '').length) descriptions.set(key, text);
  }
  const seen = new Set();
  const perHost = new Map();
  const results = [];
  for (const a of document.querySelectorAll('a[href]')) {
    if (results.length >= max) break;
    if (!visible(a) || chrome(a)) continue;
    const title = titleOf(a);
    if (title.length < 8) continue;
    let u;
    try { u = unwrap(new URL(a.href)); } catch { continue; }
    if (!/^https?:$/.test(u.protocol) || own.test(u.hostname)) continue;
    const key = u.hostname + u.pathname;
    if (seen.has(key)) continue;
    const used = perHost.get(u.hostname) || 0;
    if (used >= 2) continue;
    perHost.set(u.hostname, used + 1);
    seen.add(key);
    const description = descriptions.get(key) || '';
    const snippet = snippetFor(a, title) || (description.length > title.length ? description.slice(0, 300) : '');
    results.push({ title: title.slice(0, 180), url: u.href, snippet });
  }
  const body = document.body ? document.body.innerText : '';
  return JSON.stringify({
    results,
    anchors: document.querySelectorAll('a[href]').length,
    // The engine's own "nothing matched" line (DuckDuckGo's, Brave's). DuckDuckGo's empty page has
    // 2 links, as thin as a bot check, so only this line tells them apart. At a line start, where a
    // query echoed back on a check page cannot sit.
    empty: /^(No results found for |Not many great matches came back for your search)/m.test(body),
    blocked: /bots use duckduckgo|confirm this search was made by a human|select all squares|verifying you|not a bot|unusual traffic|are you a robot|verify you are human|complete the security check|captcha/i
      .test(body),
  });
}
