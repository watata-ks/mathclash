import { randomInt, randomUUID } from 'node:crypto'
import { profile, saveMatch } from './store.js'
import { question } from './questions.js'

const fail = (message, status=409) => { throw Object.assign(new Error(message), {status}) }
const channel = r => 'room:'+r.code
const own = uid => 'user:'+uid
export function arena(io) {
  const rooms = new Map(), active = new Map(), sockets = new Map(), disconnectTimers = new Map()
  const unsettled = new Set()
  const options = { difficulty:['easy','medium','hard'], rounds:[5,10,15] }
  const defaults = {difficulty:'medium',rounds:10,questionSeconds:10,maxPlayers:2}
  const playing = p => !p.forfeited
  const find = code => rooms.get(String(code).trim().toUpperCase()) || fail('Room not found',404)
  const membership = uid => active.get(uid) || fail('Join a room first',404)
  const player = (r,uid) => r.players.find(p=>p.uid===uid) || fail('You are not in this room',403)
  const stats = () => ({correct:0,incorrect:0,expired:0,streak:0,bestStreak:0,responseMs:0,answered:false,forfeited:false})
  function snapshot(r) {
    return { code:r.code, hostId:r.hostId, settings:r.settings, quick:r.quick, phase:r.phase,
      round:r.round, question:r.question?.prompt ?? null, choices:r.question?.choices ?? [], roundId:r.roundId ?? null,
      deadline:r.deadline ?? null, now:Date.now(), result:r.result ?? null,
      rematch:[...r.rematch], players:r.players.map(p=>({...p,score:p.correct,online:Boolean(sockets.get(p.uid)?.size)})) }
  }
  function broadcast(r) { io.to(channel(r)).emit('room:state',snapshot(r)) }
  function attach(r,uid) { for(const socket of sockets.get(uid) || []) socket.join(channel(r)) }
  function create(user, settings=defaults, quick=false) {
    const existing = active.get(user.uid)
    if(existing) {
      if(existing.phase==='results') leave(user.uid)
      else fail('Leave your current room first')
    }
    const config = {}
    for (const [key, allowed] of Object.entries(options)) {
      const value = settings?.[key] ?? defaults[key]
      if(!allowed.includes(value)) fail('Invalid '+key,400)
      config[key]=value
    }
    config.questionSeconds=settings?.questionSeconds ?? defaults.questionSeconds
    if(!Number.isInteger(config.questionSeconds) || config.questionSeconds<1 || config.questionSeconds>180) fail('Question duration must be between 1 and 180 seconds',400)
    config.maxPlayers=settings?.maxPlayers ?? defaults.maxPlayers
    if(!Number.isInteger(config.maxPlayers) || config.maxPlayers<2 || config.maxPlayers>12) fail('Maximum players must be between 2 and 12',400)
    let code
    do { code=randomInt(36**5,36**6).toString(36).toUpperCase() } while(rooms.has(code))
    const r={code,hostId:user.uid,settings:config,quick,phase:'lobby',round:0,players:[],rematch:new Set()}
    rooms.set(code,r)
    add(r,user)
    return snapshot(r)
  }
  function add(r,user) {
    r.players.push({uid:user.uid,username:user.username,displayName:user.displayName,photoURL:user.photoURL,coins:user.coins,ready:false,...stats()})
    active.set(user.uid,r)
    attach(r,user.uid)
    broadcast(r)
  }
  function join(user,code) {
    const r=find(code), existing=active.get(user.uid)
    if(existing===r) return snapshot(r)
    if(r.phase!=='lobby') fail('This match has already started')
    if(r.players.length>=r.settings.maxPlayers) fail('Room is full')
    if(existing?.phase==='results') leave(user.uid)
    else if(existing) fail('Leave your current room first')
    add(r,user)
    return snapshot(r)
  }
  function quick(user) {
    const r=[...rooms.values()].find(r=>r.quick && r.phase==='lobby' && r.players.length===1 && r.hostId!==user.uid && sockets.get(r.hostId)?.size)
    return r ? join(user,r.code) : create(user,defaults,true)
  }
  function schedule(r, at, fn) {
    clearTimeout(r.timer)
    r.timer=setTimeout(fn,Math.max(0,at-Date.now()))
    r.timer.unref()
  }
  async function start(r, uid) {
    if(r.hostId!==uid) fail('Only the host can start',403)
    const roster=[...r.players]
    const canStart=()=>r.phase==='lobby' && r.hostId===uid && roster.length>=2 && r.players.length===roster.length &&
      roster.every((p,i)=>r.players[i]===p && active.get(p.uid)===r && p.ready && sockets.get(p.uid)?.size)
    if(!canStart()) fail('At least two players are required and everyone must be connected and ready')
    if(roster.some(p=>unsettled.has(p.uid))) fail('A player is still waiting for a previous match to settle')
    const balances=await Promise.all(roster.map(p=>profile({uid:p.uid})))
    if(!canStart()) fail('The lobby changed. Try starting again.')
    if(roster.some(p=>unsettled.has(p.uid))) fail('A player is still waiting for a previous match to settle')
    const empty=balances.findIndex(p=>p.coins===0)
    if(empty!==-1) fail(roster[empty].displayName+' has no coins and must wait for a refill')
    roster.forEach((p,i)=>{p.coinsAtStart=balances[i].coins;unsettled.add(p.uid)})
    r.phase='countdown'
    r.gameId=randomUUID()
    r.round=0
    r.used=new Set()
    r.review=[]
    r.deadline=Date.now()+3000
    r.started=r.deadline
    schedule(r,r.deadline,()=>next(r))
    broadcast(r)
  }
  function next(r) {
    if(r.round>=r.settings.rounds) return finish(r)
    r.phase='playing'
    r.round++
    r.roundId=randomUUID()
    r.question=question(r.settings.difficulty,r.used)
    r.review.push({round:r.round,...r.question,responses:[]})
    r.opened=Date.now()
    r.deadline=r.opened+r.settings.questionSeconds*1000
    r.players.forEach(p=>p.answered=false)
    schedule(r,r.deadline,()=>closeRound(r))
    io.to(channel(r)).emit('match:question',{round:r.round, id:r.roundId,prompt:r.question.prompt,choices:r.question.choices})
    broadcast(r)
  }
  function closeRound(r) {
    if(r.phase!=='playing') return
    expireAnswers(r)
    r.phase='between'
    r.question=null
    r.deadline=Date.now()+650
    io.to(channel(r)).emit('match:round-complete',{round:r.round})
    if(r.round===r.settings.rounds) return finish(r)
    schedule(r,r.deadline,()=>next(r))
    broadcast(r)
  }
  function expireAnswers(r) {
    for(const p of r.players.filter(playing)) if(!p.answered) {p.expired++;p.incorrect++;p.streak=0}
  }
  function answer(r,uid,input) {
    const p=player(r,uid), now=Date.now()
    if(r.phase!=='playing' || now>=r.deadline || input?.roundId!==r.roundId) fail('This question has expired')
    if(p.forfeited) fail('You forfeited this match')
    if(p.answered) fail('Answer already submitted')
    if(!r.question.choices.includes(input.answer)) fail('Select one of the available choices',400)
    const correct=input.answer===r.question.answer, elapsed=now-r.opened
    p.answered=true
    p.responseMs+=elapsed
    r.review.at(-1).responses.push({uid,answer:input.answer})
    if(correct) {
      p.correct++; p.streak++; p.bestStreak=Math.max(p.bestStreak,p.streak)
    } else {p.incorrect++;p.streak=0}
    broadcast(r)
    if(r.players.filter(playing).every(p=>p.answered)) closeRound(r)
    return {correct}
  }
  function forfeit(r,uid) {
    if(!['playing','between','countdown'].includes(r.phase)) fail('No match in progress')
    const p=player(r,uid)
    if(p.forfeited) return
    p.forfeited=true
    if(r.players.filter(playing).length<=1) return finish(r)
    if(r.phase==='playing' && r.players.filter(playing).every(p=>p.answered)) return closeRound(r)
    broadcast(r)
  }
  function finish(r) {
    if(!['playing','between','countdown'].includes(r.phase)) return
    clearTimeout(r.timer)
    if(r.phase==='playing') expireAnswers(r)
    const players=r.players.map(p=>{
      const total=p.correct+p.incorrect, submitted=total-p.expired
      return {uid:p.uid,username:p.username,displayName:p.displayName,photoURL:p.photoURL,score:p.correct,correct:p.correct,
        incorrect:p.incorrect,expired:p.expired,accuracy:total?Math.round(100*p.correct/total):0,
        averageResponseMs:submitted?Math.round(p.responseMs/submitted):0,bestStreak:p.bestStreak,forfeited:p.forfeited}
    })
    players.sort((a,b)=>Number(a.forfeited)-Number(b.forfeited)||b.score-a.score)
    const [first,second]=players.filter(playing)
    const winnerId=first && first.score!==second?.score ? first.uid : null
    players.forEach(p=>{
      p.coinChange=winnerId ? (p.uid===winnerId ? players.length-1 : -1) : 0
      p.coinsAfter=player(r,p.uid).coinsAtStart+p.coinChange
    })
    const result={gameId:r.gameId,playerIds:players.map(p=>p.uid),players,winnerId,review:r.review,
      difficulty:r.settings.difficulty,rounds:r.settings.rounds,roundsPlayed:r.round,status:'completed',
      duration:Math.max(0,Date.now()-r.started),completedAt:new Date().toISOString()}
    Object.assign(r,{phase:'results',question:null,deadline:null,result,settled:false,finishedAt:Date.now()})
    broadcast(r)
    io.to(channel(r)).emit('match:complete',result)
    persist(r,result,0)
  }
  async function persist(r,result,attempt) {
    try {
      await saveMatch(result)
      r.settled=true
      for(const uid of result.playerIds) {
        unsettled.delete(uid)
        io.to(own(uid)).emit('match:saved',result.gameId)
      }
    }
    catch(error) {
      console.error('Match persistence failed',result.gameId,error)
      const delay=Math.min(60000,1000*2**Math.min(attempt,6))
      setTimeout(()=>persist(r,result,attempt+1),delay).unref()
    }
  }
  function leave(uid) {
    const r=membership(uid)
    if(['playing','between','countdown'].includes(r.phase)) forfeit(r,uid)
    active.delete(uid)
    for(const socket of sockets.get(uid) || []) socket.leave(channel(r))
    io.to(own(uid)).emit('room:state',null)
    if(r.phase==='lobby') {
      r.players=r.players.filter(p=>p.uid!==uid)
      if(r.players.length && r.hostId===uid) r.hostId=r.players[0].uid
    }
    r.rematch.delete(uid)
    if(!r.players.some(p=>active.get(p.uid)===r)) rooms.delete(r.code)
    else broadcast(r)
  }
  function rematch(r,uid) {
    if(r.phase!=='results') fail('The match has not ended')
    if(!r.settled) fail('Waiting for match coins to settle')
    const returning=r.players.filter(p=>active.get(p.uid)===r && sockets.get(p.uid)?.size &&
      r.result.players.some(result=>result.uid===p.uid && result.coinsAfter>0))
    if(!returning.some(p=>p.uid===uid)) fail('You need a coin to rematch')
    if(r.phase!=='results' || returning.length<2) fail('At least two connected players are required')
    r.rematch.add(uid)
    if(returning.every(p=>r.rematch.has(p.uid))) {
      for(const p of r.players) if(active.get(p.uid)===r && !returning.includes(p)) leave(p.uid)
      r.players=returning
      r.players.forEach(p=>Object.assign(p,stats(),{
        ready:false,coins:r.result.players.find(result=>result.uid===p.uid).coinsAfter
      }))
      if(!r.players.some(p=>p.uid===r.hostId)) r.hostId=r.players[0].uid
      Object.assign(r,{phase:'lobby',round:0,roundId:null,result:null,finishedAt:null})
      r.rematch.clear()
    }
    broadcast(r)
  }
  function wire(socket,user) {
    const uid=user.uid
    clearTimeout(disconnectTimers.get(uid))
    disconnectTimers.delete(uid)
    if(!sockets.has(uid)) sockets.set(uid,new Set())
    sockets.get(uid).add(socket)
    socket.join(own(uid))
    const r=active.get(uid)
    if(r) {attach(r,uid);broadcast(r)}
    const events={
      'room:create':async input=>create(await profile({uid}),input),
      'room:join':async input=>join(await profile({uid}),input?.code),
      'room:quick':async()=>quick(await profile({uid})), 'room:leave':()=>leave(uid),
      'room:ready':input=>{const r=membership(uid); if(r.phase!=='lobby') fail('The lobby is closed'); if(typeof input?.ready!=='boolean') fail('Invalid ready state',400);player(r,uid).ready=input.ready;broadcast(r)},
      'match:start':()=>start(membership(uid),uid),
      'match:forfeit':()=>forfeit(membership(uid),uid),
      'match:answer':input=>answer(membership(uid),uid,input),
      'match:rematch':()=>rematch(membership(uid),uid)
    }
    let bucket=Date.now(), count=0
    for(const [event, act] of Object.entries(events)) socket.on(event,async(input,ack)=>{
      if(typeof ack!=='function') return
      if(Date.now()-bucket>=1000){bucket=Date.now();count=0}
      if(++count>15) return ack({ok:false,error:'Too many requests'})
      try {ack({ok:true,data:await act(input)})}
      catch(error){if(!error.status) console.error(error);ack({ok:false,error:error.status?error.message:'Something went wrong'})}
    })
    socket.on('disconnect',()=>{
      const group=sockets.get(uid)
      group.delete(socket)
      if(group.size) return
      sockets.delete(uid)
      const r=active.get(uid)
      if(!r) return
      broadcast(r)
      disconnectTimers.set(uid,setTimeout(()=>{
        disconnectTimers.delete(uid)
        if(!sockets.has(uid) && active.get(uid)===r && r.phase!=='results') leave(uid)
      },30000).unref())
    })
  }
  const expiry=setInterval(()=>{
    for(const r of rooms.values()) if(r.finishedAt && Date.now()-r.finishedAt>900000) {
      for(const p of r.players) if(active.get(p.uid)===r) leave(p.uid)
    }
  },60000)
  expiry.unref()
  return {create,join,wire,info:(uid,code)=>{const r=find(code);player(r,uid);return snapshot(r)}}
}
