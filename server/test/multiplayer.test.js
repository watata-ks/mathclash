import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { spawn } from 'node:child_process'
import { io } from 'socket.io-client'
import { setTimeout as pause } from 'node:timers/promises'
import { question } from '../src/questions.js'
import { coinBalance, settleCoins } from '../src/coins.js'

test('a zero coin balance refills once after 24 hours',()=>{
  const now=Date.parse('2026-11-22T00:00:00Z')
  const empty=settleCoins({coins:1},-1,new Date(now).toISOString())
  assert.deepEqual(empty,{coins:0,refillAt:now+86400000})
  assert.deepEqual(coinBalance(empty,empty.refillAt-1),empty)
  assert.deepEqual(coinBalance(empty,empty.refillAt),{coins:2,refillAt:null})
  assert.deepEqual(coinBalance({totalPoints:500},now),{coins:2,refillAt:null})
})

test('all difficulty levels generate distinct integral questions',()=>{
  for(const level of ['easy','medium','hard']){
    const used=new Set()
    for(let i=0;i<15;i++) {
      const item=question(level,used)
      assert.ok(Number.isInteger(item.answer))
      assert.equal(new Set(item.choices).size,4)
      assert.ok(item.choices.includes(item.answer))
    }
    assert.equal(used.size,15)
  }
})

test('three authenticated WebSocket clients share a match and its saved review', {timeout:22000}, async t=>{
  const server=spawn(process.execPath,['server/src/index.js'],{env:{...process.env,PORT:'0',HOST:'127.0.0.1',NODE_ENV:'test',MATHCLASH_LOCAL:'1'},stdio:['ignore','pipe','inherit']})
  t.after(()=>server.kill())
  const [started]=await once(server.stdout,'data')
  const port=String(started).match(/port (\d+)/)?.[1]
  assert.ok(Number(port)>0)
  const base='http://127.0.0.1:'+port
  const req=(path,token,body)=>fetch(base+'/api'+path,{method:body?'POST':'GET',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:body?JSON.stringify(body):undefined})
  assert.equal((await req('/users/me')).status,401)
  async function connect(token){
    const socket=io(base,{autoConnect:false,transports:['websocket'],auth:{token},reconnection:false})
    t.after(()=>socket.disconnect())
    const client={socket,state:null,send:(event,payload={})=>socket.timeout(2000).emitWithAck(event,payload)}
    socket.on('room:state',state=>client.state=state)
    const ready=once(socket,'connect')
    socket.connect()
    await ready
    return client
  }
  async function login(name){
    const {token}=await (await req('/local/login',null,{name})).json()
    const client=await connect(token)
    const profile=await (await req('/users/me',token)).json()
    return Object.assign(client,{token,uid:profile.uid})
  }
  const wait=async condition=>{
    for(let i=0;i<180;i++){if(condition())return;await pause(50)}
    assert.fail('Timed out waiting for synchronized state')
  }
  const [a,b,c,extra]=await Promise.all(['Alice','Blair','Casey','Dana'].map(login))
  const edit=(fields)=>fetch(base+'/api/users/me',{method:'PUT',headers:{
    'Content-Type':'application/json',Authorization:'Bearer '+a.token
  },body:JSON.stringify(fields)})
  const fields={username:'alice-game',displayName:'Alice',bio:'  I like algebra.  '}
  const edited=await (await edit({...fields,photoURL:'https://example.com/avatar.png'})).json()
  assert.equal(edited.bio,'I like algebra.')
  assert.equal(edited.photoURL,'')
  assert.equal(edited.peakCoins,2)
  assert.equal((await edit({...fields,bio:'x'.repeat(281)})).status,400)
  const publicProfile=await (await req('/users/'+a.uid,b.token)).json()
  assert.equal(publicProfile.bio,'I like algebra.')
  assert.equal(publicProfile.coins,2)
  assert.equal(Object.hasOwn(publicProfile,'email'),false)
  assert.equal(Object.hasOwn(publicProfile,'refillAt'),false)
  assert.equal((await req('/users/no-such-player',b.token)).status,404)
  assert.equal((await a.send('room:create',{maxPlayers:13})).ok,false)
  for(const questionSeconds of [0,181,1.5]) {
    assert.equal((await a.send('room:create',{questionSeconds})).ok,false)
  }
  const questionSeconds=3
  const created=await a.send('room:create',{difficulty:'easy',rounds:5,questionSeconds,maxPlayers:3})
  assert.equal(created.ok,true)
  assert.equal(created.data.settings.questionSeconds,questionSeconds)
  const code=created.data.code
  assert.equal((await req('/rooms/'+code,b.token)).status,403)
  assert.equal((await b.send('room:join',{code})).ok,true)
  assert.equal((await c.send('room:join',{code})).ok,true)
  await wait(()=>a.state.players.length===3)
  assert.ok(a.state.players.every(p=>p.coins===2))
  assert.equal((await extra.send('room:join',{code})).error,'Room is full')
  assert.equal((await b.send('match:start')).ok,false)
  await Promise.all([a,b,c].map(p=>p.send('room:ready',{ready:true})))
  assert.equal((await a.send('match:start')).ok,true)
  for(let round=1;round<=5;round++){
    await wait(()=>a.state?.phase==='playing'&&a.state.round===round&&[b,c].every(p=>p.state?.roundId===a.state.roundId))
    assert.equal(a.state.question,b.state.question)
    assert.equal(a.state.choices.length,4)
    assert.deepEqual(a.state.choices,c.state.choices)
    assert.ok(a.state.deadline-a.state.now>=questionSeconds*1000-200)
    assert.ok(a.state.deadline-a.state.now<=questionSeconds*1000)
    assert.equal(a.state.result,null)
    assert.equal(Object.hasOwn(a.state,'answer'),false)
    const [x,operator,y]=a.state.question.split(' ')
    const answer=operator==='+'?Number(x)+Number(y):Number(x)-Number(y)
    const roundId=a.state.roundId
    const wrong=a.state.choices.find(choice=>choice!==answer)
    assert.equal((await a.send('match:answer',{roundId,answer:99999})).ok,false)
    assert.deepEqual((await a.send('match:answer',{roundId,answer,score:99999})).data,{correct:true})
    assert.equal((await a.send('match:answer',{roundId,answer})).ok,false)
    await wait(()=>b.state.players.find(p=>p.uid===a.uid).answered)
    if(round===1){
      assert.equal(b.state.players.find(p=>p.uid===a.uid).score,1)
      const restored=await connect(b.token)
      await wait(()=>restored.state?.roundId===roundId)
      assert.deepEqual(restored.state.players,b.state.players)
      restored.socket.disconnect()
    }
    if(round<5) assert.deepEqual((await b.send('match:answer',{roundId,answer:wrong})).data,{correct:false})
    if(round===2) {
      assert.equal((await c.send('match:forfeit')).ok,true)
      await wait(()=>a.state.players.find(p=>p.uid===c.uid).forfeited)
      assert.notEqual(a.state.phase,'results')
    }
    if(round===1) assert.equal((await c.send('match:answer',{roundId,answer:wrong})).data.correct,false)
  }
  await wait(()=>[a,b,c].every(p=>p.state?.result))
  assert.deepEqual(a.state.result,b.state.result)
  assert.deepEqual(a.state.result,c.state.result)
  assert.equal(a.state.result.winnerId,a.uid)
  assert.equal(a.state.result.players[0].correct,5)
  assert.equal(a.state.result.players[0].score,5)
  assert.equal(a.state.result.players.find(p=>p.uid===b.uid).expired,1)
  const matches=await (await req('/games/history',a.token)).json()
  assert.equal(matches.length,1)
  assert.equal(matches[0].gameId,a.state.result.gameId)
  const review=matches[0].review
  assert.equal(review.length,5)
  assert.equal(review[0].responses.length,3)
  assert.ok(review.every(round=>round.choices.includes(round.answer)))
  const detail='/games/history/'+matches[0].gameId
  assert.deepEqual((await (await req(detail,c.token)).json()).review,review)
  assert.equal((await req(detail,extra.token)).status,404)
  const ranks=await (await req('/leaderboard/points',b.token)).json()
  assert.equal(ranks[0].uid,a.uid)
  assert.equal(ranks[0].wins,1)
  assert.equal(ranks[0].coins,4)
  assert.equal(ranks[0].bestScore,5)
  await Promise.all([a,b,c].map(p=>p.send('match:rematch')))
  await wait(()=>[a,b,c].every(p=>p.state?.phase==='lobby'))
  assert.equal(a.state.players.find(p=>p.uid===a.uid).coins,4)
  assert.ok(a.state.players.every(p=>p.score===0&&!p.ready))
  assert.deepEqual(a.state.players.map(p=>p.uid).sort(),[a.uid,b.uid,c.uid].sort())
  await Promise.all([a,b,c].map(p=>p.send('room:ready',{ready:true})))
  assert.equal((await a.send('match:start')).ok,true)
  const settled=once(b.socket,'match:saved')
  await b.send('match:forfeit')
  await c.send('match:forfeit')
  await settled
  assert.equal((await (await req('/users/me',a.token)).json()).coins,6)
  const empty=await (await req('/users/me',b.token)).json()
  assert.equal(empty.coins,0)
  assert.equal(empty.peakCoins,2)
  assert.ok(empty.refillAt>Date.now())
  assert.equal((await b.send('match:rematch')).ok,false)
})
