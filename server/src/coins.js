const REFILL_MS = 24 * 60 * 60 * 1000
const STARTING_COINS = 2

export function coinBalance(user, now=Date.now()) {
  if(user.coins===undefined) return {coins:STARTING_COINS,refillAt:null}
  if(user.coins===0 && Number.isFinite(user.refillAt) && user.refillAt<=now) return {coins:STARTING_COINS,refillAt:null}
  return {coins:user.coins,refillAt:user.refillAt??null}
}

export function settleCoins(user, delta, completedAt) {
  const now=Date.parse(completedAt)
  const balance=coinBalance(user,now)
  if(delta===0) return balance
  const coins=balance.coins+delta
  if(coins<0) throw new Error('Insufficient coins for saved match')
  return {coins,refillAt:coins===0?now+REFILL_MS:null}
}
