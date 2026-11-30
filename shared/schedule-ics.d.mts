export interface IcsScheduleEvent {
  id: string
  title: string
  start?: string
  end?: string
  allDay?: boolean
  timeText?: string
  timezone?: string
  kind?: string
  status?: string
  conditions?: string
  courseId?: string
  courseName?: string
  source?: { quote?: string; sourceId?: string; page?: number }
}

export function buildScheduleIcs(
  events: readonly IcsScheduleEvent[],
  options?: { calendarName?: string; now?: Date | string | number }
): string

export function calendarDayDiff(dateString: string, referenceDate?: Date): number | null
