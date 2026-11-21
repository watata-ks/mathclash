import React,{createContext,useContext,useEffect,useState,useRef} from 'react'
import {initializeApp} from 'firebase/app'
import {getAuth,onAuthStateChanged} from 'firebase/auth'
import {io} from 'socket.io-client'

export const local=import.meta.env.VITE_MATHCLASH_LOCAL==='1'
const env=import.meta.env
export const googleEnabled=env.VITE_FIREBASE_GOOGLE==='1'
export const auth=!local && env.VITE_FIREBASE_API_KEY ? getAuth(initializeApp({
  apiKey:env.VITE_FIREBASE_API_KEY,authDomain:env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId:env.VITE_FIREBASE_PROJECT_ID,appId:env.VITE_FIREBASE_APP_ID
})) : null
export async function api(path,token,method='GET',body) {
  const response=await fetch('/api'+path,{method,headers:{
    ...(token?{Authorization:'Bearer '+token}:{}),...(body?{'Content-Type':'application/json'}:{})
  },body:body?JSON.stringify(body):undefined})
  const data=await response.json()
  if(!response.ok) throw new Error(data.error || 'Request failed')
  return data
}
const Context=createContext(null)
export const useSession=()=>useContext(Context)
export function Session({children}) {
  const [identity,setIdentity]=useState(()=>local?sessionStorage.getItem('mathclash-token'):null)
  const [loading,setLoading]=useState(Boolean(auth))
  const [user,setUser]=useState(null),[error,setError]=useState('')
  const [room,setRoom]=useState(null),[connected,setConnected]=useState(false),[revision,setRevision]=useState(0)
  const socket=useRef(null)
  const token=()=>local?identity:identity?.getIdToken()
  const request=async(path,method,body)=>api(path,await token(),method,body)
  const signLocal=value=>{
    if(value) sessionStorage.setItem('mathclash-token',value)
    else sessionStorage.removeItem('mathclash-token')
    setIdentity(value)
  }
  useEffect(()=>auth?onAuthStateChanged(auth,u=>{setIdentity(u);if(!u)setLoading(false)}):undefined,[])
  useEffect(()=>{
    setUser(null);setRoom(null);setError('');setConnected(false)
    if(!identity){setLoading(false);return}
    let alive=true
    setLoading(true)
    request('/users/me').then(u=>{if(alive)setUser(u)}).catch(e=>{
      if(alive){
        setError(e.message)
        if(local && e.message==='Sign in to continue'){sessionStorage.removeItem('mathclash-token');setIdentity(null)}
      }
    }).finally(()=>{if(alive)setLoading(false)})
    const link=io({transports:['websocket'],auth:callback=>Promise.resolve(token()).then(token=>callback({token})).catch(()=>callback({}))})
    socket.current=link
    link.on('connect',()=>setConnected(true))
    link.on('disconnect',()=>setConnected(false))
    link.on('connect_error',()=>setConnected(false))
    link.on('room:state',state=>setRoom(state?{...state,offset:state.now-Date.now()}:null))
    link.on('match:saved',()=>{setRevision(v=>v+1);request('/users/me').then(u=>{if(alive)setUser(u)}).catch(()=>{})})
    return ()=>{alive=false;link.disconnect();socket.current=null}
  },[identity])
  useEffect(()=>{
    if(!user?.refillAt) return
    let alive=true
    let timer
    async function refresh(){
      try {
        const current=await request('/users/me')
        if(!alive) return
        if(current.coins>0){setUser(current);setRevision(v=>v+1);return}
      } catch {
        if(!alive) return
      }
      timer=setTimeout(refresh,30000)
    }
    timer=setTimeout(refresh,Math.max(1000,user.refillAt-Date.now()))
    return ()=>{alive=false;clearTimeout(timer)}
  },[user?.uid,user?.refillAt,identity])
  const emit=async(event,payload={})=>{
    if(!socket.current?.connected) throw new Error('Arena connection is offline')
    const response=await socket.current.timeout(5000).emitWithAck(event,payload)
    if(!response.ok) throw new Error(response.error)
    return response.data
  }
  async function logout() {
    if(local) signLocal(null)
    else await auth.signOut()
  }
  return <Context.Provider value={{user,setUser,identity,loading,error,room,connected,request,emit,revision,signLocal,logout}}>{children}</Context.Provider>
}
export function useData(path) {
  const {request,revision,user}=useSession()
  const [state,setState]=useState({data:null,error:'',loading:true})
  useEffect(()=>{
    let alive=true
    setState({data:null,error:'',loading:true})
    request(path).then(data=>{if(alive)setState({data,error:'',loading:false})})
      .catch(e=>{if(alive)setState({data:null,error:e.message,loading:false})})
    return ()=>{alive=false}
  },[path,revision,user?.uid])
  return state
}
