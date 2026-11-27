import * as THREE from "three";

const $ = (id) => document.getElementById(id);
const ui = {
  scene: $("scene"), menu: $("menu-screen"), hud: $("hud"), pause: $("pause-screen"),
  finish: $("finish-screen"), error: $("error-screen"), errorMessage: $("error-message"),
  start: $("start-button"), pauseBtn: $("pause-button"), resume: $("resume-button"),
  restart: $("restart-button"), again: $("again-button"), track: $("track-select"),
  difficulty: $("difficulty-select"), laps: $("laps-select")
};

let renderer, scene, camera, clock, player, cars = [], running = false, paused = false;
let speed = 0, battery = 100, lap = 1, totalLaps = 3, angle = 0, lane = 0;
let raceTime = 0, boost = false, keys = {}, animationId = 0, lastHud = 0;
const TAU = Math.PI * 2;
const tracks = {
  monaco: {name:"MONACO E-PRIX", x:58, z:35, color:0x00e5ff, points:[[-48,-25],[-25,-39],[5,-38],[35,-31],[48,-14],[40,0],[49,18],[29,34],[5,30],[-5,18],[-28,24],[-48,12],[-40,-4],[-55,-14]]},
  tokyo: {name:"TOKYO STREET CIRCUIT", x:64, z:31, color:0xff4c9a, points:[[-55,-20],[-35,-32],[-8,-29],[12,-34],[42,-25],[54,-7],[39,4],[53,20],[30,31],[4,25],[-10,12],[-35,22],[-54,9],[-42,-5]]},
  london: {name:"LONDON E-PRIX", x:53, z:39, color:0xb6ff4b, points:[[-44,-28],[-18,-35],[10,-28],[34,-35],[45,-15],[27,-5],[39,15],[18,33],[-5,29],[-12,12],[-34,22],[-48,7],[-34,-7],[-53,-13]]}
};
let track = tracks.monaco;
const names = ["TÚ","NOVA","VOLT","APEX","KAI","STORM","ECHO","BLAZE","NEON","RUSH"];
const colors = [0x00e5ff,0xff4d5a,0xffc247,0x9b7bff,0x65e58b,0xff8a42,0x43a6ff,0xf06bb8,0xb7d94b,0xe7edf4];

function makeCar(color, isPlayer=false) {
  const group = new THREE.Group();
  const paint = new THREE.MeshStandardMaterial({color, metalness:.62, roughness:.24});
  const dark = new THREE.MeshStandardMaterial({color:0x101923, metalness:.45, roughness:.3});
  const rubber = new THREE.MeshStandardMaterial({color:0x080a0d, roughness:.94});
  // Rounded monocoque, tapered nose and sculpted side pods.
  const hull = new THREE.Mesh(new THREE.SphereGeometry(1,24,16), paint);
  hull.scale.set(1.05,.34,2.35); hull.position.set(0,.72,.15); group.add(hull);
  const nose = new THREE.Mesh(new THREE.ConeGeometry(.66,3.35,20), paint);
  nose.rotation.x=Math.PI/2; nose.scale.set(1,.72,1); nose.position.set(0,.68,-2.05); group.add(nose);
  for (const x of [-.88,.88]) {
    const pod = new THREE.Mesh(new THREE.SphereGeometry(1,20,14), paint);
    pod.scale.set(.52,.3,1.38); pod.position.set(x,.67,.42); group.add(pod);
    const wheel = new THREE.Mesh(new THREE.CylinderGeometry(.49,.49,.32,24), rubber);
    wheel.rotation.z=Math.PI/2; wheel.position.set(x*1.52,.47,-1.28); group.add(wheel);
    const rearWheel = wheel.clone(); rearWheel.position.z=1.48; group.add(rearWheel);
  }
  const cockpit = new THREE.Mesh(new THREE.SphereGeometry(.72,24,16), dark);
  cockpit.scale.set(.78,.42,1.05); cockpit.position.set(0,1.02,.12); group.add(cockpit);
  const halo = new THREE.Mesh(new THREE.TorusGeometry(.64,.055,8,24), new THREE.MeshStandardMaterial({color:0xb8c5ce,metalness:.8,roughness:.2}));
  halo.scale.set(.85,.55,1); halo.position.set(0,1.16,.08); group.add(halo);
  const frontWing = new THREE.Mesh(new THREE.BoxGeometry(4.05,.13,.48), dark);
  frontWing.position.set(0,.48,-3.15); group.add(frontWing);
  const rearWing = new THREE.Mesh(new THREE.BoxGeometry(3.35,.16,.55), dark);
  rearWing.position.set(0,1,2.35); group.add(rearWing);
  for(const x of [-1.4,1.4]) {
    const fin=new THREE.Mesh(new THREE.BoxGeometry(.12,.28,1.05),paint);
    fin.position.set(x,.82,1.75); group.add(fin);
  }
  if(isPlayer) {
    const glow = new THREE.PointLight(0x00dfff,2,12); glow.position.set(0,1,-2); group.add(glow);
  }
  return group;
}
let trackCurve, trackSamples=[], trackLengths=[], trackLength=1;
function buildTrackPath() {
  const pts=track.points.map(([x,z])=>new THREE.Vector3(x,0,z));
  trackCurve=new THREE.CatmullRomCurve3(pts,true,"catmullrom",.18);
  trackSamples=trackCurve.getSpacedPoints(800);
  trackLengths=[0];
  for(let i=1;i<trackSamples.length;i++) trackLengths[i]=trackLengths[i-1]+trackSamples[i].distanceTo(trackSamples[i-1]);
  trackLength=trackLengths[trackLengths.length-1];
}
function sampleTrack(t, offset=0) {
  const u=((t/TAU)%1+1)%1, idx=u*(trackSamples.length-1), i=Math.floor(idx), f=idx-i;
  const p=trackSamples[i].clone().lerp(trackSamples[Math.min(i+1,trackSamples.length-1)],f);
  const tangent=trackSamples[Math.min(i+1,trackSamples.length-1)].clone().sub(trackSamples[Math.max(0,i-1)]).normalize();
  const normal=new THREE.Vector3(-tangent.z,0,tangent.x);
  return p.addScaledVector(normal,offset);
}
function oval(t,offset=0) { return sampleTrack(t,offset); }
function tangent(t) {
  const p1=sampleTrack(t-.008),p2=sampleTrack(t+.008);
  return p2.sub(p1).normalize();
}
function placeCar(car,t,offset=0) {
  const p=oval(t,offset); car.group.position.set(p.x,.08,p.z);
  const d=tangent(t); car.group.rotation.y=Math.atan2(-d.z,d.x)+Math.PI/2;
}
function buildWorld() {
  buildTrackPath();
  scene = new THREE.Scene(); scene.background=new THREE.Color(0x07111b); scene.fog=new THREE.Fog(0x07111b,110,250);
  camera=new THREE.PerspectiveCamera(58,innerWidth/innerHeight,.1,500);
  renderer=new THREE.WebGLRenderer({antialias:true, powerPreference:"high-performance"});
  renderer.setPixelRatio(Math.min(devicePixelRatio,2)); renderer.setSize(innerWidth,innerHeight);
  renderer.shadowMap.enabled=true; renderer.shadowMap.type=THREE.PCFSoftShadowMap;
  renderer.toneMapping=THREE.ACESFilmicToneMapping; renderer.toneMappingExposure=1.15;
  ui.scene.replaceChildren(renderer.domElement);
  scene.add(new THREE.HemisphereLight(0x9ecfff,0x17202b,2));
  const sun=new THREE.DirectionalLight(0xffffff,2.2); sun.position.set(-45,85,35); sun.castShadow=true; scene.add(sun);
  const ground=new THREE.Mesh(new THREE.PlaneGeometry(500,500),new THREE.MeshStandardMaterial({color:0x101c27,roughness:1}));
  ground.rotation.x=-Math.PI/2; ground.position.y=-.8; ground.receiveShadow=true; scene.add(ground);
  // Curving street circuit ribbon with kerbs and painted boundaries.
  const roadVertices=[], roadIndices=[], leftPts=[], rightPts=[];
  for(let i=0;i<trackSamples.length;i++){
    const p=trackSamples[i], prev=trackSamples[(i-1+trackSamples.length)%trackSamples.length], next=trackSamples[(i+1)%trackSamples.length];
    const d=next.clone().sub(prev).normalize(), n=new THREE.Vector3(-d.z,0,d.x);
    const l=p.clone().addScaledVector(n,9), r=p.clone().addScaledVector(n,-9);
    leftPts.push(new THREE.Vector3(l.x,.015,l.z));rightPts.push(new THREE.Vector3(r.x,.015,r.z));
    roadVertices.push(l.x,-.24,l.z,r.x,-.24,r.z);
    if(i<trackSamples.length-1){const a=i*2,b=a+1,c=a+2,d2=a+3;roadIndices.push(a,b,c,b,d2,c);}
  }
  const roadGeo=new THREE.BufferGeometry();roadGeo.setAttribute("position",new THREE.Float32BufferAttribute(roadVertices,3));roadGeo.setIndex(roadIndices);roadGeo.computeVertexNormals();
  const road=new THREE.Mesh(roadGeo,new THREE.MeshStandardMaterial({color:0x303943,roughness:.92,side:THREE.DoubleSide}));road.receiveShadow=true;scene.add(road);
  for(const [pts,color] of [[leftPts,0xe9f0f4],[rightPts,0xe64c5b]]){
    const line=new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts),new THREE.LineBasicMaterial({color}));scene.add(line);
  }
  const centerLine=new THREE.Line(new THREE.BufferGeometry().setFromPoints(trackSamples.map(p=>new THREE.Vector3(p.x,.02,p.z))),new THREE.LineDashedMaterial({color:0xffffff,dashSize:2,gapSize:3,transparent:true,opacity:.35}));
  centerLine.computeLineDistances();scene.add(centerLine);
  // Continuous safety barriers give the street circuits a proper urban-race feel.
  const railMat=new THREE.MeshStandardMaterial({color:0x697987,metalness:.72,roughness:.32});
  for(const edge of [leftPts,rightPts]){
    const railCurve=new THREE.CatmullRomCurve3(edge,true,"catmullrom",.15);
    const rail=new THREE.Mesh(new THREE.TubeGeometry(railCurve,500,.34,7,true),railMat);
    rail.position.y=.48;scene.add(rail);
  }
  // Start/finish gantry aligned with the actual first corner of each layout.
  const startPoint=sampleTrack(0), startDir=tangent(0);
  const gantry=new THREE.Group();
  const beam=new THREE.Mesh(new THREE.BoxGeometry(22,1,.8),new THREE.MeshStandardMaterial({color:0x141d27,metalness:.7,roughness:.35}));
  beam.position.set(startPoint.x,8,startPoint.z);beam.rotation.y=Math.atan2(-startDir.x,-startDir.z);gantry.add(beam);
  const sign=new THREE.Mesh(new THREE.BoxGeometry(15,2.2,.35),new THREE.MeshStandardMaterial({color:0x00dfff,emissive:0x003344,emissiveIntensity:1.2}));
  sign.position.set(startPoint.x,7,startPoint.z);sign.rotation.y=beam.rotation.y;gantry.add(sign);scene.add(gantry);
  for(let i=0;i<32;i++){
    const t=i/32*TAU,p=oval(t,14);
    const pole=new THREE.Mesh(new THREE.CylinderGeometry(.18,.24,5,8),new THREE.MeshStandardMaterial({color:0x344452,metalness:.6}));
    pole.position.set(p.x,2.5,p.z); scene.add(pole);
    const lamp=new THREE.PointLight(track.color,1.3,17); lamp.position.set(p.x,5,p.z); scene.add(lamp);
  }
  player={group:makeCar(colors[0],true),t:0,offset:0,progress:0,finished:false};
  scene.add(player.group);
  cars=[];
  for(let i=1;i<10;i++){
    const c={group:makeCar(colors[i]),t:((10-i)*.012+TAU-.15)%TAU,offset:(i%2? -3.2:3.2),progress:-(i*.012),skill:.9+Math.random()*.18,finished:false};
    scene.add(c.group); cars.push(c);
  }
  placeCar(player,player.t,player.offset); cars.forEach(c=>placeCar(c,c.t,c.offset));
}
function resetRace() {
  speed=0;battery=100;lap=1;angle=0;lane=0;raceTime=0;player.progress=0;player.finished=false;
  player.t=0;cars.forEach((c,i)=>{c.t=(TAU-(i+1)*.12)%TAU;c.progress=c.t-TAU;c.finished=false;});
  placeCar(player,0,0);cars.forEach(c=>placeCar(c,c.t,c.offset));
  ui.hud.hidden=false;ui.menu.hidden=true;ui.finish.hidden=true;ui.pause.hidden=true;ui.pauseBtn.hidden=false;
  ui.track && (ui.track.disabled=true);
  updateHud(true);
}
function start() {
  try {
    track=tracks[ui.track.value]||tracks.monaco; totalLaps=Number(ui.laps.value)||3;
    if(renderer){cancelAnimationFrame(animationId);renderer.dispose();renderer=null;}
    buildWorld();resetRace();running=true;paused=false;clock=new THREE.Clock();
    if(!animationId) animationId=0;
    animate();
  } catch(err){ showError(err); }
}
function showError(err){ui.error.hidden=false;ui.errorMessage.textContent="Error: "+(err?.message||"No se pudo cargar WebGL. Prueba Chrome o Edge actualizado.");console.error(err);}
function pause(){if(!running)return;paused=!paused;ui.pause.hidden=!paused;ui.pauseBtn.textContent=paused?"▶":"Ⅱ";if(!paused)clock.getDelta();}
function updateHud(force=false){
  if(!force && performance.now()-lastHud<100)return;lastHud=performance.now();
  const order=[player,...cars].sort((a,b)=>b.progress-a.progress);
  const pos=order.indexOf(player)+1;
  $("lap-number").textContent=Math.min(lap,totalLaps);$("lap-total").textContent=totalLaps;
  $("lap-progress").style.width=(Math.max(0,player.t/TAU)*100)+"%";
  $("position-number").textContent=pos;$("position-label").textContent=pos===1?"LIDERANDO":"EN CARRERA";
  $("circuit-name").textContent=track.name;$("difficulty-label").textContent="IA "+ui.difficulty.value.toUpperCase();
  $("battery-number").textContent=Math.round(battery);$("battery-fill").style.width=battery+"%";
  $("battery-fill").style.background=battery<20?"#ff5364":"#00e5b0";
  $("speed-number").textContent=Math.round(speed*24);$("gear-label").textContent=speed>1.8?"D":speed>.5?"2":"E";
  $("energy-mode").textContent=boost?"ATTACK":"RACE";
  $("regen-label").textContent=battery<20?"ENERGÍA BAJA":"RECUPERACIÓN ACTIVA";
  $("leaderboard-lap").textContent="VUELTA "+Math.min(lap,totalLaps);
  $("leaderboard-list").innerHTML=order.map((c,i)=>'<li class="'+(c===player?"you":"")+'"><span>'+(i+1).toString().padStart(2,"0")+'</span><b>'+ (c===player?"TÚ":names[cars.indexOf(c)+1])+'</b><i></i><small>'+(c===player?"PLAYER":"AI")+'</small></li>').join("");
}
function finish(){
  running=false;ui.pauseBtn.hidden=true;ui.finish.hidden=false;
  const pos=[player,...cars].sort((a,b)=>b.progress-a.progress).indexOf(player)+1;
  $("finish-position").textContent=pos+(pos===1?".º":pos===2?".º":".º");
  $("finish-title").innerHTML=pos===1?"¡GRAN<br><span>VICTORIA!</span>":"¡BUENA<br><span>CARRERA!</span>";
  $("finish-copy").textContent=pos===1?"Has dominado el circuito. ¡Eres el campeón!":"Has terminado en la posición "+pos+". ¡Vuelve a intentarlo!";
}
function animate(){
  animationId=requestAnimationFrame(animate);
  if(!renderer||!scene)return;
  const dt=Math.min(clock.getDelta(),.04);
  if(running&&!paused){
    raceTime+=dt;
    const forward=keys.KeyW||keys.ArrowUp, reverse=keys.KeyS||keys.ArrowDown;
    boost=(keys.Space||keys.ShiftLeft||keys.ShiftRight)&&battery>1&&forward;
    const accel=boost?7.2:5.0;
    if(forward)speed=Math.min(speed+(accel*dt),boost?11.5:9.2);
    else if(reverse)speed=Math.max(0,speed-6*dt);
    else speed=Math.max(0,speed-1.25*dt);
    const steering=(keys.KeyA||keys.ArrowLeft?-1:0)+(keys.KeyD||keys.ArrowRight?1:0);
    lane=THREE.MathUtils.clamp(lane+steering*dt*(3.2+speed*.18),-6.2,6.2);
    lane*=Math.pow(.985,dt*60);
    const old=player.t;
    player.t=(player.t+speed*dt*.023)%TAU;
    if(player.t<old){lap++;if(lap>totalLaps){player.progress=totalLaps*TAU;finish();}}
    player.progress=(lap-1)*TAU+player.t;
    if(boost)battery=Math.max(0,battery-9*dt);else battery=Math.min(100,battery+1.25*dt);
    placeCar(player,player.t,lane);
    const difficulty=ui.difficulty.value;const base=difficulty==="easy"?.145:difficulty==="hard"?.205:.175;
    cars.forEach((c,i)=>{
      const gap=c.progress-player.progress;
      const catchUp=THREE.MathUtils.clamp(-gap*.0018,-.025,.035);
      const pace=base*c.skill+catchUp+Math.sin(raceTime*.7+i)*.006;
      c.t=(c.t+dt*pace)%TAU;
      c.progress+=dt*pace;
      placeCar(c,c.t,c.offset+Math.sin(raceTime*.8+i)*1.25);
    });
    if(keys.KeyE){keys.KeyE=false;speed*=.55;battery=Math.min(100,battery+12);$("pit-notice").textContent="⚡ PARADA RÁPIDA · +12% ENERGÍA";$("pit-notice").hidden=false;setTimeout(()=>$("pit-notice").hidden=true,1800);}
    const p=player.group.position,dir=tangent(player.t);
    const target=new THREE.Vector3(p.x-dir.x*17,10+speed*.35,p.z-dir.z*17);
    camera.position.lerp(target,1-Math.pow(.001,dt));camera.lookAt(p.x,1,p.z);
    updateHud();
  }
  renderer.render(scene,camera);
}
ui.start.addEventListener("click",start);
ui.again.addEventListener("click",start);
ui.restart.addEventListener("click",start);
ui.pauseBtn.addEventListener("click",pause);
ui.resume.addEventListener("click",pause);
addEventListener("keydown",e=>{keys[e.code]=true;if(["Space","ArrowUp","ArrowDown","ArrowLeft","ArrowRight"].includes(e.code))e.preventDefault();if(e.code==="Escape"&&running)pause();});
addEventListener("keyup",e=>keys[e.code]=false);
addEventListener("blur",()=>keys={});
addEventListener("resize",()=>{if(!renderer)return;camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();renderer.setSize(innerWidth,innerHeight);});
if(!window.WebGLRenderingContext)showError(new Error("Este navegador no tiene soporte WebGL."));
