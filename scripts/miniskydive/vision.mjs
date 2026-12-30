import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createInterface } from 'node:readline';

export const supported = new Set(['openai-chat-completions','openai-responses','anthropic-messages']);
function convert(body, model, api) {
  const anthropic = api === 'anthropic-messages';
  const system = [], messages = [];
  for (const m of body.messages) {
    if (m.role === 'system' || m.role === 'developer') {
      system.push(!Array.isArray(m.content) ? m.content : m.content.map(c=>c.text).join('\n'));
      continue;
    }
    const content = !Array.isArray(m.content) ? m.content : m.content.map(c => {
      if (c.type === 'text') return {type:anthropic ? 'text' : m.role === 'assistant' ? 'output_text' : 'input_text', text:c.text};
      const url = c.image_url.url;
      if (!anthropic) return {type:'input_image', image_url:url};
      const [, media_type, data] = /^data:(image\/[\w+.-]+);base64,(.+)$/.exec(url);
      return {type:'image',source:{type:'base64',media_type,data}};
    });
    messages.push({role:m.role,content});
  }
  const limit = body.max_completion_tokens ?? body.max_tokens ?? 2048;
  return anthropic ? {model, messages, system:system.join('\n'), max_tokens:limit, stream:true}
    : {model, input:messages, instructions:system.join('\n'), max_output_tokens:limit, store:false, stream:true};
}

// The worker receives a one-session capability, never the account's login material.
export async function visionSession(row, resolve, blocked) {
  const token = randomUUID();
  const server = createServer(async (req,res) => {
    const abort = new AbortController();
    res.once('close',()=>abort.abort());
    try {
      if (req.headers.authorization !== 'Bearer '+token || req.method !== 'POST' ||
          req.url !== '/v1/chat/completions' || blocked()) return res.writeHead(403).end();
      const chunks = [];
      let size = 0;
      for await (const chunk of req) {
        if ((size += chunk.length) > 48*1024*1024) return res.writeHead(413).end();
        chunks.push(chunk);
      }
      const body = JSON.parse(Buffer.concat(chunks).toString());
      if (body.model !== row.model || !Array.isArray(body.messages)) return res.writeHead(400).end();
      const current = await resolve();
      if (!current || current.id !== row.id || current.model !== row.model || current.api !== row.api ||
          current.url !== row.url || blocked()) return res.writeHead(409).end();
      const api = current.api;
      if (!supported.has(api)) return res.writeHead(422).end();
      const chat = api === 'openai-chat-completions', anthropic = api === 'anthropic-messages';
      const headers = new Headers(current.headers);
      headers.set('content-type','application/json');
      if (!headers.has('authorization') && !headers.has('x-api-key') && current.token)
        headers.set(anthropic && !current.bearer ? 'x-api-key' : 'authorization',
          anthropic && !current.bearer ? current.token : 'Bearer '+current.token);
      if (anthropic) headers.set('anthropic-version','2023-06-01');
      const base = current.url.replace(/\/+$/, '');
      const path = chat ? '/chat/completions' : anthropic ? (/\/v1$/.test(base) ? '/messages' : '/v1/messages') : '/responses';
      const payload = chat ? body : convert(body,row.model,api);
      if (current.codex) delete payload.max_output_tokens;
      const response = await fetch(base+path, {method:'POST',headers,redirect:'error',
        signal:AbortSignal.any([abort.signal,AbortSignal.timeout(120000)]),
        body:JSON.stringify(payload)});
      if (!response.ok) return res.writeHead(response.status).end();
      if (chat) {
        res.writeHead(200,{'content-type':response.headers.get('content-type') || 'application/json'});
        return await pipeline(Readable.fromWeb(response.body),res);
      }
      let output = '';
      if (body.stream) res.writeHead(200,{'content-type':'text/event-stream'});
      for await (const line of createInterface({input:Readable.fromWeb(response.body)})) {
        if (!line.startsWith('data:') || line.slice(5).trim() === '[DONE]') continue;
        const data = JSON.parse(line.slice(5));
        if (data.error || data.type === 'response.failed') throw Error('Provider failed');
        const content = data.type === 'response.output_text.delta' ? data.delta :
          data.type === 'content_block_delta' ? data.delta?.text : '';
        if (!content) continue;
        output += content;
        if (body.stream) res.write('data: '+JSON.stringify({choices:[{index:0,delta:{content}}]})+'\n\n');
      }
      if (!output) throw Error('No text');
      if (body.stream) return res.end('data: {"choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n');
      res.writeHead(200,{'content-type':'application/json'});
      res.end(JSON.stringify({model:row.model,choices:[{index:0,message:{role:'assistant',content:output},finish_reason:'stop'}]}));
    } catch {
      if (res.headersSent) res.destroy();
      else res.writeHead(502).end();
    }
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  return {token,url:'http://127.0.0.1:'+server.address().port+'/v1',close(){server.close();server.closeAllConnections();}};
}
