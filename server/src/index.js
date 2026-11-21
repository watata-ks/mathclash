import express from 'express'
import { rateLimit } from 'express-rate-limit'
import { createServer } from 'node:http'
import { Server } from 'socket.io'
import { fileURLToPath } from 'node:url'
import { arena } from './arena.js'
import { local, localLogin, identity, profile, updateProfile, findUser, history, findGame, leaderboard } from './store.js'

const app=express(), server=createServer(app)
const port=Number(process.env.PORT || 3001)
const origin=new URL(process.env.CLIENT_URL || 'http://localhost:5173').origin
const io=new Server(server,{maxHttpBufferSize:4096,allowRequest:(req,cb)=>{
  const sameHost=req.headers.origin === 'http://'+req.headers.host || req.headers.origin === 'https://'+req.headers.host
  cb(null,!req.headers.origin || req.headers.origin===origin || sameHost)
},cors:{origin}})
const rooms=arena(io)
app.disable('x-powered-by')
app.use('/api',express.json({limit:'8kb'}),rateLimit({windowMs:60000,limit:180,handler:(_req,res)=>res.status(429).json({error:'Too many requests'})}))
const problem=(res,status,error)=>res.status(status).json({error})
const validId=id=>id && id.length<=128 && !['.','..'].includes(id) && !id.includes('/')
app.get('/api/health',(_req,res)=>res.json({ok:true,local}))
if(local) app.post('/api/local/login',rateLimit({windowMs:60000,limit:20}), (req,res)=>{
  const name=typeof req.body?.name==='string'?req.body.name.trim():''
  if(name.length<2 || name.length>40) return problem(res,400,'Enter a display name between 2 and 40 characters')
  res.json({token:localLogin(name)})
})
app.use('/api',async(req,res,next)=>{
  try {req.user=await identity(req.headers.authorization?.match(/^Bearer (.+)$/i)?.[1]);next()}
  catch {problem(res,401,'Sign in to continue')}
})
app.get('/api/users/me',async(req,res)=>res.json(await profile(req.user)))
app.put('/api/users/me',async(req,res)=>{
  const {username,displayName,bio}=req.body || {}
  if(typeof username!=='string' || !/^[\w-]{3,24}$/.test(username) ||
     typeof displayName!=='string' || !displayName.trim() || displayName.trim().length>40 ||
     (bio!==undefined && (typeof bio!=='string' || bio.length>280))) return problem(res,400,'Check your profile fields')
  const updated=await updateProfile(req.user,{username,displayName:displayName.trim(),...(bio===undefined?{}:{bio:bio.trim()})})
  for(const id of io.sockets.adapter.rooms.get('user:'+req.user.uid) || []) io.sockets.sockets.get(id).player=updated
  res.json(updated)
})
app.get('/api/users/:uid',async(req,res)=>{
  if(!validId(req.params.uid)) return problem(res,400,'Invalid user ID')
  const user=await findUser(req.params.uid)
  return user?res.json(user):problem(res,404,'Player not found')
})
app.get('/api/games/history',async(req,res)=>res.json(await history(req.user.uid)))
app.get('/api/games/history/:id',async(req,res)=>{
  if(!validId(req.params.id)) return problem(res,400,'Invalid match ID')
  const game=await findGame(req.params.id,req.user.uid)
  return game?res.json(game):problem(res,404,'Match not found')
})
app.get('/api/games/stats',async(req,res)=>res.json({profile:await profile(req.user),matches:await history(req.user.uid)}))
for(const route of ['/api/leaderboard','/api/leaderboard/:category']) app.get(route,async(req,res)=>{
  const rows=await leaderboard(req.params.category || 'overall')
  return rows?res.json(rows):problem(res,400,'Unknown ranking category')
})
app.post('/api/rooms',async(req,res)=>res.status(201).json(rooms.create(await profile(req.user),req.body)))
app.post('/api/rooms/:code/join',async(req,res)=>res.json(rooms.join(await profile(req.user),req.params.code)))
app.get('/api/rooms/:code',(req,res)=>res.json(rooms.info(req.user.uid,req.params.code)))
app.use('/api',(_req,res)=>problem(res,404,'Endpoint not found'))
const dist=fileURLToPath(new URL('../../client/dist/',import.meta.url))
app.use(express.static(dist))
app.get('/{*path}',(_req,res)=>res.sendFile('index.html',{root:dist}))
app.use((error,_req,res,_next)=>{
  const status=error.status || 500
  if(status>=500) console.error(error)
  problem(res,status,status>=500?'Server request failed':error.message)
})
io.use(async(socket,next)=>{
  try {socket.player=await profile(await identity(socket.handshake.auth.token));next()}
  catch {next(new Error('Unable to authenticate multiplayer connection'))}
})
io.on('connection',socket=>rooms.wire(socket,socket.player))
server.listen(port,process.env.HOST || '127.0.0.1',()=>console.log('MathClash listening on port '+server.address().port))
