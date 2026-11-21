import { applicationDefault, initializeApp } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'
import { getFirestore } from 'firebase-admin/firestore'
import { randomUUID } from 'node:crypto'
import { coinBalance, settleCoins } from './coins.js'

export const local = process.env.MATHCLASH_LOCAL === '1'
if (local && process.env.NODE_ENV === 'production') throw new Error('Local mode cannot run in production')
const app = local ? null : initializeApp({ credential: applicationDefault(), projectId: process.env.FIREBASE_PROJECT_ID })
const db = app && getFirestore(app)
const users = new Map(), games = new Map(), sessions = new Map()
export function localLogin(name) {
  const uid = randomUUID(), token = randomUUID()
  sessions.set(token, { uid, name })
  return token
}
export async function identity(token) {
  if (!token) throw new Error('Sign in to continue')
  const user = local ? sessions.get(token) : await getAuth(app).verifyIdToken(token)
  if (!user) throw new Error('Invalid session')
  return user
}
const initial = u => ({
  uid: u.uid, username: ('player-' + u.uid).slice(0, 15), displayName: u.name || 'Player',
  email: u.email || '', photoURL: u.picture || '', bio: '', createdAt: new Date().toISOString(),
  gamesPlayed: 0, wins: 0, losses: 0, bestScore: 0, averageAccuracy: 0,
  ...coinBalance({}), peakCoins:coinBalance({}).coins
})
export async function profile(user) {
  if (local) {
    if (!users.has(user.uid)) users.set(user.uid, initial(user))
    const current=users.get(user.uid)
    const balance=coinBalance(current)
    return Object.assign(current,balance,{peakCoins:Math.max(current.peakCoins??0,balance.coins)})
  }
  const ref = db.collection('users').doc(user.uid)
  const snapshot = await ref.get()
  if (snapshot.exists) {
    const current=snapshot.data(), balance=coinBalance(current)
    if(current.coins===balance.coins && current.peakCoins>=balance.coins) return current
  }
  return db.runTransaction(async tx => {
    const current = await tx.get(ref)
    if (current.exists) {
      const data=current.data(), balance=coinBalance(data)
      let peakCoins=Math.max(data.peakCoins??0,balance.coins)
      if(data.peakCoins===undefined) {
        const matches=db.collection('games').where('playerIds','array-contains',user.uid).select('players')
        const previous=await tx.get(matches)
        peakCoins=highestSavedCoins(previous,user.uid,peakCoins)
      }
      if(data.coins!==balance.coins || data.peakCoins!==peakCoins) tx.update(ref,{...balance,peakCoins})
      return {...data,...balance,peakCoins}
    }
    const data = initial(user)
    tx.create(ref, data)
    return data
  })
}
export async function updateProfile(user, patch) {
  await profile(user)
  if (local) Object.assign(users.get(user.uid), patch)
  else await db.collection('users').doc(user.uid).update(patch)
  return profile(user)
}
export function publicUser(user) {
  if (!user) return null
  const {uid,username,displayName,photoURL,gamesPlayed,wins,bestScore}=user
  return {uid,username,displayName,photoURL,gamesPlayed,wins,bestScore,coins:coinBalance(user).coins}
}
function highestSavedCoins(matches,uid,peak) {
  return matches.docs.reduce((highest,match)=>{
    const standing=match.get('players').find(player=>player.uid===uid)
    return Math.max(highest,standing?.coinsAfter??0)
  },peak)
}
export async function findUser(uid) {
  const user=local ? users.get(uid) : (await db.collection('users').doc(uid).get()).data()
  if(!user) return null
  const {username,displayName,photoURL,bio='',createdAt}=user
  const {coins}=coinBalance(user)
  let peakCoins=Math.max(user.peakCoins??0,coins)
  if(!local && user.peakCoins===undefined) {
    const matches=await db.collection('games').where('playerIds','array-contains',uid).select('players').get()
    peakCoins=highestSavedCoins(matches,uid,peakCoins)
  }
  return {uid,username,displayName,photoURL,bio,createdAt,coins,peakCoins}
}
const withCorrectScores = game => ({
  ...game, players:game.players.map(p=>({...p,score:p.correct}))
})
export async function history(uid) {
  const rows = local ? [...games.values()].filter(g => g.playerIds.includes(uid)) :
    (await db.collection('games').where('playerIds', 'array-contains', uid).get()).docs.map(d => d.data())
  return rows.sort((a,b) => b.completedAt.localeCompare(a.completedAt)).map(withCorrectScores)
}
export async function findGame(id, uid) {
  const game = local ? games.get(id) : (await db.collection('games').doc(id).get()).data()
  return game?.playerIds.includes(uid) ? withCorrectScores(game) : null
}
export async function leaderboard(category) {
  if(!['overall','coins','wins','points','score'].includes(category)) return null
  const rows=local ? [...users.values()] : (await db.collection('users').get()).docs.map(d=>d.data())
  return rows.map(publicUser).sort((a,b)=>b.coins-a.coins || b.wins-a.wins || a.uid.localeCompare(b.uid))
    .slice(0,50).map(u=>({...u,winRate:u.gamesPlayed ? Math.round(100*u.wins/u.gamesPlayed) : 0}))
}
function accumulate(u, g, result) {
  const balance=settleCoins(u,result.coinChange,g.completedAt)
  return { gamesPlayed:u.gamesPlayed+1, wins:u.wins+Number(g.winnerId===u.uid),
    losses:u.losses+Number(Boolean(g.winnerId && g.winnerId!==u.uid)), ...balance,
    peakCoins:Math.max(u.peakCoins??0,u.coins??0,balance.coins),
    bestScore:Math.max(u.bestScore,result.correct), averageAccuracy:(u.averageAccuracy*u.gamesPlayed+result.accuracy)/(u.gamesPlayed+1) }
}
export async function saveMatch(g) {
  if (local) {
    if (games.has(g.gameId)) return
    for (const p of g.players) Object.assign(users.get(p.uid), accumulate(users.get(p.uid),g,p))
    games.set(g.gameId,g)
    return
  }
  const ref = db.collection('games').doc(g.gameId)
  await db.runTransaction(async tx => {
    if ((await tx.get(ref)).exists) return
    const refs = g.players.map(p => db.collection('users').doc(p.uid))
    const snapshots = await tx.getAll(...refs)
    snapshots.forEach((s,i) => tx.update(refs[i],accumulate(s.data(),g,g.players[i])))
    tx.create(ref,g)
  })
}
