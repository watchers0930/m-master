import type { Ga4Totals, SignupSteps } from '@/types/marketing-performance';
export function signupSteps(data: Ga4Totals): SignupSteps {
  if (!data.current_complete) return { state: 'held' };
  const { sessions, form_start, sign_up } = data.current;
  if (form_start > sessions || sign_up > sessions) return { state: 'not_sequential' };
  const first = sessions - form_start, second = form_start - sign_up;
  if (first <= 0 && second <= 0) return { state: 'not_sequential' };
  return first >= second ? { state: 'ok', check_step: 'sessions_to_form_start', drop: first }
    : { state: 'ok', check_step: 'form_start_to_sign_up', drop: second };
}
