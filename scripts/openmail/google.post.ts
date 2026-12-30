import { createError, defineEventHandler, getRequestHeader, readBody } from 'nuxt/server'

// Only the worker can exchange a completed OAuth attempt for a mailbox session.
export default defineEventHandler(async (event) => {
  if (getRequestHeader(event, 'x-vivi-login') !== Reflect.get(globalThis, Symbol.for('vivi.login')) || !getRequestHeader(event, 'x-vivi-login')) {
    throw createError({ status: 403 })
  }
  const { email, oauth } = await readBody(event)
  assertAllowedDomain(email)
  const account: AccountSettings = {
    email, username: email, password: '', oauth,
    ...(oauth.provider === 'microsoft' ? { incoming: MICROSOFT_IMAP, outgoing: MICROSOFT_SMTP } : {
    incoming: { protocol: 'imap', host: 'imap.gmail.com', port: 993, security: 'tls' },
    outgoing: { host: 'smtp.gmail.com', port: 465, security: 'tls' },
    caldav: 'https://apidata.googleusercontent.com/caldav/v2/' + encodeURIComponent(email) + '/user',
    carddav: 'https://www.googleapis.com/.well-known/carddav'
    })
  }
  const others = (await sessionAccounts(event)).filter(a => a.email !== email)
  if (others.length >= MAX_MAILBOXES) throw createError({ status: 409 })
  await verifyAccount(account)
  return saveSessionAccounts(event, [account, ...others])
})
