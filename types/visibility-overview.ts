import type { CitationItem, EngineId, Market, SnapshotStatus, TrendPoint } from "@/types/visibility";
export type QuestionGroup = "brand" | "service" | "problem";
export interface SampleCounts { attempts: number; mentioned: number; mentionValid: number; cited: number; citationValid: number; brandExcluded: number; unresolved: number; noResult: number; failed: number; pending: number }
export type MentionState = "zero" | "mentioned" | "excluded" | "unmeasured";
export interface EngineTotals extends SampleCounts { engine: EngineId; configured: boolean }
export type QuestionCell = EngineTotals;
export interface QuestionRow { id: string; query: string; group: QuestionGroup; current: boolean; mentionState: MentionState; totals: SampleCounts; cells: QuestionCell[] }
export interface GroupSummary extends SampleCounts { group: QuestionGroup; questionCount: number; mentionMeasuredQuestions: number; citationMeasuredQuestions: number; mentionState: MentionState; mentionRate: number | null; citationRate: number | null }
export type VerdictCode = "no_samples" | "problem_zero" | "all_zero" | "mixed";
export type VerdictNote = "brand_excluded" | "problem_unmeasured";
export interface Verdict { code: VerdictCode; sentence: string; notes: { code: VerdictNote; text: string }[] }
export interface RankedHost { rank: number; host: string; count: number; ownCount: number }
export interface SourceRanking { hosts: RankedHost[]; own: RankedHost[]; hostCount: number; itemCount: number; excludedItems: number }
export type ActionCode = "check_collection" | "improve_low_rate" | "write_blog" | "check_source";
export interface NextAction { code: ActionCode; sentence: string; question: { id: string; query: string } | null; host: string | null }
export interface CompetitorRow { label: string; mentionedCount: number; validSamples: number; questionCount: number; mentionRate: number | null; cited: boolean }
export interface VisibilityOverview {
  filters: { market: Market; queryId: string | null; domainId: string | null; engine: EngineId | null; from: string; to: string; inflowDays: 7 | 30 | 90; inflowSamePeriod: boolean };
  lastAttempt: { at: string; status: SnapshotStatus } | null; lastSuccessAt: string | null;
  afterRange: { attempts: number; lastAt: string } | null; verdict: Verdict; groups: GroupSummary[]; engines: EngineTotals[]; questions: QuestionRow[]; questionsTruncated: boolean; sources: SourceRanking; action: NextAction; competitors: CompetitorRow[]; trend: TrendPoint[];
}
export interface CitationRow extends CitationItem { id: string; host: string | null }
export interface CitationPage { items: CitationRow[]; nextCursor: string | null }
export interface EngineCost { engine: EngineId; averageKrw: number; samples: number }
