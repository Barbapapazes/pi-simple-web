import { metricRanges } from '@pi-simple-web/shared/sessions/types/sessions'
import { readSessionMetrics } from '../../services/sessions'

export default defineEventHandler(async (event) => {
  const { piSessionDir } = useRuntimeConfig(event)
  const { days = '0' } = getQuery(event)
  const range = metricRanges.find(value => String(value) === days)
  if (range === undefined)
    throw createError({ statusCode: 400, statusMessage: 'Invalid metrics range' })
  return readSessionMetrics(piSessionDir || undefined, range)
})
