'use strict'
// Stand-in for the Anthropic Messages API, for live tests of a real Claude Code
// session. It listens on 127.0.0.1 only, on a free port, answers the requests
// Claude Code makes at startup and during a turn, and records every request so a
// test can ask "which model did the last turn name?" or "did a compaction
// request arrive?". No request is ever forwarded anywhere.
//
// Node built-ins only; nothing here is platform-specific.

const http = require('node:http')
const zlib = require('node:zlib')

// How a compaction request is told from a turn. Claude Code 2.1.358 sends it
// with the main loop's own system prompt and tool table, and a last user
// message that asks for the summary; older builds used a summarizer system
// prompt. Both are looked for.
const COMPACT_SYSTEM = /tasked with summarizing|summariz(e|ing)\s+(the\s+)?conversation/i
const COMPACT_USER = /create a detailed summary of the conversation|summary of (the|our) conversation so far/i

// What the stand-in answers, so a test can find the answers on the screen and
// in later requests.
const REPLY_MARK = 'STANDIN-REPLY-'
const SUMMARY_MARK = 'STANDIN-SUMMARY'

function textOf(content) {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content
    .map(block => (block && typeof block.text === 'string' ? block.text : ''))
    .join('\n')
}

function lastUserText(messages) {
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i] && messages[i].role === 'user') return textOf(messages[i].content)
  }
  return ''
}

// Claude Code wraps what the person typed in other blocks (reminders, context).
// The typed prompt is the last text block of the last user message.
function lastUserTyped(messages) {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i]
    if (!m || m.role !== 'user') continue
    if (typeof m.content === 'string') return m.content
    if (!Array.isArray(m.content)) return ''
    for (let j = m.content.length - 1; j >= 0; j--) {
      const block = m.content[j]
      if (block && block.type === 'text' && typeof block.text === 'string') return block.text
    }
    return ''
  }
  return ''
}

function findEffort(body) {
  // The Messages API carries effort as output_config.effort. Other spellings
  // are looked for too, so that a change of wire format shows up in the record
  // instead of silently reading as "no effort".
  if (body.output_config && body.output_config.effort !== undefined) return body.output_config.effort
  if (body.effort !== undefined) return body.effort
  if (body.thinking && body.thinking.effort !== undefined) return body.thinking.effort
  if (body.reasoning && body.reasoning.effort !== undefined) return body.reasoning.effort
  return undefined
}

function describeMessages(body, record) {
  const messages = Array.isArray(body.messages) ? body.messages : []
  const system = textOf(body.system)
  const last = lastUserText(messages)
  record.model = body.model
  record.stream = body.stream === true
  record.maxTokens = body.max_tokens
  record.thinking = body.thinking
  record.outputConfig = body.output_config
  record.effort = findEffort(body)
  record.contextManagement = body.context_management
  record.bodyKeys = Object.keys(body).sort()
  record.messageCount = messages.length
  record.toolCount = Array.isArray(body.tools) ? body.tools.length : 0
  record.systemChars = system.length
  record.systemHead = system.slice(0, 160)
  record.lastUserTyped = lastUserTyped(messages).slice(0, 400)
  record.lastUserHead = last.slice(0, 200)
  record.isCompaction = COMPACT_SYSTEM.test(system) || COMPACT_USER.test(last)
  // What of the stand-in's own earlier answers the request still carries: after
  // a compaction the replies are gone and the summary is there in their place.
  const everything = messages.map(m => textOf(m.content)).join('\n')
  record.carriedReplies = [...new Set((everything.match(/STANDIN-REPLY-\d+/g) || []).map(mark => Number(mark.slice(REPLY_MARK.length))))]
  record.carriesReplies = record.carriedReplies.length
  record.carriesSummary = everything.includes(SUMMARY_MARK)
  // The main loop is the only caller that sends the tool table. Side requests
  // (titles, topic checks, summaries) send none, or a single forced tool.
  record.isMainLoop = !record.isCompaction && record.toolCount > 3
}

function authOf(req, expectedApiKey) {
  const key = req.headers['x-api-key']
  const bearer = req.headers.authorization
  return {
    header: key && bearer ? 'both' : key ? 'x-api-key' : bearer ? 'authorization' : 'none',
    apiKeyIsExpected: expectedApiKey === undefined || key === undefined ? undefined : key === expectedApiKey,
  }
}

function sse(res, event, data) {
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
}

function usage(inputTokens, outputTokens) {
  return {
    input_tokens: inputTokens,
    cache_creation_input_tokens: 0,
    cache_read_input_tokens: 0,
    output_tokens: outputTokens,
    service_tier: 'standard',
  }
}

function replyText(record, state) {
  if (record.isCompaction) {
    return `<summary>\n${SUMMARY_MARK}: the person sent short test prompts and the assistant answered each with a stand-in reply.\n</summary>`
  }
  if (record.isMainLoop) {
    state.mainTurns += 1
    record.mainTurn = state.mainTurns
    return `${REPLY_MARK}${state.mainTurns} from ${record.model}`
  }
  // A side request: a title, a topic check, a quota probe. Short plain text is
  // accepted by all of them (a parse failure there is not shown to the person).
  return 'Stand-in'
}

function answerMessages(res, body, record, state) {
  const text = replyText(record, state)
  // About what a real first request weighs (system prompt and tool table),
  // so that the session's context reading is a few percent and not zero.
  const inputTokens = state.baseInputTokens + record.messageCount * 2000
  const outputTokens = Math.max(8, Math.ceil(text.length / 4))
  const id = `msg_standin_${String(state.count).padStart(6, '0')}`
  const model = typeof body.model === 'string' ? body.model : 'claude-standin'
  record.replyText = text

  if (!record.stream) {
    const payload = {
      id,
      type: 'message',
      role: 'assistant',
      model,
      content: [{ type: 'text', text }],
      stop_reason: 'end_turn',
      stop_sequence: null,
      usage: usage(inputTokens, outputTokens),
    }
    res.writeHead(200, { 'content-type': 'application/json', 'request-id': `req_${id}` })
    res.end(JSON.stringify(payload))
    return
  }

  res.writeHead(200, {
    'content-type': 'text/event-stream',
    'cache-control': 'no-cache',
    connection: 'keep-alive',
    'request-id': `req_${id}`,
  })
  sse(res, 'message_start', {
    type: 'message_start',
    message: {
      id,
      type: 'message',
      role: 'assistant',
      model,
      content: [],
      stop_reason: null,
      stop_sequence: null,
      usage: usage(inputTokens, 1),
    },
  })
  sse(res, 'content_block_start', {
    type: 'content_block_start',
    index: 0,
    content_block: { type: 'text', text: '' },
  })
  sse(res, 'ping', { type: 'ping' })
  // Two deltas, so the client's delta joining is exercised.
  const cut = Math.ceil(text.length / 2)
  for (const part of [text.slice(0, cut), text.slice(cut)]) {
    if (part.length === 0) continue
    sse(res, 'content_block_delta', {
      type: 'content_block_delta',
      index: 0,
      delta: { type: 'text_delta', text: part },
    })
  }
  sse(res, 'content_block_stop', { type: 'content_block_stop', index: 0 })
  sse(res, 'message_delta', {
    type: 'message_delta',
    delta: { stop_reason: 'end_turn', stop_sequence: null },
    usage: { output_tokens: outputTokens },
  })
  sse(res, 'message_stop', { type: 'message_stop' })
  res.end()
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []
    req.on('data', chunk => chunks.push(chunk))
    req.on('error', reject)
    req.on('end', () => {
      let raw = Buffer.concat(chunks)
      const encoding = String(req.headers['content-encoding'] || '').toLowerCase()
      try {
        if (encoding === 'gzip') raw = zlib.gunzipSync(raw)
        else if (encoding === 'br') raw = zlib.brotliDecompressSync(raw)
        else if (encoding === 'deflate') raw = zlib.inflateSync(raw)
        else if (encoding === 'zstd' && typeof zlib.zstdDecompressSync === 'function') {
          raw = zlib.zstdDecompressSync(raw)
        }
      } catch (error) {
        reject(error)
        return
      }
      resolve(raw)
    })
  })
}

/**
 * Starts the stand-in server.
 * @param {{ replyDelayMs?: number, expectedApiKey?: string, baseInputTokens?: number }} [options]
 *   replyDelayMs holds every messages reply that long, so a test can see the
 *   "working" state. expectedApiKey: the dummy key the child was given; each
 *   record then says whether the request carried exactly that key.
 *   baseInputTokens: the input tokens a reply's usage reports before the
 *   messages are counted (30000 when left out).
 * @returns {Promise<{ url: string, port: number, requests: object[],
 *   messages: () => object[], mainTurns: () => object[], lastMainTurn: () => object | undefined,
 *   compactions: () => object[], blocked: () => string[], paths: () => string[],
 *   waitFor: (predicate: (r: object) => boolean, timeoutMs?: number, from?: number) => Promise<object>,
 *   close: () => Promise<void> }>}
 */
function start(options = {}) {
  const requests = []
  const waiters = new Set()
  const sockets = new Set()
  const state = {
    count: 0,
    mainTurns: 0,
    replyDelayMs: options.replyDelayMs || 0,
    baseInputTokens: options.baseInputTokens === undefined ? 30000 : options.baseInputTokens,
  }

  const settle = () => {
    for (const waiter of [...waiters]) waiter()
  }

  const server = http.createServer(async (req, res) => {
    state.count += 1
    const url = new URL(req.url, 'http://127.0.0.1')
    if (/^https?:\/\//i.test(req.url) && url.hostname !== '127.0.0.1') {
      // A plain-HTTP request for another host, sent here as to a proxy.
      requests.push({
        n: state.count,
        at: Date.now(),
        method: req.method,
        path: req.url,
        query: '',
        kind: 'blocked',
        headers: { 'user-agent': req.headers['user-agent'] },
        status: 403,
        done: true,
      })
      res.writeHead(403, { 'content-type': 'text/plain' })
      res.end('stand-in: no outside traffic')
      settle()
      return
    }
    const record = {
      n: state.count,
      at: Date.now(),
      method: req.method,
      path: url.pathname,
      query: url.search,
      kind: 'other',
      headers: {
        'user-agent': req.headers['user-agent'],
        'anthropic-version': req.headers['anthropic-version'],
        'anthropic-beta': req.headers['anthropic-beta'],
        'x-app': req.headers['x-app'],
        'content-encoding': req.headers['content-encoding'],
      },
      // Never a credential itself: only which header carried one, and whether
      // the API key is the dummy the harness handed the child.
      auth: authOf(req, options.expectedApiKey),
    }
    requests.push(record)

    let body = {}
    try {
      const raw = await readBody(req)
      record.bodyBytes = raw.length
      if (raw.length > 0) body = JSON.parse(raw.toString('utf8'))
    } catch (error) {
      record.bodyError = String(error && error.message)
    }

    try {
      if (req.method === 'POST' && url.pathname === '/v1/messages') {
        record.kind = 'messages'
        describeMessages(body, record)
        // Held open for as long as the test asked: the session then shows a
        // turn that is still running.
        const delay = state.replyDelayMs
        if (delay > 0) {
          record.heldMs = delay
          await new Promise(resolve => setTimeout(resolve, delay))
        }
        answerMessages(res, body, record, state)
        record.status = 200
      } else if (req.method === 'POST' && url.pathname === '/v1/messages/count_tokens') {
        record.kind = 'count_tokens'
        record.model = body.model
        const messages = Array.isArray(body.messages) ? body.messages : []
        const chars = textOf(body.system).length + messages.reduce((n, m) => n + textOf(m.content).length, 0)
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ input_tokens: Math.max(1, Math.ceil(chars / 4)) }))
        record.status = 200
      } else if (req.method === 'GET' && url.pathname === '/v1/models') {
        record.kind = 'models'
        // The stand-in has no catalogue of its own: it lists the models the
        // client has named so far. (2.1.358 did not call this in any run.)
        const named = [...new Set(requests.map(r => r.model).filter(id => typeof id === 'string'))]
        const data = named.map(id => ({
          type: 'model',
          id,
          display_name: id,
          created_at: '2026-01-01T00:00:00Z',
        }))
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(
          JSON.stringify({
            data,
            has_more: false,
            first_id: data.length > 0 ? data[0].id : null,
            last_id: data.length > 0 ? data[data.length - 1].id : null,
          }),
        )
        record.status = 200
      } else if (req.method === 'GET' && url.pathname.startsWith('/v1/models/')) {
        record.kind = 'models'
        const id = decodeURIComponent(url.pathname.slice('/v1/models/'.length))
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ type: 'model', id, display_name: id, created_at: '2026-01-01T00:00:00Z' }))
        record.status = 200
      } else {
        // Anything else is recorded and refused in the API's own error shape,
        // so an endpoint the client starts calling shows up in `paths()`.
        res.writeHead(404, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ type: 'error', error: { type: 'not_found_error', message: 'stand-in: no such endpoint' } }))
        record.status = 404
      }
    } catch (error) {
      record.serverError = String(error && error.stack)
      if (!res.headersSent) res.writeHead(500, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ type: 'error', error: { type: 'api_error', message: 'stand-in failed' } }))
      record.status = 500
    }
    record.done = true
    settle()
  })

  // The child is also told to use this server as its HTTPS proxy. Whatever it
  // tries to reach besides the stand-in arrives here as a CONNECT, is recorded
  // by host and refused: nothing leaves the machine.
  server.on('connect', (req, socket) => {
    state.count += 1
    requests.push({
      n: state.count,
      at: Date.now(),
      method: 'CONNECT',
      path: req.url,
      query: '',
      kind: 'blocked',
      headers: { 'user-agent': req.headers['user-agent'] },
      status: 403,
      done: true,
    })
    socket.on('error', () => {})
    socket.end('HTTP/1.1 403 Forbidden\r\nconnection: close\r\ncontent-length: 0\r\n\r\n')
    settle()
  })

  server.on('connection', socket => {
    sockets.add(socket)
    socket.on('close', () => sockets.delete(socket))
  })

  const api = {
    url: '',
    port: 0,
    requests,
    messages: () => requests.filter(r => r.kind === 'messages'),
    mainTurns: () => requests.filter(r => r.kind === 'messages' && r.isMainLoop),
    lastMainTurn: () => api.mainTurns().pop(),
    compactions: () => requests.filter(r => r.kind === 'messages' && r.isCompaction),
    /** Holds every later messages reply open that long (0: answer at once). */
    setReplyDelay(ms) {
      state.replyDelayMs = ms
    },
    // Hosts the child tried to reach through the proxy setting (all refused).
    blocked: () => [...new Set(requests.filter(r => r.kind === 'blocked').map(r => r.path))].sort(),
    paths: () => [...new Set(requests.map(r => `${r.method} ${r.path}`))].sort(),
    // Resolves with the first finished request at index >= from that satisfies
    // the predicate; rejects after timeoutMs.
    waitFor(predicate, timeoutMs = 15000, from = 0) {
      return new Promise((resolve, reject) => {
        const check = () => {
          const hit = requests.slice(from).find(r => r.done && predicate(r))
          if (hit === undefined) return false
          clearTimeout(timer)
          waiters.delete(check)
          resolve(hit)
          return true
        }
        const timer = setTimeout(() => {
          waiters.delete(check)
          reject(new Error(`model server: no matching request within ${timeoutMs} ms (${requests.length} recorded)`))
        }, timeoutMs)
        if (!check()) waiters.add(check)
      })
    },
    close() {
      return new Promise(resolve => {
        for (const socket of sockets) socket.destroy()
        server.close(() => resolve())
      })
    },
  }

  return new Promise((resolve, reject) => {
    server.once('error', reject)
    // Port 0: the operating system picks a free one. 127.0.0.1 only.
    server.listen(0, '127.0.0.1', () => {
      api.port = server.address().port
      api.url = `http://127.0.0.1:${api.port}`
      resolve(api)
    })
  })
}

module.exports = { start, REPLY_MARK, SUMMARY_MARK }

if (require.main === module) {
  // `node model-server.js` runs it alone and prints each request, for poking
  // at it with a client by hand.
  start().then(server => {
    process.stdout.write(`stand-in model server on ${server.url}\n`)
    let seen = 0
    setInterval(() => {
      for (; seen < server.requests.length; seen++) {
        const r = server.requests[seen]
        process.stdout.write(`${r.method} ${r.path}${r.query} ${r.kind} ${r.model || ''}\n`)
      }
    }, 200)
  })
}
