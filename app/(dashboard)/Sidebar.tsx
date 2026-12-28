'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { signOut, useSession } from 'next-auth/react';
import { listContents } from '@/lib/api/content';
import { listSlots } from '@/lib/api/schedule';
import { NAV, type NavHref } from './nav';

function Badge({ count }: { count: number }) {
  if (count === 0) return null;
  return <span className="sb-badge">{count > 99 ? '99+' : count}</span>;
}

// 메뉴 글자는 nav.ts 한 곳에서 — 상단바 제목(Topbar)과 같은 표를 쓴다. href가 표에 없으면 타입 오류.
function NavItem({ href, active, icon, badge }: { href: NavHref; active: boolean; icon: ReactNode; badge?: ReactNode }) {
  return (
    <Link href={href} prefetch={false} className={`sb-item${active ? ' active' : ''}`}>
      {icon}
      {NAV[href].label}
      {badge}
    </Link>
  );
}

const ETC_HREFS: NavHref[] = ['/ab-test', '/editor', '/planner', '/ads/accounts', '/billing'];

export function Sidebar() {
  const pathname = usePathname();
  const { data: session } = useSession();
  // '광고' 메뉴: 서버 세션 콜백이 정한 플래그(isAdsOwner, lib/auth-session.ts). UX 전용 — API가 허용목록을 강제한다.
  const adsEnabled = session?.user?.adsEnabled === true;
  const active = (href: string) => href === '/home' ? pathname === '/home' : pathname.startsWith(href);

  // '기타' 묶음: 잘 안 쓰는 메뉴(2026-12-21 운영 데이터 0건·중복 진입). 기본 닫힘, 지금 화면이 이 안에 있으면 열어서 위치가 보이게 한다.
  const etcActive = ETC_HREFS.some(active);
  const [etcOpen, setEtcOpen] = useState(false);
  useEffect(() => { if (etcActive) setEtcOpen(true); }, [etcActive]);

  const [draftCount, setDraftCount] = useState(0);
  const [todayCount, setTodayCount] = useState(0);

  useEffect(() => {
    const today = new Date().toISOString().slice(0, 10);

    // 개수만 필요 — 1건만 받고 서버 total 을 쓴다(목록 상한 50건에 묶이지 않음)
    listContents({ status: 'draft', per_page: 1 })
      .then(res => setDraftCount(res.total))
      .catch(() => setDraftCount(0));

    const now = new Date();
    listSlots({ year: now.getFullYear(), month: now.getMonth() + 1 }).then(res => {
      const todayScheduled = (res.data ?? []).filter(
        s => s.status === 'scheduled' && s.scheduled_at.startsWith(today)
      ).length;
      setTodayCount(todayScheduled);
    }).catch(() => setTodayCount(0)); // 조회 실패 시 미처리 거부 방지(배지 0)
  }, []);

  return (
    <aside className="sidebar">
      <div className="sb-logo">
        <div className="sb-logo-mark">
          <div className="sb-logo-box">
            <svg width="18" height="18" viewBox="0 0 90 90" fill="none">
              <path d="M16 66L32 22L45 46L58 22L74 66" stroke="#fff" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round"/>
            </svg>
          </div>
          <span className="sb-brand">MINTEQ</span>
        </div>
        <div className="sb-url">minteq.vercel.app</div>
      </div>

      {/* 메뉴만 스크롤 — 로고와 하단 계정 영역은 고정(화면이 낮아도 아래 메뉴가 잘리지 않게) */}
      <nav className="sb-nav">
      <div className="sb-section">
        <div className="sb-label">메인</div>
        <NavItem
          href="/home"
          active={active('/home')}
          badge={<Badge count={todayCount} />}
          icon={
            <svg className="icon" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
              <rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/>
              <rect x="14" y="14" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/>
            </svg>
          }
        />
        <NavItem
          href="/content/create"
          active={active('/content/create')}
          icon={
            <svg className="icon" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
              <path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"/>
              <path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z"/>
            </svg>
          }
        />
        <NavItem
          href="/content/manage"
          active={active('/content/manage')}
          badge={<Badge count={draftCount} />}
          icon={
            <svg className="icon" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
              <path d="M22 19a2 2 0 01-2 2H4a2 2 0 01-2-2V5a2 2 0 012-2h5l2 3h9a2 2 0 012 2z"/>
            </svg>
          }
        />
      </div>

      <div className="sb-section">
        <div className="sb-label">분석</div>
        {/* 마케팅 성과(종합 판정)를 맨 위에 두고, 이후 프로세스 순서: ①Organic 진단(SEO) → ②GEO 추적(AI가시성) → 종합(컨설팅) → 방문자 */}
        <NavItem
          href="/analytics"
          active={active('/analytics')}
          icon={
            <svg className="icon" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
              <path d="M18 20V10M12 20V4M6 20v-6"/>
            </svg>
          }
        />
        <NavItem
          href="/seo-audit"
          active={active('/seo-audit')}
          icon={
            <svg className="icon" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
              <circle cx="11" cy="11" r="8"/>
              <line x1="21" y1="21" x2="16.65" y2="16.65"/>
            </svg>
          }
        />
        <NavItem
          href="/visibility"
          active={active('/visibility')}
          icon={
            <svg className="icon" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
              <circle cx="12" cy="12" r="3"/>
              <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z"/>
            </svg>
          }
        />
        <NavItem
          href="/consulting"
          active={active('/consulting')}
          icon={
            <svg className="icon" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
              <path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5"/>
            </svg>
          }
        />
        <NavItem
          href="/visitors"
          active={active('/visitors')}
          icon={
            <svg className="icon" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
              <path d="M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2"/>
              <circle cx="9" cy="7" r="4"/>
              <path d="M23 21v-2a4 4 0 00-3-3.87M16 3.13a4 4 0 010 7.75"/>
            </svg>
          }
        />
      </div>

      {adsEnabled && (
        <div className="sb-section">
          <div className="sb-label">광고</div>
          <NavItem
            href="/ads"
            active={pathname === '/ads'}
            icon={
              <svg className="icon" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                <path d="M3 11v2a1 1 0 001 1h2l5 4V6L6 10H4a1 1 0 00-1 1z"/><path d="M15.5 8.5a5 5 0 010 7"/><path d="M18.5 5.5a9 9 0 010 13"/>
              </svg>
            }
          />
          <NavItem
            href="/ads/proposals"
            active={active('/ads/proposals')}
            icon={
              <svg className="icon" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                <path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 01-2 2H5a2 2 0 01-2-2V5a2 2 0 012-2h11"/>
              </svg>
            }
          />
        </div>
      )}

      {/* 운영 섹션: 스케줄러는 자동 크론으로 운영 — 메뉴 숨김 */}

      <div className="sb-section">
        <div className="sb-label">설정</div>
        <NavItem
          href="/rag"
          active={active('/rag')}
          icon={
            <svg className="icon" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
              <ellipse cx="12" cy="5" rx="9" ry="3"/>
              <path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3"/>
              <path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"/>
            </svg>
          }
        />
        <NavItem
          href="/channels"
          active={active('/channels')}
          icon={
            <svg className="icon" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
              <path d="M10 13a5 5 0 007.54.54l3-3a5 5 0 00-7.07-7.07l-1.72 1.71"/>
              <path d="M14 11a5 5 0 00-7.54-.54l-3 3a5 5 0 007.07 7.07l1.71-1.71"/>
            </svg>
          }
        />
        <NavItem
          href="/settings"
          active={active('/settings')}
          icon={
            <svg className="icon" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
              <circle cx="12" cy="12" r="3"/>
              <path d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 010 2.83 2 2 0 01-2.83 0l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 01-4 0v-.09A1.65 1.65 0 009 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 01-2.83-2.83l.06-.06A1.65 1.65 0 004.68 15a1.65 1.65 0 00-1.51-1H3a2 2 0 010-4h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 012.83-2.83l.06.06A1.65 1.65 0 009 4.68a1.65 1.65 0 001-1.51V3a2 2 0 014 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 012.83 2.83l-.06.06A1.65 1.65 0 0019.4 9a1.65 1.65 0 001.51 1H21a2 2 0 010 4h-.09a1.65 1.65 0 00-1.51 1z"/>
            </svg>
          }
        />
      </div>

      <div className="sb-section">
        <button
          type="button"
          className="sb-label sb-more-toggle"
          aria-expanded={etcOpen}
          aria-controls="sb-more-body"
          onClick={() => setEtcOpen(o => !o)}
        >
          기타
          <svg className="sb-more-chevron" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <polyline points="6 9 12 15 18 9"/>
          </svg>
        </button>
        {etcOpen && (
          <div id="sb-more-body">
            <NavItem
              href="/ab-test"
              active={active('/ab-test')}
              icon={
                <svg className="icon" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                  <path d="M9 3h6M9 3v8L5 21h14L15 11V3"/>
                </svg>
              }
            />
            <NavItem
              href="/editor"
              active={active('/editor')}
              icon={
                <svg className="icon" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                  <path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 013 3L7 19l-4 1 1-4 12.5-12.5z"/>
                </svg>
              }
            />
            <NavItem
              href="/planner"
              active={active('/planner')}
              icon={
                <svg className="icon" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                  <rect x="3" y="4" width="18" height="18" rx="2" ry="2"/>
                  <line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/>
                  <line x1="3" y1="10" x2="21" y2="10"/>
                </svg>
              }
            />
            {adsEnabled && (
              <NavItem
                href="/ads/accounts"
                active={active('/ads/accounts')}
                icon={
                  <svg className="icon" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                    <rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0110 0v4"/>
                  </svg>
                }
              />
            )}
            <NavItem
              href="/billing"
              active={active('/billing')}
              icon={
                <svg className="icon" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                  <rect x="1" y="4" width="22" height="16" rx="2" ry="2"/>
                  <line x1="1" y1="10" x2="23" y2="10"/>
                </svg>
              }
            />
          </div>
        )}
      </div>

      </nav>

      <div className="sb-bottom">
        <div className="sb-avatar">{session?.user?.name?.[0] ?? 'M'}</div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="sb-uname">{session?.user?.name ?? 'MINTEQ'}</div>
          <div className="sb-uemail">{session?.user?.email ?? ''}</div>
        </div>
        <button
          onClick={() => signOut({ callbackUrl: '/' })}
          title="로그아웃"
          style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 4, color: '#94a3b8', flexShrink: 0 }}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4"/>
            <polyline points="16 17 21 12 16 7"/>
            <line x1="21" y1="12" x2="9" y2="12"/>
          </svg>
        </button>
      </div>
    </aside>
  );
}
