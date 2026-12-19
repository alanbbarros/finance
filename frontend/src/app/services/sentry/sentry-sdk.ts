// Só o que o app usa do SDK. O import() dinâmico do pacote inteiro levaria
// tudo para o chunk (Session Replay, feedback, tracing): ~4x maior.
export { captureException, init } from '@sentry/browser';
