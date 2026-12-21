'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { pageTitle } from './nav';

function getNow() {
  const d = new Date();
  return `${d.getFullYear()}년 ${d.getMonth() + 1}월`;
}

export function Topbar() {
  const pathname = usePathname();
  // 제목은 사이드바 메뉴와 같은 표(nav.ts)에서 — 따로 두면 새 화면 추가 때 어긋난다.
  const title = pageTitle(pathname);

  return (
    <div className="topbar">
      <div className="topbar-title">{title}</div>
      <div className="topbar-date">{getNow()}</div>
      <div className="topbar-right">
        <button className="btn btn-ghost notif-wrap" style={{ padding: '7px 9px' }}>
          <svg className="icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
            <path d="M18 8A6 6 0 006 8c0 7-3 9-3 9h18s-3-2-3-9"/>
            <path d="M13.73 21a2 2 0 01-3.46 0"/>
          </svg>
          <span className="notif-dot"></span>
        </button>
        <Link href="/content/create" className="btn btn-primary">
          <svg className="icon" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
            <line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>
          </svg>
          새 콘텐츠 생성
        </Link>
      </div>
    </div>
  );
}
