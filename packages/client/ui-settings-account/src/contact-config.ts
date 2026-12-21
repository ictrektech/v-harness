/** Public contact options shared by Host and Client. */
import z from '@deepseek-ai/schemastery'

/** Contact-form and sign-in settings exposed to Host and Client. */
export interface ContactConfig {
  /** HTTPS questionnaire URL; override for a test form. */
  contactFormUrl: string
  /** Questionnaire source option; empty until Harness is supported by the form. */
  contactSource: string
  /** Ceiling for the acknowledgement retry backoff. */
  /** Hide the DeepSeek sign-in entry; deployments that authenticate elsewhere set it. */
  hideSignIn: boolean
  /** Register the gateway-only VOS settings sections that read `/__vh` routes. */
  vosGatewaySections: boolean
}
/** Validate public questionnaire options. */
export const ContactConfigFields = {
  contactFormUrl: z.string().pattern(/^https:\/\/[^/\s]+\//).default('https://trtgsjkv6r.feishu.cn/share/base/form/shrcnlCoGElW7MQznGy9r3YYXcg?hide_uid=1&hide_device_info=1&hide_harness_version=1'),
  contactSource: z.string().default(''),
  hideSignIn: z.boolean().default(false),
  vosGatewaySections: z.boolean().default(true),
}
/** Validate public questionnaire options. */
export const ContactConfig: z<Partial<ContactConfig>, ContactConfig> = z.object(ContactConfigFields)
/** Bootstrap key containing no account credentials. */
export const CONTACT_CONFIG_GLOBAL = '__DSH_CONTACT_CONFIG__'
