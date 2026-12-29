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
  const ending=document.createElement('span')
  ending.textContent=word==='OFF'?'grid':word==='408'?'time':'sea'
  oldTitle.replaceChildren(word==='OFF'?'Off the ':word==='408'?'Adrift in ':'Lost at ',ending)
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
  let night=false,nightStart=0
  const horizon='#1cbac2',deep='#065780',second='#7cf3e0'
  function appearance(){
    const hour=new Date().getHours()
    night=hour<6||hour>=18
    const mode=night?'night':'day'
    if(host.dataset.tideTime===mode)return
    host.dataset.tideTime=mode
    if(night)nightStart=time
    if(w>1){backdrop();draw()}
  }
  function backdrop(){
    let seed=81
    const rand=()=> (seed=seed*16807%2147483647)/2147483647
    c.fillStyle=night?gradient(0,level,'#06152e','#173464','#705c89','#ffc6a3'):
      gradient(0,level,'#55c4fa','#a4eaff','#fff4ce')
    c.fillRect(0,0,w,h)
    if(night){
      for(let i=0;i<230;i++){
        c.globalAlpha=.25+rand()*.7
        oval(rand()*w,rand()*level,rand()*1.5,.95,'#fffdfa')
      }
      c.globalAlpha=1
    }else{
      for(const u of [.04,.21,.77,.97]){
        const y=level*(.48+rand()*.38)
        for(let i=0;i<16;i++){
          const d=rand()-.5
          oval(w*(u+d*.23),y-h*.018*rand(),w*.05,h*(.055-.085*Math.abs(d)),'#ffffff55')
        }
      }
    }
    const r=Math.min(h*.084,w*.057),x=w*.802,y=h*.204
    const glow=c.createRadialGradient(x,y,r*.7,x,y,r*3.4)
    glow.addColorStop(0,night?'#d5f6ff99':'#fff5bcee');glow.addColorStop(1,'#fffac400')
    oval(x,y,r*3.4,r*3.4,glow)
    oval(x,y,r,r,night?gradient(y-r,y+r,'#fffff3','#b7d5ed'):gradient(y-r,y+r,'#fffde5','#ffcf55'))
    if(night)for(let i=0;i<19;i++){
      const a=rand()*tau,d=r*rand()*.77
      oval(x+Math.cos(a)*d,y+Math.sin(a)*d,r*(.035+rand()*.125),r*.082,'#6481aa32')
    }
    // Palm silhouettes on distant sand spits.
    for(const side of [1,-1]){
      c.save();c.translate(side===1?0:w,level)
      const scale=Math.min(w/1080,h/600)
      c.scale(side*scale,scale)
      oval(0,-8,230,37,night?'#524456':'#ffda91')
      for(const [u,len] of [[44,143],[95,89]]){
        c.save();c.translate(u,-32);c.scale(len/120,len/120)
        c.fillStyle=night?'#10243b':'#81513a'
        c.beginPath();c.moveTo(-6,0);c.quadraticCurveTo(-4,-85,35,-120)
        c.quadraticCurveTo(6,-74,7,0);c.fill()
        c.translate(35,-120)
        for(let i=0;i<9;i++){
          c.save();c.rotate(-2.95+i*.47)
          c.fillStyle=night?'#0c293b':i%2?'#13796b':'#269867'
          c.beginPath();c.moveTo(0,0);c.quadraticCurveTo(45,-31,79,16)
          for(let j=10;j>0;j--){
            const t=j/11,dy=16*t*t
            c.lineTo(79*t,dy);c.lineTo(79*t-7,dy-9)
          }
          c.fill();c.restore()
        }
        c.restore()
      }
      c.restore()
    }
    c.fillStyle=night?gradient(level-24,h,'#258fa7','#094373','#062044'):
      gradient(level-24,h,'#55f0da','#029fc1','#006996')
    c.fillRect(0,level-24,w,h)
    for(let i=0;i<380;i++){
      const u=rand()*w,v=level-24+rand()*24
      const reflection=Math.abs(u-x)<r*rand()*1.65
      oval(u,v,rand()*w*.018,.6,reflection?'#fff9c99a':'#edffff44')
    }
    for(let i=0;i<3;i++){
      c.fillStyle=gradient(h*.8,h,night?'#ac956f':'#ffedbb',night?'#755349':'#e6a650')
      c.beginPath();c.moveTo(0,h)
      for(let u=0;u<=w+4;u+=4)c.lineTo(u,h*(.82+i*.039)+Math.sin(u*.013+i*2)*h*.023+rand()*2)
      c.lineTo(w,h);c.fill()
    }
    for(let i=0;i<w*3;i++)oval(rand()*w,h*(.85+.15*rand()),rand()*1.65,.75,rand()<.5?'#fff5c498':'#803d1c50')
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
    for(let i=0;i<5;i++)add('fish',w*[.14,.29,.68,.86,.76][i],h*[.69,.81,.79,.65,.88][i],unit*(.31+i*.012),0,1)
    add('tang',w*.4,h*.79,unit*.47,0,1)
    add('buoy',w*.16,level,unit*.43,-.14,.43)
    add('buoy',w*.86,level,unit*.33,.18,.45)
    for(const u of [.09,.24,.73,.91])add('star',w*u,h*.9,unit*(.44+u*.13),u,1.55)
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
      const fish=b.glyph==='fish'||b.glyph==='tang'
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

  function object(b:Body,index:number){
    const r=b.r
    c.save();c.translate(b.x,b.y);c.rotate(b.angle)
    if(b.glyph==='tang'){
      if(b.vx<0)c.scale(-1,1)
      c.scale(r,r)
      c.save();c.translate(-.85,0);c.rotate(.21*Math.sin(time*9))
      c.beginPath();c.moveTo(.15,0);c.lineTo(-.6,-.5)
      c.quadraticCurveTo(-.48,0,-.6,.5);c.closePath()
      c.fillStyle='#ffdf36';c.fill();c.lineWidth=.06;c.strokeStyle='#102b65';c.stroke()
      c.restore()
      oval(0,0,1,.68,gradient(-.68,.68,'#42dafa','#134af1','#022ab2','#62dfff'))
      c.save();c.clip()
      c.beginPath();c.moveTo(-1,.2);c.quadraticCurveTo(-.45,-.86,.84,-.45)
      c.quadraticCurveTo(-.2,-.4,-.42,.37);c.lineTo(-1,-.04)
      c.fillStyle='#091d55';c.fill()
      for(let j=0;j<3;j++)oval(-.55+j*.21,-.46+j*.065,.057,.057,'#89f8ff')
      c.restore()
      oval(.63,-.11,.107,.107,'#061d4a');oval(.66,-.14,.037,.037,'white')
      c.rotate(.18+.1*Math.sin(time*6))
      oval(.05,.17,.27,.12,'#ffda30')
    }else if(b.glyph==='fish'){
      if(b.vx<0)c.scale(-1,1)
      c.scale(r,r)
      c.translate(-.9,0);c.rotate(Math.sin(time*8+b.y*.01)*.23)
      oval(-.22,0,.34,.41,'#25242c');oval(-.21,0,.28,.34,'#ff8627')
      c.rotate(-Math.sin(time*8+b.y*.01)*.23);c.translate(.9,0)
      oval(-.16,-.44,.5,.26,'#22212b');oval(-.16,-.44,.46,.21,'#ff8d22')
      oval(0,0,1,.59,gradient(-.6,.6,'#ffab25','#ff5305','#ff9b34'))
      c.save();c.clip()
      for(const u of [-.72,-.16,.46]){
        c.beginPath();c.moveTo(u,-.67);c.quadraticCurveTo(u-.31,0,u+.03,.66)
        c.strokeStyle='#292533';c.lineWidth=.31;c.stroke()
        c.strokeStyle='#fffdf2';c.lineWidth=.21;c.stroke()
      }
      c.restore()
      oval(.68,-.1,.128,.128,'#161623');oval(.72,-.15,.04,.04,'white')
      oval(-.02,.18,.25,.16,'#292533');oval(0,.18,.21,.12,'#ff8310')
    }else if(b.glyph==='star'){
      c.rotate(b.x/w*6)
      c.shadowColor='#763c2688';c.shadowBlur=6;c.shadowOffsetY=4
      c.beginPath()
      for(let i=0;i<10;i++){
        const a=tau*i/10,d=r*(i%2?.32:1)
        c.lineTo(d*Math.cos(a),d*Math.sin(a))
      }
      c.closePath();c.lineJoin='round';c.lineWidth=r*.15;c.strokeStyle='#df4e24';c.stroke()
      c.fillStyle=gradient(-r,r,'#ffbd55','#ff5c31','#d53721');c.fill()
      c.shadowColor='transparent'
      for(let i=0;i<5;i++){
        c.rotate(tau/5)
        for(let j=1;j<6;j++)oval(r*j*.155,0,r*.046,r*.046,'#ffdb89')
      }
    }else if(b.glyph==='buoy'){
      c.lineWidth=r*.45
      for(let i=0;i<8;i++){
        c.beginPath();c.arc(0,0,r*.75,i*tau/8,(i+1)*tau/8+.01)
        c.strokeStyle=i%2?'#ff7256':'#fffbea';c.stroke()
      }
      c.lineWidth=1.5;c.strokeStyle='#ffffffaa';c.beginPath();c.arc(0,0,r*.9,3.3,5.8);c.stroke()
    }else{
      // Rounded enamel faces with a darker rim below the waterline.
      const face=(night?['#9bfff4','#ffdb99','#acddff']:['#ff805b','#ffcf4c','#52ebcc'])[index%3]
      c.font='800 '+r*2.86+'px "Baloo 2",sans-serif'
      c.textAlign='center';c.textBaseline='middle';c.lineJoin='round'
      const y=r*.09
      const text=(x:number,dy:number)=>c.fillText(b.glyph,x,y+dy,r*1.92)
      c.shadowColor='#00324580';c.shadowBlur=12;c.shadowOffsetY=8
      c.fillStyle='#064d65';text(r*.07,r*.14);c.shadowColor='transparent'
      c.fillStyle=gradient(-r,r,'#fcfcff','#14758d','#07465f')
      for(let j=8;j>0;j--)text(j*r*.009,j*r*.016)
      c.lineWidth=r*.102;c.strokeStyle='#08475b';c.strokeText(b.glyph,0,y,r*1.92)
      c.lineWidth=r*.064;c.strokeStyle='#ffffef';c.strokeText(b.glyph,0,y,r*1.92)
      c.fillStyle=gradient(-r,r,'#fffde4',face,face);text(0,0)
    }
    c.restore()
  }
  function path(offset:number){
    c.beginPath()
    for(let i=0;i<=N;i++)c.lineTo(w*i/N,level+wave[i]+offset)
  }
  function draw(){
    c.drawImage(still,0,0,w,h)
    if(night){
      for(let i=0;i<2;i++){
        const t=((time-nightStart+6.3*i+.05)%11)/1.25
        if(t>=1)continue
        const x=w*(.32+.51*i-.26*t),y=h*(.035+.23*t)
        const trail=c.createLinearGradient(x,y,x+w*.125,y-h*.11)
        trail.addColorStop(0,'white');trail.addColorStop(1,'#d6e9ff00')
        c.globalAlpha=Math.sin(Math.PI*t)
        c.strokeStyle=trail;c.lineWidth=2;c.beginPath();c.moveTo(x,y);c.lineTo(x+w*.125,y-h*.11);c.stroke()
        oval(x,y,2.3,2.3,'white');c.globalAlpha=1
      }
    }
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
    c.fillStyle=gradient(level-40,h,second+'44',horizon+'25',deep+'12','#004e7305','#004e7305')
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
  const clock=window.setInterval(appearance,30000)
  document.addEventListener('visibilitychange',appearance)
  resize();schedule()
  void document.fonts.load('800 48px "Baloo 2"').then(()=>{if(alive&&paused)draw()}).catch(()=>{})
  return ()=>{
    clearInterval(clock)
    document.removeEventListener('visibilitychange',appearance)
    delete host.dataset.tideTime
    alive=false;cancelAnimationFrame(frame);ro.disconnect()
    document.removeEventListener('visibilitychange',schedule)
    canvas.remove();dock.remove();hint.remove();host.classList.remove('tide')
  }
}
