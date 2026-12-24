import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {mkdtempSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {DatabaseSync} from 'node:sqlite'

test('MCP draft, duplicate protection, account guard and one-shot worker',()=>{
  const dir=mkdtempSync(join(tmpdir(),'reel-test-'))
  const run=(args=[],input='')=>spawnSync(process.execPath,['server.mjs',...args],{
    input,encoding:'utf8',env:{...process.env,IG_LIVE:'0',IG_STATE_DIR:dir}
  })
  const draft={url:'https://example.org/video.mp4',caption:'Hello #demo',ai:false,at:'2099-01-01T12:00:00Z'}
  const msg=(method,params)=>JSON.stringify({jsonrpc:'2.0',id:1,method,params})
  const make=a=>msg('tools/call',{name:'reels_draft',arguments:a})
  const res=run([], [msg('initialize'),msg('tools/list'),make(draft),make(draft),
    make({...draft,url:'http://example.org/a.mp4'}),make({...draft,trial:true,url:'https://example.org/b.mp4'})].join('\n'))
  assert.equal(res.status,0,res.stderr)
  const [hello,list,ok,...errors]=res.stdout.trim().split(/\r?\n/).map(s=>JSON.parse(s).result)
  assert.ok(hello.capabilities.tools)
  assert.equal(list.tools.length,3)
  assert.equal(JSON.parse(ok.content[0].text).state,'draft')
  assert.deepEqual(errors.map(e=>e.isError),[true,true,true])
  assert.notEqual(run(['approve','1','wrong']).status,0)
  assert.equal(run(['approve','1','demo']).status,0)
  const db=new DatabaseSync(join(dir,'demo.sqlite'))
  const state=()=>db.prepare('SELECT state FROM jobs').get().state
  run(['once'])
  assert.equal(state(),'queued')
  db.exec('UPDATE jobs SET due=0')
  run(['once'])
  assert.equal(state(),'simulated')
  db.close()
})
