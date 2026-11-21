import React,{useState,useEffect} from 'react'
import {createRoot} from 'react-dom/client'
import {BrowserRouter,Routes,Route,Link,NavLink,Navigate,Outlet,useLocation,useNavigate,useParams} from 'react-router-dom'
import {createUserWithEmailAndPassword,signInWithEmailAndPassword,signInWithPopup,sendPasswordResetEmail,GoogleAuthProvider,updateProfile,sendEmailVerification} from 'firebase/auth'
import {Swords,Zap,Trophy,History,UserRound,Settings,LayoutDashboard,Plus,KeyRound,Target,Timer,Flame,LogOut,Wifi,WifiOff,Copy,Crown,Activity,Check,RefreshCw,Coins,Shield,Medal,Gem,WandSparkles,ChartNoAxesColumnIncreasing} from 'lucide-react'
import {Session,useSession,useData,auth,api,local,googleEnabled} from './session'
import './style.css'

const title=s=>s ? s[0].toUpperCase()+s.slice(1) : ''
const number=n=>Number(n||0).toLocaleString()
const date=s=>new Date(s).toLocaleDateString()
const DASHBOARD_PREVIEW_LIMIT=4
const signed=n=>n>0?'+'+n:String(n)
const ranks=[
  {min:0,name:'Unranked',style:'unranked',icon:Shield},
  {min:5,name:'Mathematical Warrior',style:'warrior',icon:Swords},
  {min:10,name:'Mathematical Elite',style:'elite',icon:Medal},
  {min:15,name:'Mathematical Master',style:'master',icon:Gem},
  {min:25,name:'Mathematical Legend',style:'legend',icon:Crown},
  {min:35,name:'Mathematical Wizard',style:'wizard',icon:WandSparkles}
]
function RankBadge({coins,showName=false,large=false}){
  const rank=ranks.findLast(rank=>coins>=rank.min) || ranks[0]
  const Icon=rank.icon
  return <span className={large?'rank-badge rank-badge-large':'rank-badge'}>
    <span className={'rank-emblem '+rank.style} role="img" aria-label={rank.name} title={rank.name}><Icon size={large?59:19} aria-hidden="true"/></span>
    {showName&&<span aria-hidden="true">{rank.name}</span>}
  </span>
}
function CoinRefill({user}){
  return user.coins===0&&user.refillAt?<p className="notice" role="status">You have 0 coins. Play again after your 2-coin refill on {new Date(user.refillAt).toLocaleString()}.</p>:null
}
function Brand(){return <Link className="brand" to="/"><span className="brand-mark"><Swords size={21}/></span>Math<span>Clash</span></Link>}
function Avatar({player,size=40}){
  const [failed,setFailed]=useState(false)
  useEffect(()=>setFailed(false),[player?.photoURL])
  return <span className="avatar" style={{width:size,height:size}}>{player?.photoURL&&!failed?<img src={player.photoURL} alt="" onError={()=>setFailed(true)}/>:player?.displayName?.slice(0,2).toUpperCase() || '•'}</span>
}
function Notice({children}){return children?<p className="notice" role="alert">{children}</p>:null}
function GoogleLogo(){
  return <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true" focusable="false">
    <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5Z"/>
    <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.25 5.48-4.77 7.18l7.73 6C44.41 38.03 46.98 31.88 46.98 24.55Z"/>
    <path fill="#FBBC05" d="M10.53 28.59a14.4 14.4 0 0 1 0-9.18l-7.98-6.19a24 24 0 0 0 0 21.56Z"/>
    <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.9-5.8l-7.73-6c-2.15 1.45-4.92 2.3-8.17 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.5 42.62 14.62 48 24 48Z"/>
  </svg>
}
function Landing(){
  const {identity}=useSession()
  return <div className="landing"><header><Brand/><nav aria-label="Account">{identity?<Link to="/dashboard">Dashboard</Link>:<Link to="/login">Sign in</Link>}</nav></header>
    <main className="landing-main"><div><span className="eyebrow"><Zap size={15}/> LIVE MULTIPLAYER MATH</span><h1>Think fast.<br/><em>Clash harder.</em></h1><p>Compete in timed mental math battles. Invite friends, build your streak, and climb the ranks.</p><div className="actions">
      {identity?<><Link className="button primary" to="/play"><Swords size={18}/> Enter the arena</Link><Link className="button secondary" to="/join"><KeyRound size={17}/> Join a room</Link></>:<><Link className="button primary" to="/register" state={{next:'/play'}}><Swords size={18}/> Create an account</Link><Link className="button secondary" to="/login" state={{next:'/play'}}>Sign in to play</Link></>}
    </div></div>
    <div className="hero-art" aria-hidden="true"><div className="orbit orbit-a"/><div className="orbit orbit-b"/><span className="symbol sym-one">÷</span><span className="symbol sym-two">+</span><span className="symbol sym-three">×</span><div className="versus">VS</div></div></main>
    <div className="feature-strip"><span><Swords/> Live battles for up to 12 players</span><span><Coins/> Win coins from opponents</span><span><Trophy/> Global rankings</span></div></div>
}
function AuthPage({mode}){
  const {identity,signLocal}=useSession()
  const {state}=useLocation()
  const [error,setError]=useState(''),[status,setStatus]=useState(''),[busy,setBusy]=useState(false)
  const register=mode==='register', reset=mode==='reset'
  if(identity) return <Navigate to={state?.next || '/dashboard'} replace/>
  async function run(action){setBusy(true);setError('');setStatus('');try{await action()}catch(e){setError(e.message)}finally{setBusy(false)}}
  function submit(e){
    e.preventDefault()
    const data=new FormData(e.currentTarget)
    run(async()=>{
      if(local) return signLocal((await api('/local/login',null,'POST',{name:data.get('name')})).token)
      if(!auth) throw new Error('Firebase is not configured. See the MathClash README.')
      const email=data.get('email'),password=data.get('password')
      if(reset){await sendPasswordResetEmail(auth,email);setStatus('If the address has an account, a reset link will arrive by email.');return}
      if(register){
        const result=await createUserWithEmailAndPassword(auth,email,password)
        await updateProfile(result.user,{displayName:data.get('name')})
        const token=await result.user.getIdToken(true)
        const current=await api('/users/me',token)
        await api('/users/me',token,'PUT',{username:current.username,displayName:data.get('name')})
      } else await signInWithEmailAndPassword(auth,email,password)
    })
  }
  const showGoogle=!local&&!reset&&googleEnabled&&auth
  const heading=local?'Enter the arena':reset?'Reset your password':register?'Create your account':'Welcome back'
  return <main className="auth-page">
    <div className="auth-shell">
      <section className="auth-showcase" aria-label="MathClash">
        <Brand/>
        <div className="auth-art" aria-hidden="true">
          <div className="auth-orbit auth-orbit-left"/><div className="auth-orbit auth-orbit-right"/>
          <span className="auth-symbol auth-symbol-plus">+</span><span className="auth-symbol auth-symbol-divide">÷</span>
          <span className="auth-symbol auth-symbol-times">×</span><Swords className="auth-swords" strokeWidth={1.25}/>
        </div>
        <div className="auth-showcase-copy">
          <span className="eyebrow"><Zap size={16}/> THE MENTAL MATH ARENA</span>
          <p>Fast math.<br/><em>Live battles.</em></p>
        </div>
      </section>
      <section className="auth-access" aria-labelledby="auth-heading">
        <header>
          <h1 id="auth-heading">{heading}</h1>
          <p className="muted">{local?'Choose a display name for your local session.':reset?'Enter your email to get a password reset link.':register?'Set up your player profile and join your first match.':'Sign in to play and view your match history.'}</p>
        </header>
        {showGoogle&&<><button className="auth-google" type="button" disabled={busy} onClick={()=>run(()=>signInWithPopup(auth,new GoogleAuthProvider()))}><span className="auth-google-mark"><GoogleLogo/></span> Continue with Google</button><div className="auth-divider">or use email</div></>}
        <form className="auth-fields" onSubmit={submit} aria-busy={busy}>
          {(local||register)&&<label>Display name<input name="name" required minLength="2" maxLength="40" autoComplete="nickname" placeholder="Your player name"/></label>}
          {!local&&<><label>Email<input name="email" type="email" required autoComplete="email" placeholder="you@example.com"/></label>
            {!reset&&<div className="auth-password"><label>Password<input name="password" type="password" required minLength={register?6:undefined} autoComplete={register?'new-password':'current-password'} placeholder={register?'At least 6 characters':'Your password'}/></label>
              {!register&&<Link to="/reset" state={state}>Forgot password?</Link>}</div>}</>}
          <Notice>{error}</Notice>{status&&<p role="status">{status}</p>}
          <button className="primary" disabled={busy}>{busy?'Working…':local?'Play locally':reset?'Send reset link':register?'Create account with email':'Sign in'}</button>
        </form>
        {!local&&<p className="auth-switch">{reset?<Link to="/login" state={state}>Back to sign in</Link>:register?<>Already have an account? <Link to="/login" state={state}>Sign in</Link></>:<>New to MathClash? <Link to="/register" state={state}>Create an account</Link></>}</p>}
      </section>
    </div>
  </main>
}
const nav=[['/dashboard','Dashboard',LayoutDashboard],['/play','Play',Swords],['/leaderboard','Leaderboard',Trophy],['/history','History',History],['/stats','Statistics',Activity],['/profile','Profile',UserRound],['/settings','Settings',Settings]]
function Layout(){
  const {user,identity,loading,error,connected,logout,room}=useSession()
  const {pathname}=useLocation()
  if(loading) return <div className="center" role="status">Loading your arena…</div>
  if(!identity) return <Navigate to="/login" state={{next:pathname}} replace/>
  if(!user) return <div className="center"><Notice>{error}</Notice><button onClick={()=>location.reload()}>Retry</button><button onClick={logout}>Sign out</button></div>
  return <div className="app"><aside><Brand/><nav aria-label="Main navigation">{nav.map(([path,label,Icon])=><NavLink to={path} key={path}><Icon size={18}/>{label}</NavLink>)}</nav><button className="signout" onClick={logout}><LogOut size={18}/> Sign out</button></aside>
  <div className="workspace"><header className="topbar"><span className={connected?'online':'offline'}>{connected?<Wifi size={16}/>:<WifiOff size={16}/>} {connected?'Arena online':'Arena offline'}</span><div className="top-user"><span className="coin-pill"><Coins size={16} aria-hidden="true"/>{number(user.coins)} coins</span>{room&&<Link className="button secondary small" to="/arena">Current room</Link>}<Link to="/profile" aria-label="Profile"><Avatar player={user}/></Link></div></header><main className="content page-enter" key={pathname}><Outlet/></main></div></div>
}
function Heading({label,children}){return <header className="heading">{label&&<span className="eyebrow">{label}</span>}<h1>{children}</h1></header>}
function Metric({icon:Icon,label,value}){return <div className="panel metric"><span className="tile"><Icon size={18}/></span><div><span className="muted">{label}</span><strong>{value}</strong></div></div>}
function winRate(u){return u.gamesPlayed?Math.round(100*u.wins/u.gamesPlayed)+'%':'0%'}
function Dashboard(){
  const {user}=useSession()
  return <><Heading label="PLAYER DASHBOARD">Welcome back, {user.displayName}</Heading><section className="banner panel"><div><span className="eyebrow">THE MENTAL MATH ARENA</span><h2>Every second counts.</h2><p>Invite friends to a live math battle or find an opponent with Quick Play.</p><Link className="button primary" to="/play"><Swords size={18}/> Play</Link></div><Swords className="banner-art" aria-hidden="true"/></section>
  <div className="play-grid compact"><Link className="panel play-card" to="/create"><Plus/> Create room</Link><Link className="panel play-card" to="/join"><KeyRound/> Join room</Link><Quick/></div>
  <CoinRefill user={user}/>
  <div className="metric-grid"><div className="panel metric"><RankBadge coins={user.coins} showName/></div><Metric icon={Coins} label="Coins" value={number(user.coins)}/><Metric icon={Swords} label="Games played" value={user.gamesPlayed}/><Metric icon={Trophy} label="Wins / losses" value={user.wins+' / '+user.losses}/></div>
  <div className="split"><section className="panel section"><div className="section-head"><h2>Recent matches</h2><Link to="/history">View history</Link></div><HistoryList compact/></section><section className="panel section"><div className="section-head"><h2>Global leaderboard</h2><Link to="/leaderboard">View ranks</Link></div><RankTable compact/></section></div></>
}
function useAction(){
  const [error,setError]=useState(''),[pending,setPending]=useState(false)
  async function run(fn){setPending(true);setError('');try{await fn()}catch(e){setError(e.message)}finally{setPending(false)}}
  return {error,pending,run}
}
function Quick(){
  const {emit,user}=useSession(), navigate=useNavigate(), {error,pending,run}=useAction()
  return <div className="panel play-card quick"><button disabled={pending||user.coins===0} onClick={()=>run(async()=>{await emit('room:quick');navigate('/arena')})}><Zap/> {pending?'Searching…':'Quick play'}</button><Notice>{error}</Notice></div>
}
function Play(){const {user}=useSession();return <><Heading label="MULTIPLAYER">Enter the arena</Heading><CoinRefill user={user}/><div className="play-grid"><Link className="panel play-card" to="/create"><Plus/> Create room</Link><Link className="panel play-card" to="/join"><KeyRound/> Join room</Link><Quick/></div></>}
function RoomForm({create}){
  const {emit,user}=useSession(),navigate=useNavigate(),{error,pending,run}=useAction()
  return <><Heading label="MULTIPLAYER">{create?'Create a room':'Join a room'}</Heading><CoinRefill user={user}/><form className="panel form narrow" onSubmit={e=>{
    e.preventDefault()
    const d=new FormData(e.currentTarget)
    run(async()=>{await emit(create?'room:create':'room:join',create?{difficulty:d.get('difficulty'),rounds:Number(d.get('rounds')),questionSeconds:Number(d.get('questionSeconds')),maxPlayers:Number(d.get('maxPlayers'))}:{code:d.get('code')});navigate('/arena')})
  }}>{create?<><label>Difficulty<select name="difficulty" defaultValue="medium">{['easy','medium','hard'].map(d=><option key={d} value={d}>{title(d)}</option>)}</select></label><label>Rounds<select name="rounds" defaultValue="10">{[5,10,15].map(n=><option key={n}>{n}</option>)}</select></label><label>Duration per question (seconds)<input name="questionSeconds" type="number" min="1" max="180" step="1" defaultValue="10" required/></label><label>Maximum players<select name="maxPlayers" defaultValue="4">{Array.from({length:11},(_,i)=><option key={i+2} value={i+2}>{i+2} players</option>)}</select></label></>:<label>Room code<input name="code" autoFocus autoCapitalize="characters" required pattern="[A-Za-z0-9]{6}" maxLength="6" placeholder="ABC123"/></label>}
  <Notice>{error}</Notice><button className="primary" disabled={pending||user.coins===0}>{create?'Create room':'Join room'}</button></form></>
}
function useClock(room){
  const [now,setNow]=useState(Date.now())
  useEffect(()=>{const id=setInterval(()=>setNow(Date.now()),100);return ()=>clearInterval(id)},[])
  const seconds=end=>Math.max(0,Math.ceil((end-now-room.offset)/1000))
  return seconds(room.deadline)
}
function Arena(){
  const {room,connected}=useSession()
  if(!room) return <><Heading>Multiplayer arena</Heading><div className="panel section"><p>{connected?'You have no active room.':'Connecting to the arena…'}</p><Link className="button secondary" to="/play">Play options</Link></div></>
  if(room.phase==='lobby') return <Lobby room={room}/>
  if(room.phase==='results') return <Results game={room.result} room={room}/>
  return <Battle room={room}/>
}
function Lobby({room}){
  const {user,emit}=useSession(),navigate=useNavigate(),{error,pending,run}=useAction()
  const [copied,setCopied]=useState(false)
  const me=room.players.find(p=>p.uid===user.uid),host=room.hostId===user.uid
  return <><Heading label={room.quick?'QUICK PLAY':'MULTIPLAYER'}>Room lobby</Heading><div className="panel section lobby"><div className="section-head"><div><span className="muted">Room code</span><h2 className="code">{room.code}</h2></div><button className="secondary" onClick={()=>run(async()=>{await navigator.clipboard.writeText(room.code);setCopied(true)})}>{copied?<Check size={17}/>:<Copy size={17}/>} {copied?'Copied':'Copy code'}</button></div>
  <p className="muted">{title(room.settings.difficulty)} · {room.settings.rounds} rounds · {room.settings.questionSeconds}s per question</p>
  <h2>{room.players.length} / {room.settings.maxPlayers} players</h2>
  <div className="player-grid">{room.players.map(p=><div className="player lobby-player" key={p.uid}>
    <Avatar player={p}/><div><strong>{p.displayName} {p.uid===room.hostId&&<Crown size={15} aria-label="Host"/>}</strong><p className={p.online&&p.ready?'online':'muted'}>{!p.online?'Disconnected':p.ready?'Ready':'Not ready'}</p></div>
    <div className="lobby-rank"><RankBadge coins={p.coins} showName/></div>
  </div>)}</div>
  {room.players.length<2&&<p className="muted">Share the room code to invite another player.</p>}
  <Notice>{error}</Notice><div className="actions"><button className="primary" disabled={pending} onClick={()=>run(()=>emit('room:ready',{ready:!me?.ready}))}>{me?.ready?'Unready':'Ready up'}</button>{host&&<button className="secondary" disabled={pending||room.players.length<2||!room.players.every(p=>p.ready&&p.online)} onClick={()=>run(()=>emit('match:start'))}>Start match</button>}<button className="secondary" disabled={pending} onClick={()=>run(async()=>{await emit('room:leave');navigate('/play')})}>Leave room</button></div></div></>
}
function Battle({room}){
  const {user,emit}=useSession(),{error,pending,run}=useAction(),clock=useClock(room)
  const [feedback,setFeedback]=useState(null),[forfeit,setForfeit]=useState(false)
  const me=room.players.find(p=>p.uid===user.uid)
  const choices=Array.isArray(room.choices)?room.choices:[]
  return <><Heading label={title(room.settings.difficulty).toUpperCase()+' BATTLE'}>Round {room.round || 1} of {room.settings.rounds}</Heading>
  <section className="panel question"><div className="timers"><span><Timer size={17}/> {clock}s</span></div>
  <h2>{room.phase==='countdown'?clock||'Go!':room.question||'Round complete'}</h2>
  {room.phase==='playing'&&choices.length>0&&<div className="answer-choices" role="group" aria-label="Choose your answer">{choices.map((choice,i)=>
    <button className="secondary" key={choice} disabled={me?.answered||me?.forfeited||pending} onClick={()=>run(async()=>{
      const roundId=room.roundId
      setFeedback({...await emit('match:answer',{roundId,answer:choice}),roundId,choice})
    })}><span>{'ABCD'[i]}</span>{choice}</button>)}</div>}
  {room.phase==='playing'&&choices.length===0&&<Notice>The server did not send answer choices. Restart the MathClash backend and create a new room.</Notice>}
  {feedback&&feedback.roundId===room.roundId&&<p role="status" className={feedback.correct?'correct':'offline'}>{feedback.correct?'Correct':'Incorrect'} · You chose {feedback.choice}</p>}
  {me?.forfeited&&<p className="muted">You forfeited. You can review the questions when the match ends.</p>}<Notice>{error}</Notice></section>
  <div className="player-grid">{room.players.map(p=><div className="panel player score" key={p.uid}><Avatar player={p}/><div><strong>{p.displayName}{p.uid===user.uid?' (you)':''}</strong><p className="muted">{p.forfeited?'Forfeited':!p.online?'Disconnected':p.answered?'Answered':'Thinking'} · {p.streak} streak</p><progress aria-label={p.displayName+' rounds completed'} value={p.correct+p.incorrect} max={room.settings.rounds}/></div><strong className="points">{number(p.correct)} correct</strong></div>)}</div>
  {!me?.forfeited&&<div className="actions"><button className="secondary" onClick={()=>setForfeit(!forfeit)}>{forfeit?'Keep playing':'Forfeit match'}</button>{forfeit&&<button className="primary" disabled={pending} onClick={()=>run(()=>emit('match:forfeit'))}>Confirm forfeit</button>}</div>}</>
}
function Results({game,room}){
  const {user,emit}=useSession(),{error,pending,run}=useAction()
  const winner=game.players.find(p=>p.uid===game.winnerId)
  const players=[...game.players].sort((a,b)=>Number(Boolean(a.forfeited))-Number(Boolean(b.forfeited))||(b.uid===game.winnerId)-(a.uid===game.winnerId)||b.score-a.score)
  return <><Heading label="MATCH RESULTS">{winner?winner.displayName+' wins':'Draw'}</Heading><p className="muted">{title(game.difficulty)} · {players.length} players · {game.roundsPlayed} of {game.rounds} rounds · {(game.duration/1000).toFixed(1)}s{game.forfeited?' · Forfeit':''}</p>
  <div className="player-grid">{players.map(p=><section className="panel section" key={p.uid}><div className="player"><Avatar player={p}/><div><h2>{p.displayName}</h2><p className="muted">{p.forfeited?'Forfeited':p.uid===game.winnerId?'Winner':p.uid===user.uid?'You':''}</p></div></div>
  {p.coinChange!==undefined&&<strong className="result-score">{signed(p.coinChange)} {Math.abs(p.coinChange)===1?'coin':'coins'}</strong>}
  <dl className="result-data">{[['Correct',p.correct],['Incorrect / expired',p.incorrect+' / '+p.expired],['Accuracy',p.accuracy+'%'],['Average response',p.averageResponseMs?(p.averageResponseMs/1000).toFixed(2)+'s':'—'],['Best streak',p.bestStreak]].map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl></section>)}</div>
  <CoinRefill user={user}/>
  <Notice>{error}</Notice><div className="actions">{room&&<button className="primary" disabled={pending||players.find(p=>p.uid===user.uid)?.coinsAfter===0||room.rematch.includes(user.uid)} onClick={()=>run(()=>emit('match:rematch'))}><RefreshCw size={16}/> {room.rematch.includes(user.uid)?'Waiting for rematch':'Rematch'}</button>}<Link className="button secondary" to="/dashboard">Dashboard</Link></div>
  <MatchReview key={game.gameId} rounds={game.review} uid={user.uid}/></>
}
function MatchReview({rounds,uid}){
  const [mode,setMode]=useState('questions'),[index,setIndex]=useState(0),[revealed,setRevealed]=useState(false)
  const card=rounds?.[index]
  function move(step){setIndex(index+step);setRevealed(false)}
  return <section className="panel section review">
    <div className="section-head"><h2>Match review</h2></div>
    {card?<><div className="review-controls" role="group" aria-label="Review mode">
      <button className={mode==='questions'?'primary':'secondary'} aria-pressed={mode==='questions'} onClick={()=>setMode('questions')}>Questions</button>
      <button className={mode==='flashcards'?'primary':'secondary'} aria-pressed={mode==='flashcards'} onClick={()=>{setMode('flashcards');setRevealed(false)}}>Flashcards</button>
    </div>
    {mode==='questions'?<div className="review-list">{rounds.map(round=>{
      const selected=round.responses.find(response=>response.uid===uid)?.answer
      return <article className="review-item" key={round.round}>
        <p className="muted">Round {round.round}</p><h3>{round.prompt}</h3>
        <div className="review-choices">{round.choices.map(choice=><span key={choice} className={choice===round.answer?'review-correct':choice===selected?'review-incorrect':''}>{choice}{choice===round.answer?' · Correct answer':''}{choice===selected?' · Your answer':''}</span>)}</div>
        {selected===undefined&&<p className="muted">You did not answer.</p>}
      </article>
    })}</div>:<div className="flashcard">
      <div className="review-item"><p className="muted">Card {index+1} of {rounds.length}</p><h3>{card.prompt}</h3>
        {revealed&&<p className="correct" role="status">Correct answer · {card.answer}</p>}
        <button className="secondary" onClick={()=>setRevealed(!revealed)}>{revealed?'Hide answer':'Reveal answer'}</button>
      </div>
      <div className="review-controls"><button className="secondary" disabled={index===0} onClick={()=>move(-1)}>Previous</button><button className="secondary" disabled={index===rounds.length-1} onClick={()=>move(1)}>Next</button></div>
    </div>}</>:<p className="empty">This match has no saved questions to review.</p>}
  </section>
}
const outcome=(game,uid)=>!game.winnerId?'Draw':game.winnerId===uid?'Win':'Loss'
function HistoryList({compact}){
  const {data,error,loading}=useData('/games/history'),{user}=useSession()
  const [level,setLevel]=useState(''),[result,setResult]=useState(''),[since,setSince]=useState('')
  const rows=(data||[]).filter(g=>(!level||g.difficulty===level)&&(!result||outcome(g,user.uid)===result)&&(!since||new Date(g.completedAt)>=new Date(since+'T00:00:00'))).slice(0,compact?DASHBOARD_PREVIEW_LIMIT:undefined)
  return <><Notice>{error}</Notice>{!compact&&<div className="filters"><label>Difficulty<select value={level} onChange={e=>setLevel(e.target.value)}><option value="">All</option>{['easy','medium','hard'].map(d=><option value={d} key={d}>{title(d)}</option>)}</select></label><label>Result<select value={result} onChange={e=>setResult(e.target.value)}><option value="">All</option>{['Win','Loss','Draw'].map(d=><option key={d}>{d}</option>)}</select></label><label>From date<input type="date" value={since} onChange={e=>setSince(e.target.value)}/></label></div>}
  {loading?<p className="muted">Loading matches…</p>:rows.length?<div className="rows">{rows.map(g=>{const opponent=g.players.find(p=>p.uid!==user.uid),me=g.players.find(p=>p.uid===user.uid);return <Link className="row" to={'/history/'+g.gameId} key={g.gameId}><Avatar player={g.players.length>2?me:opponent}/><span><strong>{g.players.length>2?g.players.length+'-player match':opponent?.displayName}</strong><small>{title(g.difficulty)} · {date(g.completedAt)}</small></span><span className="right"><strong>{outcome(g,user.uid)}</strong><small>{me.coinChange===undefined?me.correct+' correct':signed(me.coinChange)+' coins'}</small></span></Link>})}</div>:!error&&<p className="empty">No matches to display.</p>}</>
}
function MatchDetail(){const {id}=useParams(),{data,error}=useData('/games/history/'+encodeURIComponent(id));return data?<Results game={data}/>:error?<Notice>{error}</Notice>:<p>Loading match…</p>}
function Leaderboard(){
  return <><div className="leaderboard-heading"><Heading label="COMPETITION">Leaderboard</Heading><details className="rank-guide">
    <summary title="Rank tiers"><ChartNoAxesColumnIncreasing size={20} aria-hidden="true"/><span className="sr-only">Rank tiers</span></summary>
    <div className="rank-guide-panel"><h2>Rank tiers</h2><ul>{ranks.slice(1).map(rank=><li key={rank.name}><RankBadge coins={rank.min} showName/><span>{rank.min} coins</span></li>)}</ul></div>
  </details></div><section className="panel section"><RankTable/></section></>
}
function RankTable({compact}){
  const {data,error,loading}=useData('/leaderboard')
  return <><Notice>{error}</Notice>
  {loading?<p className="muted">Loading rankings…</p>:data?.length?<div className="table-wrap"><table><thead><tr><th>Rank</th><th>Player</th><th>Coins</th><th>Wins</th>{!compact&&<th>Win rate</th>}</tr></thead><tbody>{data.slice(0,compact?DASHBOARD_PREVIEW_LIMIT:50).map(p=><tr key={p.uid}><td><RankBadge coins={p.coins} showName={!compact}/></td><td><Link className="rank-player leaderboard-profile" to={"/players/"+encodeURIComponent(p.uid)}><Avatar size={30} player={p}/>{p.username}</Link></td><td><span className="coin-pill"><Coins size={16} aria-hidden="true"/>{number(p.coins)}</span></td><td>{p.wins}</td>{!compact&&<td>{p.winRate}%</td>}</tr>)}</tbody></table></div>:!error&&<p className="empty">No rankings yet.</p>}
  </>
}
function Stats(){
  const {data,error,loading}=useData('/games/stats')
  const u=data?.profile
  const points=data?.matches.slice(0,12).reverse().map(g=>({date:date(g.completedAt),...g.players.find(p=>p.uid===u.uid)}))||[]
  const max=Math.max(1,...points.map(p=>p.score))
  return <><Heading label="PERFORMANCE">Player statistics</Heading><Notice>{error}</Notice>{loading&&<p className="muted">Loading statistics…</p>}{u&&<><div className="metric-grid"><Metric icon={Trophy} label="Win rate" value={winRate(u)}/><Metric icon={Coins} label="Coins" value={number(u.coins)}/><Metric icon={Target} label="Average accuracy" value={Math.round(u.averageAccuracy)+'%'}/><Metric icon={Flame} label="Most correct" value={number(u.bestScore)}/></div><section className="panel section"><h2>Correct answers by match</h2>{points.length?<div className="chart">{points.map((p,i)=><div key={i} className="column"><span>{p.score}</span><div style={{height:Math.max(2,100*p.score/max)+'%'}}/><small>{p.date}</small></div>)}</div>:<p className="empty">Play a match to see your performance.</p>}</section></>}</>
}
function Profile(){
  const {user}=useSession()
  const [editing,setEditing]=useState(false)
  const [saved,setSaved]=useState(false)
  return <><Heading label="ACCOUNT">Player profile</Heading><ProfileCards user={user} showEmail
    action={!editing&&<button className="secondary" onClick={()=>{setSaved(false);setEditing(true)}}>Edit profile</button>}
    editor={editing&&<ProfileEdit onCancel={()=>setEditing(false)} onSave={()=>{setEditing(false);setSaved(true)}}/>}
    saved={saved}/></>
}
function PlayerProfile(){
  const {uid}=useParams()
  const {data,error,loading}=useData('/users/'+encodeURIComponent(uid))
  return <><Heading label="COMMUNITY">Player profile</Heading>
    {loading?<p className="muted" role="status">Loading profile…</p>:error?<Notice>{error}</Notice>:data&&<ProfileCards user={data}/>}
    <div><Link className="button secondary" to="/leaderboard">Back to leaderboard</Link></div>
  </>
}
function ProfileCards({user,showEmail=false,action,editor,saved}){
  return <div className="profile-layout">
    <section className="panel section profile-details">
      <div className="section-head"><div className="profile-identity"><Avatar player={user} size={62}/><div><h2>{user.displayName}</h2><p className="muted">@{user.username}</p></div></div>
        {action}</div>
      {editor||<div className="profile-bio"><h3>Bio</h3><p className={user.bio?'':'muted'}>{user.bio||'No bio yet.'}</p></div>}
      <div className="profile-meta muted">{showEmail&&user.email&&<p>{user.email}</p>}<p>Joined {date(user.createdAt)}</p></div>
      {saved&&<p role="status" className="correct">Profile saved.</p>}
    </section>
    <section className="panel section profile-rank">
      <h2>Current rank</h2>
      <RankBadge coins={user.coins} showName large/>
      <p className="coin-pill"><Coins size={19} aria-hidden="true"/>{number(user.coins)} coins</p>
      <div className="profile-peak"><h3>Highest rank earned</h3><RankBadge coins={user.peakCoins??user.coins} showName/></div>
    </section>
  </div>
}
function ProfileEdit({onCancel,onSave}){
  const {user,setUser,request}=useSession()
  const {run,error,pending}=useAction()
  return <form className="profile-edit" onSubmit={e=>{
    e.preventDefault()
    const fields=Object.fromEntries(new FormData(e.currentTarget))
    run(async()=>{setUser(await request('/users/me','PUT',fields));onSave()})
  }}>
    <label>Username<input name="username" required defaultValue={user.username} pattern={"[A-Za-z0-9_\\-]{3,24}"}/></label>
    <label>Display name<input name="displayName" required defaultValue={user.displayName} maxLength="40"/></label>
    <label>Bio<textarea name="bio" defaultValue={user.bio??''} maxLength="280" rows="4" aria-describedby="bio-limit"/></label>
    <p id="bio-limit" className="muted">Up to 280 characters.</p>
    <Notice>{error}</Notice>
    <div className="profile-actions"><button className="primary" disabled={pending}>Save profile</button><button className="secondary" type="button" disabled={pending} onClick={onCancel}>Cancel</button></div>
  </form>
}
function AccountSettings(){
  const {identity,logout}=useSession(),{run,error,pending}=useAction()
  const [notice,setNotice]=useState('')
  return <><Heading label="ACCOUNT">Settings</Heading><section className="panel section narrow"><h2>Account access</h2>
  {local?<p className="muted">Local development session</p>:<><p className="muted">{identity.email}</p><div className="actions">{identity.providerData.some(p=>p.providerId==='password')&&<button className="secondary" disabled={pending} onClick={()=>run(async()=>{await sendPasswordResetEmail(auth,identity.email);setNotice('Password reset email sent.')})}>Reset password</button>}{!identity.emailVerified&&identity.email&&<button className="secondary" disabled={pending} onClick={()=>run(async()=>{await sendEmailVerification(identity);setNotice('Verification email sent.')})}>Verify email</button>}</div></>}
  <Notice>{error}</Notice>{notice&&<p role="status">{notice}</p>}<button className="primary" onClick={()=>run(logout)} disabled={pending}>Sign out</button></section></>
}
createRoot(document.getElementById('root')).render(<BrowserRouter><Session><Routes>
  <Route path="/" element={<Landing/>}/>
  <Route path="/login" element={<AuthPage key="login" mode="login"/>}/><Route path="/register" element={<AuthPage key="register" mode="register"/>}/><Route path="/reset" element={<AuthPage key="reset" mode="reset"/>}/>
  <Route element={<Layout/>}><Route path="/dashboard" element={<Dashboard/>}/><Route path="/play" element={<Play/>}/><Route path="/create" element={<RoomForm key="create" create/>}/><Route path="/join" element={<RoomForm key="join"/>}/><Route path="/arena" element={<Arena/>}/><Route path="/leaderboard" element={<Leaderboard/>}/><Route path="/history" element={<><Heading label="YOUR MATCHES">Match history</Heading><section className="panel section"><HistoryList/></section></>}/><Route path="/history/:id" element={<MatchDetail/>}/><Route path="/stats" element={<Stats/>}/><Route path="/profile" element={<Profile/>}/><Route path="/players/:uid" element={<PlayerProfile/>}/><Route path="/settings" element={<AccountSettings/>}/></Route>
  <Route path="*" element={<Navigate to="/" replace/>}/>
</Routes></Session></BrowserRouter>)
