// app/(dashboard)/consulting/hooks/use-print-report.ts
// 브라우저 인쇄. 접힌 근거(<details>)를 인쇄 동안만 펼치고, 끝나면 여기서 연 것만 닫는다.
// 버튼뿐 아니라 브라우저 메뉴·단축키로 인쇄해도 동작하도록 window 이벤트에 건다.
'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';

export function usePrintReport() {
  const areaRef = useRef<HTMLDivElement>(null);
  const [printedAt, setPrintedAt] = useState<string | null>(null);

  useEffect(() => {
    let opened: HTMLDetailsElement[] = [];
    const before = () => {
      // 이벤트가 끝나면 바로 인쇄본이 만들어지므로 시각을 동기로 반영한다.
      flushSync(() => setPrintedAt(new Date().toISOString()));
      const closed = areaRef.current?.querySelectorAll<HTMLDetailsElement>('details:not([open])') ?? [];
      for (const el of closed) {
        el.open = true;
        opened.push(el);
      }
    };
    const after = () => {
      for (const el of opened) el.open = false;
      opened = [];
    };
    window.addEventListener('beforeprint', before);
    window.addEventListener('afterprint', after);
    return () => {
      window.removeEventListener('beforeprint', before);
      window.removeEventListener('afterprint', after);
      after();
    };
  }, []);

  const print = useCallback(() => window.print(), []);
  return { areaRef, printedAt, print };
}
