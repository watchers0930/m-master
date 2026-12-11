/* eslint-disable @typescript-eslint/no-require-imports -- Node CommonJS test helper. */
/* global require, module, Response, URL, Buffer */
// 가짜 네이버 검색광고 API(메모리 상태). 실제 네트워크·실제 키를 쓰지 않는다.
// - 인증: X-Customer·X-API-KEY가 등록된 키와 같고, X-Signature가 등록된 비밀키로 만든 서명과 같아야 한다(아니면 401).
// - 상태: 캠페인·공유예산·비즈채널. 호출 기록(calls)으로 순서·횟수·본문을 검증한다.
// - 장애 주입: hooks.before(call) → Response를 돌려주면 그 응답으로 대체(상태 변경 없음), hooks.after(call, res) → 응답 교체(상태는 이미 반영).
// - 적용(Task 9): 캠페인·광고그룹·키워드·소재 생성/조회/켜기·끄기, /stats(spend: id → salesAmt, 상태에 있는 캠페인은 0원 행, statsOmitIdle이면 spend에 없는 id는 빠짐).
//   createOverrides[kind] = 저장 시 덮어쓸 필드(네이버가 다른 값을 저장한 상황), ignoreAdLock = 소재 생성 시 userLock을 무시(false로 저장).
// - 공유예산(핫픽스 2026-11-11): POST는 campaignList 비었거나 deliveryMethod 없으면 400/1002, 목록 항목 customerId 없으면 3507 — 실운영 거부 고정.
//   만들면 목록 캠페인이 붙는다. PUT /ncc/campaigns/{id}?fields=sharedBudget = 붙이기(#962).
// - 감시·동기화(Task 11): dailyStats(KST 날짜 → id → 성과 행, 있으면 그 날 /stats는 이 표를 쓴다), bizmoney(GET /billing/bizmoney 본문),
//   GET /ncc/keywords·/ncc/ads ?ids=쉼표목록. 끄기 무시(ignorePause)는 모든 종류에서 PUT 응답을 '꺼짐'으로 거짓 보고한다(재조회만 사실).
// - 입찰 추정(B4): POST /estimate/average-position-bid/keyword — positionBids(키워드 → { PC|MOBILE: {순위: 입찰가} })에 있는 항목만 돌려준다
//   (공식 java-sample 응답 { device, estimate: [{ keyword, position, bid }] }). 없는 순위는 응답에서 빠진다.
// - 판매 금지(실운영 2026-11-12): sellProhibited(키워드 집합). GET /ncc/managedKeyword?keywords=a,b → [{ keyword, managedKeyword: { isSellProhibit } }].
//   POST /ncc/keywords로 판매 금지 키워드를 보내면 등록하지 않고 성공 코드로 답한다 — prohibitedCreate 'created'=201 본문 없음(명세 201 "Created"),
//   'empty'=200 빈 배열. 실운영은 둘 중 하나(본문은 원장에 남기지 않아 미확정).
// - 확장소재(3.6단계): GET·POST /ncc/ad-extensions(extensions). 광고 사이트 요청(api 호스트가 아님)은 site 표로 답한다(인증 없음, calls에 site 필드).
const { createHmac } = require('node:crypto');

const json = (status, body) => new Response(body === undefined ? '' : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const sign = (ts, method, path, secret) => createHmac('sha256', secret).update(`${ts}.${method}.${path}`).digest('base64');

function fakeNaver() {
  const state = {
    keys: new Map(), // customerId → { apiKey, secretKey }
    campaigns: [], sharedBudgets: [], channels: [],
    calls: [], hooks: {}, seq: 0,
    ignorePause: new Set(), // 이 id는 끄기 PUT(userLock=true)이 200이어도 실제로 꺼지지 않는다(재조회 검증용). 켜기는 반영
    ignorePauseKinds: new Set(), // 'campaigns'|'adgroups'|'keywords'|'ads' — 그 종류 전부 끄기 PUT 무시
    pageCap: undefined, ignoreCursor: false,
    keywordRows: [], // GET /keywordstool 응답 행(RelKwdStat). 힌트와 무관하게 전부 돌려준다
    adgroups: [], keywords: [], ads: [], spend: new Map(), createOverrides: {}, ignoreAdLock: false,
    dailyStats: new Map(), bizmoney: { bizmoney: 10000000, budgetLock: false, refundLock: false },
    positionBids: new Map(),
    sellProhibited: new Set(), prohibitedCreate: 'created',
    extensions: [], // 확장소재(3.6단계). 생성 때 userLock을 무시하고 false로 저장(실측 2026-11-26)
    site: new Map(), // 광고 사이트(api 호스트가 아닌 요청): 'https://호스트/경로' → { status, body?, location? }. 없으면 404
  };
  const nextId = (prefix) => `${prefix}-a001-01-${String(++state.seq).padStart(9, '0')}`;
  const page = (list, query, idField) => {
    let start = 0;
    if (query.baseSearchId && !state.ignoreCursor) {
      const i = list.findIndex((x) => x[idField] === query.baseSearchId);
      start = i < 0 ? list.length : i + 1;
    }
    return list.slice(start, start + Math.min(Number(query.recordSize) || list.length, state.pageCap ?? Infinity));
  };
  const ENTITY = {
    campaigns: { list: () => state.campaigns, id: 'nccCampaignId' },
    adgroups: { list: () => state.adgroups, id: 'nccAdgroupId' },
    keywords: { list: () => state.keywords, id: 'nccKeywordId' },
    ads: { list: () => state.ads, id: 'nccAdId' },
  };
  const budgetOf = (id) => state.sharedBudgets.find((b) => b.sharedBudgetId === id);
  // 명세 페이지: recordSize개, baseSearchId(+selector=NEXT)면 그 id 다음부터. pageCap = 서버 자체 상한(요청 크기 무시하고 자름),
  // ignoreCursor = baseSearchId를 무시하고 늘 첫 페이지(커서 미지원 서버 시뮬레이션)
  const campaignPage = (query) => {
    let start = 0;
    if (query.baseSearchId && !state.ignoreCursor) {
      const i = state.campaigns.findIndex((c) => c.nccCampaignId === query.baseSearchId);
      start = i < 0 ? state.campaigns.length : i + 1;
    }
    const size = Math.min(Number(query.recordSize) || state.campaigns.length, state.pageCap ?? Infinity);
    return state.campaigns.slice(start, start + size);
  };
  const handle = (call) => {
    const { method, path, query, body } = call;
    let m;
    // 캠페인에 _customer가 있으면 그 고객(X-Customer)에게만 보인다(여러 계정 감시 테스트용). 없으면 모두에게 보인다.
    const visible = (c) => !c._customer || c._customer === call.headers['X-Customer'];
    if (method === 'GET' && path === '/ncc/campaigns') return json(200, campaignPage(query).filter(visible).map((c) => ({ ...c })));
    if (method === 'PUT' && (m = path.match(/^\/ncc\/campaigns\/([^/]+)$/))) {
      const c = state.campaigns.find((x) => x.nccCampaignId === m[1]);
      if (!c) return json(404, { code: 1002, title: 'not found' });
      const ignored = body.userLock === true && (state.ignorePause.has(c.nccCampaignId) || state.ignorePauseKinds.has('campaigns'));
      if (query.fields === 'userLock' && !ignored) c.userLock = body.userLock;
      if (query.fields === 'sharedBudget') { // 붙이기(#962): 본문의 공유예산이 있어야 한다. 금액·이름은 공유예산 쪽 값으로 저장
        const b = budgetOf(body.sharedBudgetId);
        if (!b || body.nccCampaignId !== c.nccCampaignId || body.customerId === undefined) return json(400, { code: 1002, title: 'Invalid request' });
        Object.assign(c, { sharedBudgetId: b.sharedBudgetId, sharedDailyBudget: b.dailyBudget, sharedBudgetName: b.name });
        b.numberInUse += 1;
      }
      return json(200, { ...c, ...(ignored ? { userLock: true } : {}) }); // 무시한 끄기도 '꺼짐'으로 거짓 보고
    }
    if (method === 'GET' && path === '/ncc/shared-budgets') return json(200, state.sharedBudgets.map((b) => ({ ...b })));
    if (method === 'GET' && (m = path.match(/^\/ncc\/shared-budgets\/([^/]+)$/))) {
      const b = state.sharedBudgets.find((x) => x.sharedBudgetId === m[1]);
      return b ? json(200, { ...b }) : json(404, { code: 1002, title: 'not found' });
    }
    if (method === 'POST' && path === '/ncc/shared-budgets') {
      // 실운영(2026-11-11): 캠페인 없이·deliveryMethod 없이 만들면 400/1002(#834·#962). 목록 캠페인에 customerId가 빠지면 3507(#834)
      const list = Array.isArray(body.campaignList) ? body.campaignList : [];
      if (list.length === 0 || !body.deliveryMethod) return json(400, { code: 1002, title: 'Invalid request' });
      if (list.some((x) => x.customerId === undefined)) return json(400, { code: 3507, title: 'customerId required' });
      const owned = list.map((x) => state.campaigns.find((c) => c.nccCampaignId === x.nccCampaignId));
      if (owned.some((c) => !c)) return json(400, { code: 1002, title: 'Invalid request' });
      const { campaignList, ...rest } = body; void campaignList;
      const b = { ...rest, sharedBudgetId: `sbg-a001-00-${String(++state.seq).padStart(6, '0')}`, status: 'ELIGIBLE', numberInUse: owned.length };
      state.sharedBudgets.push(b);
      for (const c of owned) Object.assign(c, { sharedBudgetId: b.sharedBudgetId, sharedDailyBudget: b.dailyBudget, sharedBudgetName: b.name });
      return json(200, { ...b });
    }
    if (method === 'GET' && path === '/ncc/channels') return json(200, state.channels.filter((c) => !query.channelTp || c.channelTp === query.channelTp).map((c) => ({ ...c })));
    if (method === 'GET' && (m = path.match(/^\/ncc\/channels\/([^/]+)$/))) {
      const c = state.channels.find((x) => x.nccBusinessChannelId === m[1]);
      return c ? json(200, { ...c }) : json(404, { code: 1002, title: 'not found' });
    }
    if (method === 'POST' && path === '/ncc/campaigns') {
      const c = { ...body, nccCampaignId: nextId('cmp'), status: 'PAUSED', sharedBudgetId: body.sharedBudgetId ?? null, sharedDailyBudget: budgetOf(body.sharedBudgetId)?.dailyBudget ?? null, ...state.createOverrides.campaign };
      state.campaigns.push(c);
      return json(200, { ...c });
    }
    if (method === 'POST' && path === '/ncc/adgroups') {
      // 실운영 2026-11-12: 31자 그룹 이름 → 400 code 3711(광고그룹 이름 길이). 28자 캠페인 이름은 통과
      if ([...String(body.name ?? '')].length > 30) return json(400, { code: 3711, title: 'Invalid ad group name length' });
      const g = { ...body, nccAdgroupId: nextId('grp'), status: 'PAUSED', ...state.createOverrides.adgroup };
      state.adgroups.push(g);
      return json(200, { ...g });
    }
    if (method === 'GET' && path === '/ncc/managedKeyword') {
      const list = String(query.keywords ?? '').split(',').filter(Boolean);
      return json(200, list.map((keyword) => ({ keyword, managedKeyword: { keyword, isAdult: false, isRestricted: false, isSeason: false, isSellProhibit: state.sellProhibited.has(keyword), isLowSearchVolume: false } })));
    }
    if (method === 'POST' && path === '/ncc/keywords' && body.some((k) => state.sellProhibited.has(k.keyword))) {
      return state.prohibitedCreate === 'empty' ? json(200, []) : new Response('', { status: 201 });
    }
    if (method === 'POST' && path === '/ncc/keywords') {
      const made = body.map((k) => ({ ...k, nccKeywordId: nextId('nkw'), nccAdgroupId: query.nccAdgroupId, inspectStatus: 'UNDER_REVIEW', status: 'PAUSED', ...state.createOverrides.keyword }));
      state.keywords.push(...made);
      return json(200, made.map((k) => ({ ...k })));
    }
    if (method === 'POST' && path === '/ncc/ads') {
      const a = { ...body, nccAdId: nextId('nad'), inspectStatus: 'UNDER_REVIEW', status: 'PAUSED', ...(state.ignoreAdLock ? { userLock: false } : {}), ...state.createOverrides.ad };
      state.ads.push(a);
      return json(200, JSON.parse(JSON.stringify(a)));
    }
    if (method === 'GET' && path === '/ncc/adgroups') return json(200, page(state.adgroups.filter((g) => g.nccCampaignId === query.nccCampaignId), query, 'nccAdgroupId').map((g) => ({ ...g })));
    const byIds = (list, idField) => { const ids = String(query.ids).split(','); return json(200, list.filter((x) => ids.includes(x[idField])).map((x) => JSON.parse(JSON.stringify(x)))); };
    if (method === 'GET' && path === '/ncc/keywords' && query.ids !== undefined) return byIds(state.keywords, 'nccKeywordId');
    if (method === 'GET' && path === '/ncc/ads' && query.ids !== undefined) return byIds(state.ads, 'nccAdId');
    if (method === 'GET' && path === '/billing/bizmoney') return json(200, state.bizmoney);
    if (method === 'GET' && path === '/ncc/keywords') return json(200, page(state.keywords.filter((k) => k.nccAdgroupId === query.nccAdgroupId), query, 'nccKeywordId').map((k) => ({ ...k })));
    if (method === 'GET' && path === '/ncc/ads') return json(200, state.ads.filter((a) => a.nccAdgroupId === query.nccAdgroupId).map((a) => JSON.parse(JSON.stringify(a))));
    if ((m = path.match(/^\/ncc\/(campaigns|adgroups|keywords|ads)\/([^/]+)$/)) && (method === 'GET' || method === 'PUT')) {
      const e = ENTITY[m[1]];
      const row = e.list().find((x) => x[e.id] === m[2]);
      if (!row) return json(404, { code: 1002, title: 'not found' });
      const ignored = method === 'PUT' && body?.userLock === true && (state.ignorePause.has(row[e.id]) || state.ignorePauseKinds.has(m[1]));
      if (method === 'PUT' && query.fields === 'userLock' && !ignored) row.userLock = body.userLock;
      // 무시한 끄기도 응답은 '꺼짐'으로 거짓 보고한다(응답을 믿으면 안 된다 — 재조회만 사실)
      return json(200, { ...JSON.parse(JSON.stringify(row)), ...(ignored ? { userLock: true } : {}) });
    }
    if (method === 'GET' && path === '/stats') {
      const ids = String(query.ids ?? '').split(',').filter(Boolean);
      const day = (() => { try { return JSON.parse(query.timeRange ?? '{}').since ?? null; } catch { return null; } })();
      const rows = state.dailyStats.get(day);
      // 비용 질의(fields = spend.ts SPEND_FIELDS, 12-10부터 노출·클릭·비용)에서는 요청한 캠페인이 활동이 없어도 0원 행으로 온다(빈 응답은 spend.ts가 하나씩 재확인 — 12-11 결정 A).
      // statsOmitIdle=true면 표에 없는 id를 빼고 보낸다(네이버가 활동 없는 행을 빼는 경우 흉내). 성과 수집 질의는 표에 있는 행만.
      const known = new Set(state.campaigns.map((c) => c.nccCampaignId));
      const zeroFill = !state.statsOmitIdle && query.fields === '["impCnt","clkCnt","salesAmt"]';
      if (rows) return json(200, { data: ids.filter((id) => rows.has(id) || (zeroFill && known.has(id))).map((id) => ({ id, ...(rows.get(id) ?? { salesAmt: 0 }) })) });
      return json(200, { data: ids.filter((id) => state.spend.has(id) || (zeroFill && known.has(id))).map((id) => ({ id, salesAmt: state.spend.get(id) ?? 0 })) });
    }
    if (method === 'POST' && path === '/estimate/average-position-bid/keyword') {
      const bidOf = (i) => state.positionBids.get(i.key)?.[body.device]?.[i.position];
      return json(200, { device: body.device, estimate: body.items.filter((i) => bidOf(i) !== undefined).map((i) => ({ keyword: i.key, position: i.position, bid: bidOf(i) })) });
    }
    if (method === 'GET' && path === '/ncc/ad-extensions') return json(200, state.extensions.filter((e) => e.ownerId === query.ownerId).map((e) => JSON.parse(JSON.stringify(e))));
    if (method === 'GET' && (m = path.match(/^\/ncc\/ad-extensions\/([^/]+)$/))) {
      const e = state.extensions.find((x) => x.nccAdExtensionId === m[1]);
      return e && !e.delFlag ? json(200, JSON.parse(JSON.stringify(e))) : json(404, { code: 4001, title: 'The information of an ad extension you requested does not exist.' }); // 실측 2026-11-26
    }
    if (method === 'POST' && path === '/ncc/ad-extensions/create') {
      // 이미지 확장소재(공식 #1556, 12-11 실측): imagePath = data:image/png;filename:<이름>;base64,<데이터>. filename 없음 4515, 640×640 아님 4514.
      const items = body.type === 'IMAGE_SUB_LINKS' ? (Array.isArray(body.adExtension) ? body.adExtension : []) : [body.adExtension ?? {}];
      if (body.type === 'IMAGE_SUB_LINKS' && items.length !== 3) return json(400, { code: 1010, title: 'Received value is not suitable for JSON format.' });
      for (const it of items) {
        const m = /^data:image\/(png|jpe?g);filename:([^;,]+);base64,([A-Za-z0-9+/=]+)$/.exec(String(it.imagePath ?? ''));
        if (!m) return json(400, { code: 4515, title: 'Invalid image header.' });
        const buf = Buffer.from(m[3], 'base64');
        const w = buf.length >= 24 ? buf.readUInt32BE(16) : 0, h = buf.length >= 24 ? buf.readUInt32BE(20) : 0;
        if (w !== 640 || h !== 640) return json(400, { code: 4514, title: 'Invalid image size width or height.', detail: `source file(width x height): ${w}x${h}` });
      }
      const id = nextId('ext');
      const stored = items.map((it, i) => ({ ...it, imagePath: `/fake/${id}-${i}.png` }));
      const adExtension = body.type === 'IMAGE_SUB_LINKS' ? stored : { ...stored[0], imageWidth: 640, imageHeight: 640 };
      const e = { ...body, adExtension, nccAdExtensionId: id, userLock: false, inspectStatus: 'UNDER_REVIEW', status: 'PAUSED', delFlag: false };
      state.extensions.push(e);
      return json(200, JSON.parse(JSON.stringify(e)));
    }
    if (method === 'POST' && path === '/ncc/ad-extensions') {
      if (String(body.adExtension?.imagePath ?? '').startsWith('data:')) return json(400, { code: 4015, title: 'Invalid the image path of ad extension field.' }); // 12-11 실측
      // 실측 2026-11-26: 홍보문구 15자 이상·'·' → 400/1010(maxLength·pattern). 추가제목 15자 초과·서브링크 개수도 같은 코드로 본다(가정)
      const x = body.adExtension ?? {};
      const bad = (body.type === 'HEADLINE' && [...String(x.headline ?? '')].length > 15)
        || (body.type === 'DESCRIPTION' && ([...String(x.description ?? '')].length > 14 || String(x.description ?? '').includes('·')))
        || (body.type === 'SUB_LINKS' && (!Array.isArray(x) || x.length < 3 || x.length > 4));
      if (bad) return json(400, { code: 1010, title: 'Received value is not suitable for JSON format.' });
      const e = { ...body, nccAdExtensionId: nextId('ext'), userLock: false, inspectStatus: 'UNDER_REVIEW', status: 'PAUSED', delFlag: false };
      state.extensions.push(e);
      return json(200, JSON.parse(JSON.stringify(e)));
    }
    if (method === 'GET' && path === '/keywordstool') return json(200, { keywordList: state.keywordRows.map((r) => ({ ...r })) });
    return json(404, { code: 1002, title: 'no route' });
  };
  const site = (u, init) => {
    state.calls.push({ method: init?.method ?? 'GET', path: u.pathname, site: u.hostname, query: Object.fromEntries(u.searchParams) });
    const page = state.site.get(`${u.protocol}//${u.host}${u.pathname}`);
    if (!page) return new Response('not found', { status: 404 });
    return new Response(page.body ?? '', { status: page.status ?? 200, headers: page.location ? { location: page.location } : { 'content-type': 'text/html' } });
  };
  const fn = async (url, init) => {
    const u = new URL(url);
    if (u.hostname !== 'api.searchad.naver.com') return site(u, init);
    const h = init.headers;
    const call = { method: init.method, path: u.pathname, query: Object.fromEntries(u.searchParams), body: init.body ? JSON.parse(init.body) : undefined, headers: { ...h } };
    state.calls.push(call);
    if (state.hooks.before) { const r = await state.hooks.before(call); if (r) return r; }
    const cred = state.keys.get(h['X-Customer']);
    if (!cred || cred.apiKey !== h['X-API-KEY'] || sign(h['X-Timestamp'], init.method, u.pathname, cred.secretKey) !== h['X-Signature'])
      return json(401, { code: 1001, title: 'Unauthorized' });
    const res = handle(call);
    return state.hooks.after ? (await state.hooks.after(call, res)) ?? res : res;
  };
  const count = (method, re) => state.calls.filter((c) => c.method === method && re.test(c.path)).length;
  return { fn, state, count, json };
}

module.exports = { fakeNaver, json };
