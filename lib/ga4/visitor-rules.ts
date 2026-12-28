import type { protos } from '@google-analytics/data';
import { normalizeGa4Host } from './host';
type Filter = protos.google.analytics.data.v1beta.IFilterExpression;
export const INTERNAL_PREFIXES = ['/admin', '/admin-login', '/agent'];
export const RETURN_SOURCES = ['accounts.google.com', 'nid.naver.com'] as const;
export const and = (...filters: (Filter | undefined)[]): Filter | undefined => { const expressions = filters.filter((x): x is Filter => !!x); return expressions.length ? { andGroup: { expressions } } : undefined; };
const or = (...expressions: Filter[]): Filter => ({ orGroup: { expressions } });
const match = (fieldName: string, value: string, matchType: 'EXACT' | 'BEGINS_WITH' | 'PARTIAL_REGEXP' = 'EXACT'): Filter => ({ filter: { fieldName, stringFilter: { value, matchType } } });
// 경로 경계 포함: '/agent' 자체와 '/agent/…'만 — '/agents'·'/administer' 같은 정상 경로는 빼지 않는다(코덱스 HIGH)
export const internal = (field: string): Filter => or(...INTERNAL_PREFIXES.flatMap(p => [match(field, p), match(field, `${p}/`, 'BEGINS_WITH')]));
export const isInternalPath = (path: string) => INTERNAL_PREFIXES.some(p => path === p || path.startsWith(`${p}/`));
export const exclude = (field: string): Filter => ({ notExpression: internal(field) });
export const pageView = match('eventName', 'page_view');
export const hasSignup = (host: string) => normalizeGa4Host(host) === 'vestra.ai.kr';
const modal = (values: string) => and(match('pagePath', '/home'), match('pagePathPlusQueryString', `[?&]auth=(${values})([&?#]|$)`, 'PARTIAL_REGEXP'))!;
export const signup = or(match('pagePath', '/signup'), match('pagePath', '/signup/', 'BEGINS_WITH'), modal('signup|not_registered|withdrawn'));
export const reach = or(match('pagePath', '/login'), modal('login'), signup);
export const returnFilter = and({ filter: { fieldName: 'sessionSource', inListFilter: { values: [...RETURN_SOURCES], caseSensitive: false } } }, match('sessionMedium', 'referral'))!;
export function isReturn(source: string, medium: string) { return medium.trim().toLowerCase() === 'referral' && RETURN_SOURCES.some(s => s === source.trim().toLowerCase()); }
