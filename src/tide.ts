// A damped height field. Distances are CSS pixels, velocities are pixels per second.
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))
const tau = Math.PI * 2
type Body = { glyph:string; x:number; y:number; vx:number; vy:number; r:number; angle:number; spin:number; density:number }
type Drop = { x:number; y:number; vx:number; vy:number; r:number; ice:boolean }
const icons = {
  splash:'M2 8q2-3 5 0t5 0 5 0 5 0M2 13q2-3 5 0t5 0 5 0 5 0M2 18q2-3 5 0t5 0 5 0 5 0',
  freeze:'M12 2v20M3 7l18 10M3 17L21 7M9 4l3 3 3-3M9 20l3-3 3 3M3 10l4-1-1-4M21 14l-4 1 1 4M3 14l4 1-1 4M21 10l-4-1 1-4',
  pause:'M8 5v14M16 5v14', play:'M6 4v16l13-8Z',
  reset:'M3 11a9 9 0 1 1 3 8M3 4v7h7'
}
function icon(name:keyof typeof icons) {
  return '<svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.9"><path d="'+icons[name]+'"/></svg>'
}
export function mountTide(host:HTMLElement, word:string, reduced:()=>boolean) {
  const canvas=document.createElement('canvas')
  const ctx=canvas.getContext('2d',{alpha:false})
  if (!ctx) return () => {}
  const c=ctx
  const dock=document.createElement('div')
  dock.className='tide-dock'
  dock.setAttribute('role','group')
  dock.setAttribute('aria-label','Water controls')
  const hint=document.createElement('span')
  hint.className='tide-hint'
  hint.textContent='Drag the letters or stir the water'
  host.prepend(canvas)
  host.append(dock,hint)
  host.classList.add('tide')
  canvas.setAttribute('aria-hidden','true')
  const oldTitle=host.querySelector('h1')!
  oldTitle.textContent=word==='OFF'?'Off the grid':word==='408'?'Adrift in time':'Lost at sea'
  const kind=host.querySelector<HTMLElement>('#navigation-error-kind')!
  kind.textContent='LEVI   /   '+({DNS:'Address not found',OFF:'Offline','408':'Timed out','404':'Page not found',SOS:'Connection lost'}[word] || 'Network error')
  const button=(name:keyof typeof icons,label:string,act:()=>void)=>{
    const b=document.createElement('button')
    b.type='button'; b.title=label; b.setAttribute('aria-label',label)
    b.innerHTML=icon(name); b.onclick=act; dock.append(b)
    return b
  }
  let w=0,h=0,level=0,unit=0,time=0,frame=0,last=0,alive=true
  let sx=window.screenX,sy=window.screenY,paused=reduced(),frozen=false
  let held:Body|undefined, pointer=-1,px=0,py=0,ox=0,oy=0
  const N=144, wave=new Float32Array(N+1), speed=new Float32Array(N+1)
  const bodies:Body[]=[], drops:Drop[]=[]
  const still=document.createElement('canvas')
  const lens=document.createElement('canvas')
  const glass=lens.getContext('2d')!
  const gradient=(y:number,end:number,...colors:string[])=>{
    const g=c.createLinearGradient(0,y,0,end)
    colors.forEach((color,i)=>g.addColorStop(i/(colors.length-1),color))
    return g
  }
  function oval(x:number,y:number,rx:number,ry:number,color:string|CanvasGradient){
    c.fillStyle=color;c.beginPath();c.ellipse(x,y,rx,ry,0,0,tau);c.fill()
  }
  // Day sky, night sky, horizon, deep water, highlight, secondary.
  const themes:Record<string,string[]>={
    b:['#81e6d8','#143432','#b59cff','#544ca0','#ffd84d','#6dd4c5'],
    a:['#fff5cf','#322225','#ff806c','#a94249','#ffda53','#85dfbc'],
    c:['#c2caff','#171522','#a18ceb','#372d69','#ff998c','#c6aaff'],
    d:['#98caff','#0b1020','#748bd5','#1c315d','#ffc53d','#99caff'],
    e:['#ffcda0','#271615','#f48855','#823e36','#ffd06b','#ff9467'],
    f:['#ffb9df','#170b31','#bf76ff','#522389','#61f6ff','#ff8acc']
  }
  let skin='',night=false,sky='',horizon='',deep='',accent='',second=''
  function appearance(){
    const id=document.documentElement.dataset.theme || 'b'
    const hour=new Date().getHours()
    const dark=hour<6||hour>=18
    const fill=getComputedStyle(host).getPropertyValue('--space-fill').trim()
    const key=id+dark+fill
    if(host.dataset.tideKey===key)return
    host.dataset.tideKey=key
    skin=id;night=dark
    const [day,dusk,edge,sea,hot,cool]=themes[id]||themes.b
    sky=night?dusk:day;horizon=edge;deep=sea;accent=hot
    second=id==='b'&&/^#[a-f0-9]{6}$/i.test(fill)?fill:cool
    host.dataset.tideTime=night?'night':'day'
    host.style.setProperty('--tide-hot',accent)
    host.style.setProperty('--tide-cool',second)
    host.style.setProperty('--tide-sky',sky)
    if(w>1){backdrop();draw()}
  }
  function backdrop(){
    let seed=81
    const rand=()=> (seed=seed*16807%2147483647)/2147483647
    const skyLight=c.createLinearGradient(0,0,w,h*.25)
    skyLight.addColorStop(0,sky)
    skyLight.addColorStop(.5,night?'#171725':skin==='a'?'#fff8e8':'#fffaf7')
    skyLight.addColorStop(1,night?deep:horizon)
    c.fillStyle=skyLight;c.fillRect(0,0,w,h)
    const glow=c.createRadialGradient(w*.54,level,0,w*.54,level,w*.52)
    glow.addColorStop(0,accent+(night?'35':'ae'));glow.addColorStop(1,accent+'00')
    c.fillStyle=glow;c.fillRect(0,0,w,h)
    if(night)for(let i=0;i<120;i++)oval(rand()*w,rand()*level,rand()*1.35,.85,'#ffffff77')
    const r=Math.min(h*.087,w*.06),x=w*.83,y=h*.21
    c.save()
    if(skin==='a'){
      for(let u=9;u<w;u+=17)for(let v=9;v<level;v+=17)oval(u,v,1,1,night?'#ffffff35':'#23171330')
    }
    if(skin==='c'||skin==='b'){
      for(const [u,v,size,tint] of [[.12,.32,1.6,second],[.86,.39,1.24,accent],[.78,.16,.52,second]] as const){
        oval(w*u,h*v,r*size,r*size,gradient(h*v-r*size,h*v+r*size,'#ffffff80',tint+'55'))
        c.strokeStyle='#ffffff99';c.lineWidth=1.6;c.stroke()
      }
    }else{
      oval(x,y,r,r,night?'#fff4cd':accent)
      if(skin==='a'){c.strokeStyle='#17141a';c.lineWidth=3;c.stroke()}
      if(skin==='f'||skin==='e'){
        c.clip();c.fillStyle=horizon
        for(let k=0;k<7;k++)c.fillRect(x-r,y+r*k/7,2*r,k+1)
        c.restore();c.save()
      }
    }
    if(skin==='d'||skin==='f'){
      for(let u=0;u<w;u+=32){
        const top=level-h*(.035+rand()*.19*Math.abs(2*u/w-1))
        c.fillStyle=deep+'ce';c.fillRect(u,top,31,level-top+50)
        for(let v=top+7;v<level;v+=10)for(let k=5;k<30;k+=9)if(rand()<.4){
          c.fillStyle=skin==='d'?accent:second;c.fillRect(u+k,v,4,5)
        }
      }
    }
    if(skin==='e')for(let j=0;j<2;j++){
      c.fillStyle=j?deep+'aa':horizon+'99';c.beginPath();c.moveTo(0,h)
      for(let i=0;i<=20;i++)c.lineTo(i*w/20,level-h*(.04+rand()*.22*Math.abs(i/10-1)-j*.06))
      c.lineTo(w,h);c.fill()
    }
    c.restore()
    c.fillStyle=gradient(level-h*.13,h,horizon+'00',night?deep:second,deep)
    c.fillRect(0,level-h*.13,w,h)
    // Sand ridges and flecks are baked once per resize.
    for(let i=0;i<4;i++){
      c.fillStyle=gradient(h*.87,h,'#bcd8b8','#816f54')
      c.globalAlpha=.45+i*.17
      c.beginPath();c.moveTo(0,h)
      for(let x=0;x<=w+4;x+=4)c.lineTo(x,h*(.905+i*.013)+Math.sin(x*.017+i*2)*6+rand()*3)
      c.lineTo(w,h);c.fill()
    }
    c.globalAlpha=1
    for(let i=0;i<w*2;i++)oval(rand()*w,h*(.94+.06*rand()),rand()*2,.8,rand()<.5?'#fff4be66':'#28241655')
    for(const side of [0,1]){
      for(let i=0;i<22;i++){
        const x=(side?1:-1)*rand()*w*.19+(side?0:w),r=5+rand()*unit*.48
        oval(x,h*.936-r*.2,r,r*.68,gradient(h*.93-r,h*.94,'#819c87','#243c3c','#0c2933'))
      }
      for(let i=0;i<32;i++){
        const x=(side?1:-1)*rand()*w*.145+(side?0:w),y=h*.94-rand()*14
        const len=(.05+rand()*.27)*h, dx=rand()*50-25
        c.beginPath();c.moveTo(x-4,y);c.bezierCurveTo(x+20,y-len*.3,x-22,y-len*.6,x+dx,y-len)
        c.bezierCurveTo(x-10,y-len*.56,x+34,y-len*.25,x+5,y)
        c.fillStyle=gradient(y-len,y,['#caed83','#67dbab','#78b69a'][i%3],'#13685b','#053b3c');c.fill()
      }
    }
    still.width=canvas.width;still.height=canvas.height
    still.getContext('2d')!.drawImage(canvas,0,0)
  }
  function reset(){
    held=undefined;pointer=-1;wave.fill(0);speed.fill(0);drops.length=0;bodies.length=0
    for(let i=0;i<=N;i++)wave[i]=Math.sin(i*.094)*h*.014
    function add(glyph:string,x:number,y:number,r:number,angle:number,density:number){
      bodies.push({glyph,x,y,vx:0,vy:0,r,angle,spin:0,density})
    }
    Array.from(word).forEach((letter,i)=>add(letter,w/2+(i-1)*unit*2.48,level+unit*(i===1?.83:.32),unit,[-.16,.12,.18][i],.72))
    for(let i=0;i<5;i++)add('fish',w*[.14,.29,.68,.86,.76][i],h*[.69,.81,.79,.65,.88][i],unit*(.23+i*.014),0,1)
    add('buoy',w*.16,level,unit*.43,-.14,.43)
    add('buoy',w*.86,level,unit*.33,.18,.45)
    for(let i=0;i<6;i++)add('stone',w*(i<3?.09+i*.067:.79+(i-3)*.066),h*.9,unit*(.22+.12*(i%3)),0,1.55)
  }
  function resize(){
    w=Math.max(1,canvas.clientWidth);h=Math.max(1,canvas.clientHeight)
    const scale=Math.min(devicePixelRatio,1.5,Math.sqrt(2100000/(w*h)))
    canvas.width=Math.round(w*scale);canvas.height=Math.round(h*scale);c.setTransform(scale,0,0,scale,0,0)
    level=h*.587;unit=Math.min(w*.083,h*.112)
    lens.width=canvas.width;lens.height=canvas.height
    reset();backdrop();draw()
  }
  const surface=(x:number)=>level+wave[clamp(Math.round(x*N/w),0,N)]
  function disturb(x:number,force:number){
    if(frozen)return
    const k=Math.round(x*N/w)
    for(let j=-10;j<=10;j++)if(k+j>=0&&k+j<=N)speed[k+j]+=force*Math.cos(j*.15)
  }
  function spray(x:number,force:number,ice=false){
    for(let j=0;j<Math.min(45,force/10)&&drops.length<190;j++){
      drops.push({x:x+(Math.random()-.5)*50,y:surface(x),vx:(Math.random()-.5)*force,vy:-force*(.26+Math.random()*.74),r:Math.random()*(ice?10:2.5)+1,ice})
    }
  }
  function splash(){
    if(frozen){freeze.click();return}
    disturb(w*.28,-h*1.45);disturb(w*.72,h*1.25);spray(w*.27,530);spray(w*.66,365)
    bodies.forEach(b=>{b.vy-=h*.48;b.spin+=(Math.random()-.5)*3})
  }
  function step(dt:number){
    time+=dt
    if(!frozen){
      // Reflecting boundaries and a restoring force limit energy after repeated throws.
      for(let i=0;i<=N;i++){
        const lap=wave[Math.max(0,i-1)]+wave[Math.min(N,i+1)]-2*wave[i]
        speed[i]+=(lap*1580-6*wave[i]-1.85*speed[i]+h*(.19*Math.sin(i*.097+time*2.3)+.12*Math.sin(i*.183-time*2.6)+.15*Math.sin(i*.047-time*1.45)))*dt
      }
      for(let i=0;i<=N;i++)wave[i]=clamp(wave[i]+dt*speed[i],-h*.34,h*.29)
    }
    for(const [i,b] of bodies.entries()){
      if(b===held || (frozen && Math.abs(b.y-surface(b.x))<b.r))continue
      const depth=clamp(.5+(b.y-surface(b.x))/(2*b.r),0,1)
      const fish=b.glyph==='fish'
      const drag=depth*(fish?2.6:2.1)
      b.vy+=(h*1.65*(1-depth/b.density)-drag*b.vy)*dt
      if(fish) b.vy+=((h*(.73+.08*Math.sin(time+i))-b.y)*4)*dt
      b.vx+=(-drag*b.vx+(fish?110*Math.sin(.55*time+i*4):0)-depth*(surface(b.x+b.r)-surface(b.x-b.r))*4)*dt
      b.spin+=(-b.spin*2.4-Math.sin(b.angle)*2.8*depth+clamp(b.vx/95,-3,3))*dt
      b.angle+=b.spin*dt
      const prior=b.y-surface(b.x)
      b.x+=b.vx*dt;b.y+=b.vy*dt
      if(prior<0 && b.y>=surface(b.x) && b.vy>115){disturb(b.x,b.vy*.76);spray(b.x,b.vy*.65)}
    }
    for(let i=0;i<bodies.length;i++){
      const a=bodies[i]
      for(const b of bodies.slice(i+1)){
        const dx=b.x-a.x,dy=b.y-a.y,d=Math.hypot(dx,dy)||.001
        const overlap=(a.r+b.r)*.91-d
        if(overlap<=0)continue
        const u=a===held?0:1/(a.r*a.r),v=b===held?0:1/(b.r*b.r)
        const nx=dx/d,ny=dy/d, impulse=Math.max(0,((a.vx-b.vx)*nx+(a.vy-b.vy)*ny)*1.42)
        for(const [body,k] of [[a,-u/(u+v)],[b,v/(u+v)]] as const){
          body.x+=nx*overlap*k;body.y+=ny*overlap*k
          body.vx+=nx*impulse*k;body.vy+=ny*impulse*k
        }
      }
      if(a.x<a.r||a.x>w-a.r)a.vx*=-.58
      if(a.y<a.r||a.y>h*.94-a.r)a.vy*=-.47
      a.x=clamp(a.x,a.r,w-a.r);a.y=clamp(a.y,a.r,h*.94-a.r)
    }
    for(let i=drops.length-1;i>=0;i--){
      const p=drops[i];p.x+=p.vx*dt;p.vy+=980*dt;p.y+=p.vy*dt
      if(p.vy>0&&p.y>=surface(p.x))drops.splice(i,1)
    }
  }

  function object(b:Body){
    const r=b.r
    c.save();c.translate(b.x,b.y);c.rotate(b.angle)
    if(b.glyph==='fish'){
      if(b.vx<0)c.scale(-1,1)
      c.fillStyle='#f5a54a'
      c.beginPath();c.moveTo(-r*.52,0);c.lineTo(-r*1.38,-r*.57);c.lineTo(-r*1.29,r*.51);c.fill()
      oval(0,0,r,r*.53,gradient(-r*.53,r*.54,'#ffed97','#ff9b4e','#df432e'))
      oval(r*.47,-r*.11,r*.11,r*.11,'#0b1826')
      oval(-r*.22,r*.1,r*.32,r*.13,'#ffda7a')
    }else if(b.glyph==='stone'){
      oval(0,0,r,r*.81,gradient(-r,r,'#abcabd','#526c65','#112e35'))
    }else if(b.glyph==='buoy'){
      c.lineWidth=r*.45
      for(let i=0;i<8;i++){
        c.beginPath();c.arc(0,0,r*.75,i*tau/8,(i+1)*tau/8+.01)
        c.strokeStyle=i%2?'#ff7256':'#fffbea';c.stroke()
      }
      c.lineWidth=1.5;c.strokeStyle='#ffffffaa';c.beginPath();c.arc(0,0,r*.9,3.3,5.8);c.stroke()
    }else{
      c.font='800 '+r*2.48+'px "Bricolage Grotesque Variable", "Arial Black", Arial, sans-serif'
      c.textAlign='center';c.textBaseline='middle';c.lineJoin='round'
      const text=(x:number,y:number)=>c.fillText(b.glyph,x,y+r*.095,r*1.93)
      c.shadowColor='#00162299';c.shadowBlur=16;c.shadowOffsetY=10
      c.fillStyle='#191527';text(r*.1,r*.16);c.shadowColor='transparent'
      c.fillStyle=gradient(-r,r,second,deep,horizon,deep)
      for(let j=9;j>=1;j--)text(j*r*.012,j*r*.016)
      const face=c.createLinearGradient(-r,-r,r,r)
      ;[second,'#fffdf4',accent,'#fffdf4',second].forEach((color,i)=>face.addColorStop(i/4,color))
      c.fillStyle=face;text(0,0)
      c.lineWidth=Math.max(2,r*.045);c.strokeStyle='#191527';c.strokeText(b.glyph,0,r*.095,r*1.93)
    }
    c.restore()
  }
  function path(offset:number){
    c.beginPath()
    for(let i=0;i<=N;i++)c.lineTo(w*i/N,level+wave[i]+offset)
  }
  function draw(){
    c.drawImage(still,0,0,w,h)
    bodies.forEach(object)
    c.save();path(0);c.lineTo(w,h);c.lineTo(0,h);c.clip()
    // Refract strips of the scene near the moving interface, including the lettering.
    const k=canvas.width/w
    const top=Math.max(0,level+Math.min(...wave)-9),bottom=level+Math.max(...wave)+28
    glass.drawImage(canvas,0,top*k,canvas.width,(bottom-top)*k,0,top*k,canvas.width,(bottom-top)*k)
    for(let i=0;i<N;i++){
      const x=w*i/N,y=level+wave[i]
      const dx=clamp((wave[i+1]-wave[i])*1.6,-11,11)
      c.drawImage(lens,(x+dx)*k,(y-5)*k,(w/N+1)*k,14*k,x,y,w/N+1,16)
    }
    c.fillStyle=gradient(level-40,h,second+'55',horizon+'44',deep+'44',deep+'66',deep+'33')
    c.fillRect(0,0,w,h)
    c.globalCompositeOperation='screen'
    // Converging shafts follow the slope of the wave. Feather the edges with light falloff.
    for(let i=0;i<23;i++){
      const x=(i+.55*Math.sin(time*.57+i*5))*w/22
      const y=surface(x),p=w*(.04+.022*Math.sin(i*8))
      const dx=(surface(x+18)-surface(x-18))*1.4
      c.save();c.translate(x,y);c.transform(1,0,-.28+dx/h,1,0,0)
      const beam=c.createLinearGradient(-p,0,p,0)
      beam.addColorStop(0,'#33dddc00');beam.addColorStop(.45,i%3?'#8cf6de13':'#8cf6de39')
      beam.addColorStop(.52,'#9fffe51c');beam.addColorStop(1,'#67ddff00')
      c.fillStyle=beam;c.fillRect(-p,-32,p*2,h);c.restore()
    }
    // Intersecting caustics fade into the seabed.
    for(let j=0;j<12;j++){
      c.beginPath()
      for(let x=0;x<=w+6;x+=6){
        const u=x*.018+time*.53
        c.lineTo(x,h*(.925+.006*j)+Math.sin(u*1.9+j*.47)*7+Math.cos(u*3-j*.37+time)*4)
      }
      c.strokeStyle='#b4fff226';c.lineWidth=1.5;c.stroke()
    }
    for(let i=1;i<83;i++){
      const x=(i*.618%1)*w+Math.sin(i+time*.74)*6
      const y=h-((i*.273+time*.024*(i%4+1))%1)*h*.62
      const r=1+i%5*.54
      c.lineWidth=.85;c.strokeStyle='#b6ffff65';c.beginPath();c.arc(x,y,r,0,tau);c.stroke()
      oval(x-r*.3,y-r*.5,r*.45,r*.27,'#f1ffffb0')
    }
    c.restore()
    c.save()
    for(let j=0;j<6;j++){
      c.beginPath()
      for(let i=0;i<=N;i++)c.lineTo(w*i/N,level+wave[i]+1+j*(1.5+.65*Math.sin(i*.24+time*2)) + Math.sin(i*.4+j*.64+time*2)*2)
      c.strokeStyle=frozen?'#ddfaff66':'#aafff436';c.lineWidth=1.1;c.stroke()
    }
    path(1);c.lineWidth=frozen?14:3;c.strokeStyle=frozen?'#d6faffcd':'#7cf5e9a1'
    c.shadowBlur=14;c.shadowColor='#62ffec';c.stroke();c.shadowBlur=0
    path(-1);c.lineWidth=1.45;c.strokeStyle='#e1ffffec';c.stroke()
    for(let i=0;i<N;i++){
      const x=i*w/N,y=level+wave[i]
      if(frozen){
        c.strokeStyle='#effcffaa';c.lineWidth=1;c.beginPath();c.moveTo(x,y-6);c.lineTo(x+Math.sin(i)*9,y+7+i%7);c.stroke()
      }else if(Math.sin(i*.29+time*1.2)>.35){
        oval(x,y+2,w/N*.73,1.1,'#ffffff9e')
      }
    }
    c.restore()
    for(const p of drops){
      if(p.ice){
        c.fillStyle='#dbfbffce';c.beginPath();c.moveTo(p.x,p.y);c.lineTo(p.x+p.r*2,p.y-p.r);c.lineTo(p.x-p.r,p.y-p.r*1.8);c.fill()
      }else oval(p.x,p.y,p.r,p.r*1.4,'#c8fffad4')
    }
  }
  const waveButton=button('splash','Make a wave',()=>{if(paused)pause.click();splash()})
  const freeze=button('freeze','Freeze water',()=>{
    frozen=!frozen;freeze.setAttribute('aria-pressed',String(frozen))
    freeze.title=frozen?'Break the ice':'Freeze water';freeze.setAttribute('aria-label',freeze.title)
    sync()
    if(!frozen)for(let i=1;i<=8;i++){spray(w*i/9,260,true);disturb(w*i/9,(i%2?1:-1)*h*.5)}
    if(paused)draw()
  })
  const pause=button('pause','Pause water',()=>{
    paused=!paused;sync();schedule()
  })
  function sync(){
    pause.innerHTML=icon(paused?'play':'pause')
    pause.title=paused?'Play water':'Pause water';pause.setAttribute('aria-label',pause.title)
    waveButton.title=frozen?'Break ice':'Make a wave'
    waveButton.setAttribute('aria-label',waveButton.title)
  }
  button('reset','Reset scene',()=>{if(frozen)freeze.click();reset();draw()})
  sync()
  const find=(x:number,y:number)=>bodies.find(b=>Math.hypot(x-b.x,y-b.y)<b.r*1.1)
  function move(e:PointerEvent){
    const x=e.offsetX,y=e.offsetY
    if(pointer!==e.pointerId){canvas.style.cursor=find(x,y)?'grab':'crosshair';return}
    if(frozen && Math.hypot(x-px,y-py)>5)freeze.click()
    if(held){
      held.vx=clamp((x-px)*36,-950,950);held.vy=clamp((y-py)*36,-950,950)
      held.x=clamp(x+ox,held.r,w-held.r);held.y=clamp(y+oy,held.r,h-held.r)
      held.angle+=clamp((x-px)*.008,-.4,.4)
    }
    disturb(x,clamp((y-py)*10+(x-px)*3,-350,350))
    px=x;py=y
    if(paused)draw()
  }
  canvas.onpointerdown=e=>{
    if(e.button!==0||pointer!==-1)return
    pointer=e.pointerId;canvas.setPointerCapture(pointer)
    px=e.offsetX;py=e.offsetY;held=find(px,py)
    if(held){held.vx=0;held.vy=0;ox=held.x-px;oy=held.y-py;canvas.style.cursor='grabbing'}
    else if(frozen)freeze.click()
    else{disturb(px,-h*.9);spray(px,240)}
  }
  canvas.onpointermove=move
  canvas.onlostpointercapture=()=>{held=undefined;pointer=-1;canvas.style.cursor='grab'}
  function schedule(){
    if(alive&&!paused&&!document.hidden&&!frame)frame=requestAnimationFrame(loop)
  }
  function loop(now:number){
    frame=0
    if(!alive||paused||document.hidden)return
    const elapsed=now-last
    if(elapsed>=(pointer===-1?32:15)){
      const dx=window.screenX-sx,dy=window.screenY-sy
      sx=window.screenX;sy=window.screenY
      if(frozen&&Math.hypot(dx,dy)>34)freeze.click()
      if(Math.abs(dx)>30)spray(dx>0?w*.06:w*.94,clamp(Math.abs(dx)*6,280,560))
      if(dx||dy){
        const kick=clamp(dx*5,-500,500)
        disturb(0,-kick);disturb(w,kick)
        for(const b of bodies){b.vx-=kick*.36;b.vy-=clamp(dy,-80,80)}
      }
      const dt=Math.min(elapsed/1000,.05),count=Math.ceil(dt*100)
      for(let i=0;i<count;i++)step(dt/count)
      last=now;draw()
    }
    schedule()
  }
  const ro=new ResizeObserver(resize)
  ro.observe(canvas)
  document.addEventListener('visibilitychange',schedule)
  appearance()
  const watch=new MutationObserver(appearance)
  watch.observe(document.documentElement,{attributes:true,attributeFilter:['data-theme','style']})
  const clock=window.setInterval(appearance,30000)
  document.addEventListener('visibilitychange',appearance)
  resize();schedule()
  return ()=>{
    watch.disconnect();clearInterval(clock)
    document.removeEventListener('visibilitychange',appearance)
    delete host.dataset.tideKey;delete host.dataset.tideTime
    for(const prop of ['--tide-hot','--tide-cool','--tide-sky'])host.style.removeProperty(prop)
    alive=false;cancelAnimationFrame(frame);ro.disconnect()
    document.removeEventListener('visibilitychange',schedule)
    canvas.remove();dock.remove();hint.remove();host.classList.remove('tide')
  }
}
