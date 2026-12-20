export default {
  'signed-out': ({ send }) => { send({ method: 'auth/status_update', params: { state: 'unauthenticated' } }) }
}
