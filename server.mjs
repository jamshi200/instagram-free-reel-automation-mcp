import { DatabaseSync } from 'node:sqlite'
import { mkdirSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { setTimeout as wait } from 'node:timers/promises'

const env = process.env
const [mode = 'stdio', key] = process.argv.slice(2)
const live = env.IG_LIVE === '1'
const account = live ? env.IG_ACCOUNT_ID : 'demo'
function check(ok, reason) { if (!ok) throw new Error(reason) }
check(!live || /^\d+$/.test(account), 'Set IG_ACCOUNT_ID')
const dir = env.IG_STATE_DIR || join(homedir(), '.instagram-reels-mcp')
mkdirSync(dir, {recursive:true, mode:0o700})
const db = new DatabaseSync(join(dir, account + '.sqlite'))
db.exec("PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS jobs (id INTEGER PRIMARY KEY, url TEXT UNIQUE, caption TEXT, due INTEGER, ai INTEGER, state TEXT, media TEXT, link TEXT)")
const query = sql => db.prepare(sql)
const get = id => query('SELECT * FROM jobs WHERE id=?').get(id)
const tools = [
  ['reels_draft','Save a standard Reel for separate local approval. Public HTTPS MP4 only. No trials.',
    {url:{type:'string'},caption:{type:'string'},at:{type:'string',description:'Future UTC timestamp YYYY-MM-DDTHH:mm:ssZ'},ai:{type:'boolean'}}],
  ['reels_status','List the latest 50 jobs without captions or video URLs.',{}],
  ['reels_insights','Read metrics for a verified Reel in this queue.',{id:{type:'integer'}}]
].map(([name,description,properties]) => ({name,description,inputSchema:{
  type:'object',properties,required:Object.keys(properties),additionalProperties:false
}}))

async function graph(path, data) {
  const token = readFileSync(env.IG_TOKEN_FILE,'utf8').trim()
  check(token,'Missing token')
  const response = await fetch('https://graph.instagram.com/v25.0/' + path,{
    headers:{Authorization:'Bearer ' + token}, redirect:'error', signal:AbortSignal.timeout(30000),
    ...(data ? {method:'POST',body:new URLSearchParams(data)} : {})
  })
  check(response.ok,'Meta request failed')
  const result = await response.json()
  check(!result.error,'Meta error')
  return result
}
async function identity() {
  const me = await graph('me?fields=user_id,username')
  check(String(me.user_id) === account,'Wrong account')
  return me.username
}
async function call(name,args) {
  const schema = tools.find(t=>t.name===name)?.inputSchema
  check(schema && Object.keys(args).length === schema.required.length &&
    schema.required.every(k=>schema.properties[k].type==='integer' ?
      Number.isSafeInteger(args[k]) : typeof args[k]===schema.properties[k].type),'Bad arguments')
  if(name==='reels_status') return {account,jobs:query("SELECT id,datetime(due/1000,'unixepoch') AS utc,state,media,link FROM jobs ORDER BY id DESC LIMIT 50").all()}
  if(name==='reels_insights') {
    const row = get(args.id)
    check(live && row?.state==='verified','Requires verified live Reel')
    await identity()
    return (await graph(row.media+'/insights?metric=views,reach,likes,comments,shares,saved')).data
  }
  const {url,caption,at,ai} = args
  const u = new URL(url)
  check(u.protocol==='https:' && !u.username && !u.password && !/[?#]/.test(url) && /\.mp4$/i.test(u.pathname),'Bad URL')
  const due = Date.parse(at)
  check(due>Date.now() && new Date(due).toISOString().replace('.000Z','Z')===at,'Invalid future UTC time')
  check(caption.trim() && caption.length<=2200 && !/[\x00-\x09\x0b-\x1f\x7f-\x9f]/.test(caption),'Invalid caption')
  const row = query("INSERT INTO jobs(url,caption,due,ai,state) VALUES(?,?,?,?,'draft') RETURNING id").get(u.href,caption,due,+ai)
  return {account,id:row.id,at,state:'draft'}
}

function remoteId(value) {
  check(typeof value==='string' && /^\d+$/.test(value),'Invalid Meta ID')
  return value
}
async function publish(job) {
  await identity()
  const container = remoteId((await graph(account+'/media',{
    media_type:'REELS',video_url:job.url,caption:job.caption,
    share_to_feed:'false',is_ai_generated:String(Boolean(job.ai))
  })).id)
  for(let i=0;i<10;i++) {
    await wait(60000)
    const {status_code} = await graph(container+'?fields=status_code')
    if(status_code==='IN_PROGRESS') continue
    check(status_code==='FINISHED','Container unavailable')
    const media = remoteId((await graph(account+'/media_publish',{creation_id:container})).id)
    query('UPDATE jobs SET media=? WHERE id=?').run(media,job.id)
    const reel = await graph(media+'?fields=id,permalink,media_product_type')
    check(reel.id===media && reel.media_product_type==='REELS' && reel.permalink,'Readback failed')
    query("UPDATE jobs SET state='verified',link=? WHERE id=?").run(reel.permalink,job.id)
    return
  }
  throw new Error('Timeout')
}
async function tick() {
  const job = query("UPDATE jobs SET state='processing' WHERE id=(SELECT id FROM jobs WHERE state='queued' AND due<=? ORDER BY due LIMIT 1) RETURNING *").get(Date.now())
  if(!job) return false
  try {
    if(live) {
      check(Date.now()-job.due<900000,'Missed window')
      await publish(job)
    } else query("UPDATE jobs SET state='simulated' WHERE id=?").run(job.id)
  } catch {
    query("UPDATE jobs SET state='review' WHERE id=?").run(job.id)
    console.error('Inspect job',job.id,'before any further action')
  }
  return true
}
async function serve() {
  const send = x => console.log(JSON.stringify({jsonrpc:'2.0',...x}))
  for await(const line of createInterface({input:process.stdin})) {
    let req
    try { req=JSON.parse(line) }
    catch { send({id:null,error:{code:-32700,message:'Parse error'}}); continue }
    if(req?.id===undefined) continue
    const {id,method,params} = req
    if(method==='initialize') send({id,result:{protocolVersion:'2025-06-18',capabilities:{tools:{}},serverInfo:{name:'instagram-free-reel-automation-mcp',version:'0.1.0'}}})
    else if(method==='ping') send({id,result:{}})
    else if(method==='tools/list') send({id,result:{tools}})
    else if(method==='tools/call') {
      try {
        const value=await call(params.name,params.arguments ?? {})
        send({id,result:{content:[{type:'text',text:JSON.stringify(value)}]}})
      } catch {
        send({id,result:{isError:true,content:[{type:'text',text:'Check arguments, duplicate URL, job state or API access.'}]}})
      }
    } else send({id,error:{code:-32601,message:'Method not found'}})
  }
}
if(mode==='stdio') await serve()
else if(mode==='worker') { for(;;) if(!await tick()) await wait(15000) }
else if(mode==='once') await tick()
else if(mode==='check') console.log(live ? await identity() : 'Offline demo')
else if(mode==='show') console.log(JSON.stringify({account,job:get(Number(key))}))
else if(mode==='approve') {
  check(process.argv[4]===account && query("UPDATE jobs SET state='queued' WHERE id=? AND state='draft' AND due>?").run(Number(key),Date.now()).changes===1,'Check account, draft ID and time')
  console.log('Queued',key)
} else if(mode==='cancel') console.log('Cancelled',query("UPDATE jobs SET state='cancelled' WHERE id=? AND state IN ('draft','queued')").run(Number(key)).changes)
else throw new Error('Unknown command')
