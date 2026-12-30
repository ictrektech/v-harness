import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {visionSession} from './vision.mjs';

for (const [api,route] of [['openai-responses','/v1/responses'],['anthropic-messages','/v1/messages'],['openai-chat-completions','/v1/chat/completions']]) {
  test('session restricts model, refreshes auth and translates '+api, async t => {
    let calls=0, active=true;
    const upstream=createServer(async (req,res)=>{
      assert.equal(req.url,route);
      assert.equal(req.headers.authorization,'Bearer test-'+(++calls));
      let body='';
      for await (const chunk of req) body+=chunk;
      assert.equal(JSON.parse(body).model,'node/eye');
      assert.match(body,/YWJj/);
      if (api==='openai-chat-completions') return res.end('chat');
      const data=api==='openai-responses' ? {type:'response.output_text.delta',delta:'ok'} : {type:'content_block_delta',delta:{text:'ok'}};
      res.end('data: '+JSON.stringify(data)+'\n\n');
    });
    upstream.listen(0,'127.0.0.1');
    await once(upstream,'listening');
    t.after(()=>upstream.close());
    const row={api,model:'node/eye',id:'a',url:'http://127.0.0.1:'+upstream.address().port+'/v1'};
    const session=await visionSession(row,async()=>active ? {...row,bearer:true,token:'test-'+(calls+1)} : null,()=>false);
    t.after(()=>session.close());
    const send=(model,stream,token=session.token)=>fetch(session.url+'/chat/completions',{method:'POST',
      headers:{authorization:'Bearer '+token},body:JSON.stringify({model,stream,messages:[
        {role:'user',content:[{type:'image_url',image_url:{url:'data:image/jpeg;base64,YWJj'}}]}]})});
    assert.equal((await send('other',true)).status,400);
    assert.equal((await send(row.model,true,'other')).status,403);
    for (const stream of [true,false]) {
      const result=await (await send(row.model,stream)).text();
      assert.match(result,api==='openai-chat-completions' ? /chat/ : stream ? /\[DONE\]/ : /"content":"ok"/);
    }
    active=false;
    assert.equal((await send(row.model,true)).status,409);
    assert.equal(calls,2);
  });
}
