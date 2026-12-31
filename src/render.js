/**
 * Projection and model-facing rendering for dsh-mcp-extras results.
 *
 * Canonical tool values are bounded JSON objects ready for rendering; binary
 * blobs (resource blobs, image/audio data) are never copied into model context
 * or the subscription cache. Each is represented by its byte/base64 size and
 * MIME type so the model knows it exists without receiving the payload.
 */

/** Cut `text` to at most `limit` characters, keeping a visible truncation marker. */
export function clipText(text, limit) {
  const value = typeof text === 'string' ? text : String(text ?? '')
  if (!Number.isFinite(limit) || limit < 0) return { text: value, truncated: false, originalLength: value.length }
  if (value.length <= limit) return { text: value, truncated: false, originalLength: value.length }
  const marker = `\n[... truncated ${value.length - limit} characters; original length ${value.length} ...]`
  if (limit <= marker.length) return { text: marker, truncated: true, originalLength: value.length }
  let cut = limit - marker.length
  if (cut > 0) {
    const lastCode = value.charCodeAt(cut - 1)
    if (lastCode >= 0xd800 && lastCode <= 0xdbff) {
      cut -= 1
    }
  }
  return {
    text: `${value.slice(0, cut)}${marker}`,
    truncated: true,
    originalLength: value.length,
  }
}

function makeBudget(maxChars) {
  let remaining = Math.max(0, maxChars)
  return {
    take(text) {
      const value = typeof text === 'string' ? text : String(text ?? '')
      if (remaining <= 0) {
        return { text: '[content omitted: maxResultChars reached]', truncated: value.length > 0, originalLength: value.length }
      }
      const clipped = clipText(value, remaining)
      remaining = Math.max(0, remaining - clipped.text.length)
      return clipped
    },
    get exhausted() {
      return remaining <= 0
    },
  }
}

function binaryInfo(base64) {
  const length = typeof base64 === 'string' ? base64.length : 0
  return { base64Length: length, approxBytes: Math.floor((length * 3) / 4) }
}

function projectEmbeddedResource(resource, budget) {
  if (resource === null || typeof resource !== 'object') return { uri: '', empty: true }
  const uri = typeof resource.uri === 'string' ? resource.uri : ''
  const mimeType = typeof resource.mimeType === 'string' ? resource.mimeType : undefined
  if (typeof resource.text === 'string') {
    return { uri, ...(mimeType === undefined ? {} : { mimeType }), kind: 'text', text: budget.take(resource.text).text }
  }
  if (typeof resource.blob === 'string') {
    return { uri, ...(mimeType === undefined ? {} : { mimeType }), kind: 'binary', binary: binaryInfo(resource.blob) }
  }
  return { uri, ...(mimeType === undefined ? {} : { mimeType }), kind: 'empty' }
}

function projectPromptContent(content, budget) {
  if (content === null || typeof content !== 'object') return { type: 'unsupported', contentType: 'unknown' }
  switch (content.type) {
    case 'text':
      return { type: 'text', text: budget.take(typeof content.text === 'string' ? content.text : '').text }
    case 'image':
    case 'audio':
      return {
        type: content.type,
        mimeType: typeof content.mimeType === 'string' ? content.mimeType : undefined,
        dataOmitted: true,
        ...binaryInfo(content.data),
      }
    case 'resource': {
      const resource = projectEmbeddedResource(content.resource, budget)
      return { type: 'resource', resource: resource.kind === 'empty' && resource.uri === '' ? { uri: '' } : resource }
    }
    case 'resource_link':
      return {
        type: 'resource_link',
        uri: typeof content.uri === 'string' ? content.uri : '',
        ...(typeof content.name === 'string' ? { name: content.name } : {}),
        ...(typeof content.title === 'string' ? { title: content.title } : {}),
        ...(typeof content.description === 'string' ? { description: content.description } : {}),
        ...(typeof content.mimeType === 'string' ? { mimeType: content.mimeType } : {}),
      }
    default:
      return { type: 'unsupported', contentType: typeof content.type === 'string' ? content.type : 'unknown' }
  }
}

/**
 * Project a `prompts/get` result into bounded, binary-free canonical content.
 * @param {object} result MCP GetPromptResult
 * @param {number} maxChars text budget
 */
export function projectPromptResult(result, maxChars) {
  const budget = makeBudget(maxChars)
  let truncated = false
  const messages = []
  for (const message of Array.isArray(result?.messages) ? result.messages : []) {
    if (message === null || typeof message !== 'object') continue
    const role = message.role === 'assistant' ? 'assistant' : 'user'
    const before = budget.exhausted
    const content = projectPromptContent(message.content, budget)
    if (budget.exhausted && !before) truncated = true
    messages.push({ role, content })
  }
  return {
    ...(typeof result?.description === 'string' && result.description !== '' ? { description: result.description } : {}),
    messages,
    truncated,
  }
}

/**
 * Project `resources/read` contents into bounded, binary-free canonical content.
 * @param {unknown} rawContents MCP ResourceContents[]
 * @param {number} maxChars text budget
 * @returns {{ contents: object[], truncated: boolean }}
 */
export function projectResourceContents(rawContents, maxChars) {
  const budget = makeBudget(maxChars)
  let truncated = false
  const contents = []
  for (const raw of Array.isArray(rawContents) ? rawContents : []) {
    if (raw === null || typeof raw !== 'object') continue
    const uri = typeof raw.uri === 'string' ? raw.uri : ''
    const mimeType = typeof raw.mimeType === 'string' ? raw.mimeType : undefined
    if (typeof raw.text === 'string') {
      const taken = budget.take(raw.text)
      if (taken.truncated) truncated = true
      contents.push({ uri, ...(mimeType === undefined ? {} : { mimeType }), kind: 'text', text: taken.text })
    } else if (typeof raw.blob === 'string') {
      contents.push({
        uri,
        ...(mimeType === undefined ? {} : { mimeType }),
        kind: 'binary',
        binary: binaryInfo(raw.blob),
      })
    } else {
      contents.push({ uri, ...(mimeType === undefined ? {} : { mimeType }), kind: 'empty' })
    }
  }
  return { contents, truncated }
}

/** Project one prompt list item to the fields exposed to the model. */
export function projectPrompt(item) {
  if (item === null || typeof item !== 'object') return { name: '' }
  const args = Array.isArray(item.arguments)
    ? item.arguments
      .filter(arg => arg !== null && typeof arg === 'object' && typeof arg.name === 'string')
      .map(arg => ({
        name: arg.name,
        ...(typeof arg.description === 'string' ? { description: arg.description } : {}),
        required: arg.required === true,
      }))
    : []
  return {
    name: typeof item.name === 'string' ? item.name : '',
    ...(typeof item.title === 'string' && item.title !== '' ? { title: item.title } : {}),
    ...(typeof item.description === 'string' && item.description !== '' ? { description: item.description } : {}),
    ...(args.length > 0 ? { arguments: args } : {}),
  }
}

/** Project one resource list item to the fields exposed to the model. */
export function projectResource(item) {
  if (item === null || typeof item !== 'object') return { uri: '', name: '' }
  return {
    uri: typeof item.uri === 'string' ? item.uri : '',
    name: typeof item.name === 'string' ? item.name : '',
    ...(typeof item.title === 'string' && item.title !== '' ? { title: item.title } : {}),
    ...(typeof item.description === 'string' && item.description !== '' ? { description: item.description } : {}),
    ...(typeof item.mimeType === 'string' && item.mimeType !== '' ? { mimeType: item.mimeType } : {}),
  }
}

/** Project one resource template item to the fields exposed to the model. */
export function projectResourceTemplate(item) {
  if (item === null || typeof item !== 'object') return { uriTemplate: '', name: '' }
  return {
    uriTemplate: typeof item.uriTemplate === 'string' ? item.uriTemplate : '',
    name: typeof item.name === 'string' ? item.name : '',
    ...(typeof item.title === 'string' && item.title !== '' ? { title: item.title } : {}),
    ...(typeof item.description === 'string' && item.description !== '' ? { description: item.description } : {}),
    ...(typeof item.mimeType === 'string' && item.mimeType !== '' ? { mimeType: item.mimeType } : {}),
  }
}

function formatSubscription(subscription) {
  if (subscription === undefined || subscription === null) return ''
  const parts = [
    `subscribed=${subscription.subscribed === true}`,
    `updates=${subscription.updateCount ?? 0}`,
  ]
  if (subscription.lastNotificationAt !== undefined) parts.push(`lastNotificationAt=${subscription.lastNotificationAt}`)
  if (subscription.lastUpdatedAt !== undefined) parts.push(`lastUpdatedAt=${subscription.lastUpdatedAt}`)
  if (subscription.stale === true) parts.push('stale=true')
  return `Subscription: ${parts.join(', ')}`
}

function renderResourceContents(contents) {
  if (!Array.isArray(contents) || contents.length === 0) return '(no content)'
  const blocks = []
  contents.forEach((content, index) => {
    const header = `--- content ${index + 1}: ${content.uri || '(no uri)'}${content.mimeType ? ` [${content.mimeType}]` : ''} ---`
    let body
    if (content.kind === 'text') body = content.text === '' ? '(empty text)' : content.text
    else if (content.kind === 'binary') {
      body = `[binary content omitted: ${content.binary?.approxBytes ?? 0} bytes, ${content.binary?.base64Length ?? 0} base64 characters]`
    } else body = '(empty content)'
    blocks.push(`${header}\n${body}`)
  })
  return blocks.join('\n')
}

function finalize(text, maxChars) {
  const trimmed = text.replace(/\n{3,}/g, '\n\n').trim()
  return clipText(trimmed, maxChars).text
}

/** Render `mcp_prompt_list` canonical value. */
export function renderPromptList(_args, value, maxChars = 30_000) {
  const server = value?.server ?? ''
  if (value?.supported === false) return `MCP server "${server}" does not advertise prompts.`
  const prompts = Array.isArray(value?.prompts) ? value.prompts : []
  if (prompts.length === 0) return `MCP server "${server}" exposes no prompts.`
  const lines = [`MCP prompts from server "${server}" (${prompts.length}):`]
  for (const prompt of prompts) {
    const title = prompt.title ? ` — ${prompt.title}` : ''
    const rawDescription = prompt.description ?? ''
    const description = rawDescription === ''
      ? ''
      : `: ${rawDescription}${/[.!?]$/.test(rawDescription) ? '' : '.'}`
    const args = Array.isArray(prompt.arguments) && prompt.arguments.length > 0
      ? ` Arguments: ${prompt.arguments.map(arg => `${arg.name}${arg.required ? '*' : ''}${arg.description ? ` (${arg.description})` : ''}`).join(', ')}.`
      : ''
    lines.push(`- ${prompt.name}${title}${description}${args}`)
  }
  if (value?.nextCursor !== undefined) lines.push(`Next cursor: ${value.nextCursor}`)
  return finalize(lines.join('\n'), maxChars)
}

/** Render `mcp_prompt_get` canonical value. */
export function renderPromptGet(args, value, maxChars = 30_000) {
  const server = value?.server ?? ''
  const name = value?.name ?? args?.name ?? ''
  const lines = [`MCP prompt "${name}" from server "${server}"`]
  if (value?.description) lines.push(`Description: ${value.description}`)
  for (const message of Array.isArray(value?.messages) ? value.messages : []) {
    lines.push(`--- ${message.role} ---`)
    const content = message.content
    switch (content?.type) {
      case 'text':
        lines.push(content.text === '' ? '(empty text)' : content.text)
        break
      case 'image':
      case 'audio':
        lines.push(`[${content.type} content omitted: ${content.mimeType ?? 'unknown mime type'}, ${content.base64Length ?? 0} base64 characters]`)
        break
      case 'resource': {
        const resource = content.resource ?? {}
        const mime = resource.mimeType ? ` (${resource.mimeType})` : ''
        if (resource.kind === 'text') lines.push(`[embedded resource ${resource.uri}${mime}]\n${resource.text}`)
        else if (resource.kind === 'binary') lines.push(`[embedded binary resource ${resource.uri}${mime}: ${resource.binary?.approxBytes ?? 0} bytes]`)
        else lines.push(`[embedded resource ${resource.uri || '(no uri)'}${mime}: no content]`)
        break
      }
      case 'resource_link':
        lines.push(`[resource link: ${content.name ?? ''}${content.name ? ' ' : ''}<${content.uri ?? ''}>${content.mimeType ? ` (${content.mimeType})` : ''}]`)
        break
      default:
        lines.push(`[unsupported prompt content type: ${content?.contentType ?? 'unknown'}]`)
    }
  }
  if (value?.truncated === true) lines.push('[prompt text truncated to maxResultChars]')
  return finalize(lines.join('\n'), maxChars)
}

/** Render `mcp_resource_list` canonical value. */
export function renderResourceList(_args, value, maxChars = 30_000) {
  const server = value?.server ?? ''
  const kind = value?.kind === 'templates' ? 'templates' : 'resources'
  if (value?.supported === false) return `MCP server "${server}" does not advertise resources.`
  const items = Array.isArray(value?.items) ? value.items : []
  const label = kind === 'templates' ? 'resource templates' : 'resources'
  if (items.length === 0) return `MCP server "${server}" exposes no ${label}.`
  const lines = [`MCP ${label} from server "${server}" (${items.length}):`]
  for (const item of items) {
    const uri = kind === 'templates' ? item.uriTemplate : item.uri
    const title = item.title ? ` (${item.title})` : ''
    const mime = item.mimeType ? ` [${item.mimeType}]` : ''
    const description = item.description ? `: ${item.description}` : ''
    lines.push(`- ${uri} — ${item.name}${title}${mime}${description}`)
  }
  if (value?.nextCursor !== undefined) lines.push(`Next cursor: ${value.nextCursor}`)
  return finalize(lines.join('\n'), maxChars)
}

function renderSubscriptionLine(subscription) {
  const line = formatSubscription(subscription)
  return line === '' ? '' : `${line}`
}

/** Render `mcp_resource_read` canonical value. */
export function renderResourceRead(_args, value, maxChars = 30_000) {
  const server = value?.server ?? ''
  const uri = value?.uri ?? ''
  const source = value?.source === 'cache' ? 'cache' : 'live'
  const lines = [`MCP resource ${uri} from server "${server}" (source: ${source})`]
  const subscriptionLine = renderSubscriptionLine(value?.subscription)
  if (subscriptionLine !== '') lines.push(subscriptionLine)
  lines.push(renderResourceContents(value?.contents))
  if (value?.truncated === true) lines.push('[resource text truncated to maxResultChars]')
  return finalize(lines.join('\n'), maxChars)
}

/** Render `mcp_resource_subscribe` canonical value. */
export function renderSubscribe(_args, value, maxChars = 30_000) {
  const server = value?.server ?? ''
  const uri = value?.uri ?? ''
  const prefix = value?.alreadySubscribed === true ? 'Already subscribed to' : 'Subscribed to'
  const lines = [
    `${prefix} MCP resource ${uri} on server "${server}" (updates refreshed so far: ${value?.updateCount ?? 0}).`,
    'The plugin keeps this server connection open and re-reads the resource whenever the server sends notifications/resources/updated; use mcp_resource_read with source "cache" to inspect the latest refreshed snapshot.',
  ]
  const subscriptionLine = renderSubscriptionLine(value?.subscription)
  if (subscriptionLine !== '') lines.push(subscriptionLine)
  if (Array.isArray(value?.contents) && value.contents.length > 0) {
    lines.push(renderResourceContents(value.contents))
  }
  if (value?.truncated === true) lines.push('[resource text truncated to maxResultChars]')
  return finalize(lines.join('\n'), maxChars)
}

/** Render `mcp_resource_unsubscribe` canonical value. */
export function renderUnsubscribe(_args, value, maxChars = 30_000) {
  const server = value?.server ?? ''
  const uri = value?.uri ?? ''
  if (value?.alreadyUnsubscribed === true) {
    return `No active subscription for MCP resource ${uri} on server "${server}"; nothing to cancel.`
  }
  const lines = [
    `Unsubscribed from MCP resource ${uri} on server "${server}" (server acknowledged; ${value?.updateCount ?? 0} update(s) were refreshed while subscribed).`,
  ]
  return finalize(lines.join('\n'), maxChars)
}

/** Render `mcp_extras_servers` canonical value. */
export function renderServers(_args, value, maxChars = 30_000) {
  const servers = Array.isArray(value?.servers) ? value.servers : []
  if (servers.length === 0) return 'No MCP servers are configured for mcp-extras.'
  const lines = [`MCP extras servers (${servers.length} configured):`]
  for (const server of servers) {
    const caps = server.capabilities
    const capText = caps && caps.prompts !== null
      ? `prompts=${caps.prompts ? 'yes' : 'no'}, resources=${caps.resources ? 'yes' : 'no'}, subscribe=${caps.subscribe ? 'yes' : 'no'}`
      : 'capabilities=unknown (not connected yet)'
    const subs = server.subscriptions ?? {}
    const error = server.lastError ? `; lastError=${server.lastError}` : ''
    lines.push(
      `- ${server.name} [${server.transport}, ${server.state}]: ${capText}; subscriptions active=${subs.active ?? 0}, previously subscribed=${subs.retired ?? 0}${error}`,
    )
  }
  lines.push('Use one of these names as the "server" argument to the other mcp_* tools.')
  return finalize(lines.join('\n'), maxChars)
}

/**
 * Wrap a renderer so its output is bounded by config `maxResultChars`.
 * @param {(args: unknown, value: unknown, maxChars: number) => string} renderer
 * @param {number} maxChars
 */
export function boundRenderer(renderer, maxChars) {
  return (args, value) => [{ type: 'text', text: renderer(args, value, maxChars) }]
}
