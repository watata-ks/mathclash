import { randomInt } from 'node:crypto'
const n = (a,b) => randomInt(a,b+1)
export function question(level, used) {
  for (;;) {
    const a = n(1,level==='easy'?20:35), b = n(1,level==='easy'?20:15), c = n(2,12)
    const options = level==='easy' ? [[a+' + '+b,a+b],[Math.max(a,b)+' − '+Math.min(a,b),Math.abs(a-b)]] :
      level==='medium' ? [[a+' + '+b,a+b],[a+' × '+b,a*b],[a*b+' ÷ '+b,a],[a+' − '+b,a-b]] :
      [['('+a+' + '+b+') × '+c,(a+b)*c],[a+' + '+b+' × '+c,a+b*c],['('+a*c+' ÷ '+c+') − '+b,a-b]]
    const [prompt,answer] = options[n(0,options.length-1)]
    if (!used.has(prompt)) {
      used.add(prompt)
      const choices = new Set([answer])
      while (choices.size < 4) {
        const choice = answer + n(-12,12)
        if (level !== 'easy' || choice >= 0) choices.add(choice)
      }
      const shuffled = [...choices]
      for (let i = shuffled.length - 1; i > 0; i--) {
        const j = n(0,i)
        ;[shuffled[i],shuffled[j]] = [shuffled[j],shuffled[i]]
      }
      return {prompt,answer,choices:shuffled}
    }
  }
}
