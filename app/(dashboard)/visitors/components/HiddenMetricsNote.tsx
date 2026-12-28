// 값이 수집되지 않아 화면에서 뺀 항목과 확인할 것. 0으로 보여주지 않고 이유를 적는다.
import { SectionCard } from '../../analytics/components/SectionCard';
import { Note } from './VisitTable';

const HIDDEN = [
  { name: '사이트 내 검색어', guide: 'GA4 사이트 검색 이벤트와 검색어 매개변수가 수집되는지 확인하세요' },
  { name: '이탈 페이지', guide: 'GA4가 자동으로 제공하지 않습니다. 별도 수집 설계가 필요합니다' },
  { name: '연령·성별', guide: 'GA4 인구통계 수집 설정과 동의, 최소 데이터 조건을 확인하세요' },
];

export function HiddenMetricsNote() {
  return (
    <SectionCard title="표시하지 않는 항목">
      <dl style={{ fontSize: 12, lineHeight: 1.6, display: 'flex', flexDirection: 'column', gap: 6 }}>
        {HIDDEN.map(({ name, guide }) => (
          <div key={name}>
            <dt style={{ fontWeight: 600, color: 'var(--text)' }}>{name}</dt>
            <dd style={{ color: 'var(--sub)' }}>{guide}</dd>
          </div>
        ))}
      </dl>
      <Note>설정해도 값이 바로 나오지 않을 수 있습니다.</Note>
    </SectionCard>
  );
}
