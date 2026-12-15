import { sessionKinds } from '@pi-simple-web/shared/sessions/types/sessions'

export const sessionKindEntry = 'pi-simple-web:session-kind'

export function readSessionKind(data: unknown) {
  if (data && typeof data === 'object' && 'kind' in data)
    return sessionKinds.find(kind => kind === data.kind)
}
