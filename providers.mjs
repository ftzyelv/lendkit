import {OtariConnect} from './runtime/otari-connect.js'
import {isPlaceholderModel,normalizeModelName} from './runtime/model.js'

export const providers = {
  otari: {label:'Otari', base: OtariConnect.ROUTER, model:'alibaba/qwen3.8-flash'},
  openai: {label:'OpenAI', base:'https://api.openai.com/v1', model:'gpt-5.5'},
  anthropic: {label:'Anthropic', base:'https://api.anthropic.com/v1', model:'claude-sonnet-4-6'},
  custom: {label:'OpenAI-compatible', base:'', model:''}
}

// Only take the destination from the visitor's controls. A link, conversation or
// downloaded network must never select a provider for a visitor's credentials.
export function directRoute(provider, key, model, base, siteOrigin) {
  if (!Object.hasOwn(providers,provider)) throw Error('Choose a provider.')
  if (!key || key==='demo' || /\s/.test(key)) throw Error('Enter the key for your chosen provider.')
  const modelOverride = normalizeModelName(model)
  if (isPlaceholderModel(modelOverride) || /\s/.test(modelOverride)) throw Error('Enter a model ID that supports tools.')
  const preset=providers[provider]
  let url
  try {
    url=new URL(provider==='otari' ? OtariConnect.routerFor(key) : preset.base || base.trim())
  } catch { throw Error('Enter a full HTTPS base URL, including the API version.') }
  if (url.protocol!=='https:' || url.username || url.password || url.href.includes('?') || url.href.includes('#') ||
      url.origin===siteOrigin || /\/chat\/completions\/*$/i.test(url.pathname))
    throw Error('Use an external HTTPS base URL without credentials, query, fragment or /chat/completions.')
  const host=url.hostname
  const otari=key.startsWith(OtariConnect.KEY_PREFIX)
  const anthropic=key.startsWith('sk-ant-')
  if ((provider==='otari' && !otari) ||
      (provider==='openai' && !key.startsWith('sk-')) ||
      (provider==='anthropic' && !anthropic) ||
      (otari && url.origin!==new URL(OtariConnect.routerFor(key)).origin) ||
      (anthropic && url.origin!=='https://api.anthropic.com') ||
      (key.startsWith('sk-') && (host==='api.otari.ai' || host==='eu.api.otari.ai')) ||
      (key.startsWith('sk-') && !anthropic && host==='api.anthropic.com') ||
      (key.startsWith('sk-proj-') && url.origin!=='https://api.openai.com'))
    throw Error('This key looks like it belongs to a different provider. Check the destination.')
  return {routerOverride:url.href.replace(/\/+$/,''),modelOverride,label:provider==='custom'?url.host:preset.label}
}

export function verifyDestination(engine, route) {
  if (engine.top.llm.baseUrl!==route.routerOverride || engine.userRouter?.baseUrl!==route.routerOverride ||
      engine.top.llm.mock || engine.top.llm.publisherFunded)
    throw Error('Destination changed. Reconnect to your provider.')
}
